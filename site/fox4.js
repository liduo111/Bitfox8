// Fox 4.0. Extend the typed Fox 2 pipeline before register allocation.
// Every region lowers to ordinary control flow in one SPMD BFX2 image.
const Fox4=(()=>{
  const web=typeof module==='undefined',F=web?Fox2:require('./fox2.js');
  const {fail}=web?FoxParse:require('./fox-parse.js');
  const assemblers=web?B32:require('./b32.js'),isa=assemblers.quad;
  const C=web?Fox2Check:require('./fox2-check.js');
  const L=web?Fox2Loops:require('./fox2-loops.js');
  // Arity, result type (signed width in bytes), instruction or CSR.
  const ops={
    thread_id:[0,4,'HART'],thread_count:[0,4,'THREADS'],wide_mask:[0,4,'WIDTHS'],
    signal_pending:[0,4,'IPI'],signal_threads:[1,0,'SEND'],wait_signal:[0,0,'WAIT'],
    barrier:[0,0,'BAR'],fence:[0,0,'FENCE'],atomic_add:[2,4,'QADD'],atomic_swap:[2,4,'QSWAP'],
    shared_get:[1,4,'QLW'],shared_set:[2,0,'QSW'],
    load_x:[2,0,'VLX'],load_y:[2,0,'VLY'],load_x8:[2,0,'VLX8'],load_y8:[2,0,'VLY8'],
    dot16:[3,0,'VDOT'],first16:[3,0,'VFIRST'],seed_acc:[2,0,'VSEED'],read_acc:[1,-4,'VREAD'],
    set_bias:[2,0,'VBIAS'],bias16:[3,0,'VBASE'],pack_q9:[1,4,'VQ4'],
    reduce_x:[0,4,'VOR'],relu_q9:[2,-4,'CLIP'],pack_byte:[2,4,'PACK']
  };
  // System ABI extensions are opt-in. Register 1 is the result. Services
  // take at most two integer arguments and retain every other register.
  const services={
    pack_q7:[1,4,'VQ4',7],pack_q8:[1,4,'VQ4',8],pack_local:[4,0,'QSTORE'],
    os_id:[0,4,'SLOT'],os_yield:[0,0,'SVC',0],os_sleep:[1,0,'SVC',1],
    os_wait:[2,4,'SVC',2],os_spawn:[1,4,'SVC',3],os_post:[2,4,'SVC',5],
    os_status:[1,4,'MAIL',8720],os_duration:[1,4,'MAIL',8736],os_sequence:[1,4,'MAIL',8752],
    os_load:[1,4,'PORT'],os_store:[2,0,'PORT']
  };
  const parallel=s=>s.kind==='single'||s.kind==='sections'||s.schedule&&s.schedule!=='static';
  function prepare(tree){
    const marker=tree.imports.filter(n=>n.name==='threads');
    if(marker.length>1||marker[0]?.capacity!==undefined)fail(marker.at(-1).t,'请只声明一次 use threads;');
    tree.imports=tree.imports.filter(n=>n.name!=='threads');
  }
  function children(n){
    if(n.kind==='block'||n.kind==='sections')return n.body;
    if(n.kind==='if')return [n.yes,n.no].filter(Boolean);
    if(['for','while','single'].includes(n.kind))return [n.body];
    return [];
  }
  function validate(tree){
    const collective=new Set();
    function inspect(n){
      if(parallel(n)||n.kind==='call'&&(n.name==='barrier'||n.name==='halt'))return true;
      return children(n).some(inspect);
    }
    for(const f of tree.functions)if(inspect(f.body))collective.add(f);
    let changed;
    do{
      changed=false;
      for(const f of tree.functions)if(!collective.has(f)&&f.calls.some(x=>collective.has(x.fn))){
        collective.add(f);changed=true;
      }
    }while(changed);
    // Calls in an initializer, return value, index, guard or argument can
    // reach a team join just as a standalone call can. Skip symbol links.
    function effect(n){
      if(!n||typeof n!=='object')return;
      if(Array.isArray(n)){for(const x of n)effect(x);return}
      if(n.kind==='call'&&(n.name==='barrier'||n.name==='halt'||collective.has(n.fn)))
        fail(n.t,'工作分片不能调用有全队同步或停机操作的函数');
      for(const k of ['value','args','index','test','init','step','left','right'])effect(n[k]);
      if(n.kind==='select'){effect(n.yes);effect(n.no)}
    }
    function visit(s,inside=false,owner=null){
      const scope=parallel(s);
      if(inside)effect(s);
      if(inside&&(scope||s.kind==='call'&&(s.name==='barrier'||collective.has(s.fn))))
        fail(s.t,'工作分片内不能嵌套全队同步');
      if(inside&&(s.kind==='return'||s.kind==='call'&&s.name==='halt'))
        fail(s.t,'工作分片不能提前退出线程组');
      if(owner&&(s.kind==='break'||['static','single','sections'].includes(owner)&&s.kind==='continue'))
        fail(s.t,'不能跳出并行或展开循环');
      if(s.schedule){
        const v=s.init,k=s.step,test=s.test;
        if(v?.kind!=='var'||v.elements||v.constant||v.value?.num!==0||v.size!==4||
           test.op!=='<'||test.left.ref!==v||k?.op!=='+='||k.left.ref!==v||k.right.num!==1)
          fail(s.t,'需要 for (u32 i = 0; i < n; i++)');
        if(s.schedule==='static'&&!L.counted(s))fail(s.t,'展开次数应为 1..16384 的常量');
        if(s.queue&&(s.queue.num<0||s.queue.num>262140||s.queue.num%4||s.grain.num<1||s.grain.num>4096))
          fail(s.t,'任务队列需要对齐的共享字和 1..4096 的粒度');
        function writes(n){return n.kind==='assign'&&n.left.ref===v||children(n).some(writes)||
          n.kind==='for'&&[n.init,n.step].some(x=>x&&writes(x))}
        if(writes(s.body))fail(v.t,'不能改写分片下标');
      }
      const loop=s.kind==='for'||s.kind==='while';
      for(const n of children(s))visit(n,inside||scope,loop?s.schedule||null:scope?s.kind:owner);
    }
    for(const f of tree.functions)visit(f.body);
  }
  function compile(source,options={}){
    let tag=0,expansion=0;
    const system=!!options.system,table=system?{...ops,...services}:ops;
    const intrinsic=name=>Object.hasOwn(table,name)&&table[name];
    const regions=[];
    // Explicit vector slots are user-managed for the entire image. Only
    // borrow the files when no source code observes them.
    let auto=!system&&options.autoVector!==false;
    function prepareImage(tree){
      if(system){
        tree.system=true;
        const marker=tree.imports.filter(n=>n.name==='os');
        if(marker.length!==1||marker[0].capacity!==undefined)fail(marker[0]?.t||tree.eof,'系统程序需要声明一次 use os;');
        tree.imports=tree.imports.filter(n=>n.name!=='os');
        for(const v of tree.vars)if(v.value&&!v.constant)fail(v.t,'任务共享的私有 RAM 已清零，请在创建任务前初始化');
      }
      prepare(tree);
      function inspect(n){
        if(!n||!auto||typeof n!=='object')return;
        if(n.kind==='call'&&intrinsic(n.name)&&table[n.name][2].startsWith('V'))auto=false;
        else for(const child of Object.values(n))inspect(child);
      }
      inspect(tree.functions);
    }
    function lower(h){
      const {calc,clear,emit,expr,jump,label,li,locals,loops,mark,move,ranges,temp,walk}=h;
      const csr=(t,id)=>calc(t,'CSRR',[],id);
      function sync(t){clear();emit(t,'BAR',0,[],++tag,'join');clear()}
      function literal(n){
        if(n.num!==undefined)return n.num;
        if(n.kind==='name'){
          const r=ranges.get(n.ref);if(r&&r.lo===r.hi)return r.lo;
        }
        if(n.kind==='binary'){
          const a=literal(n.left),b=literal(n.right);
          if(a!==undefined&&b!==undefined){
            if(!b&&(n.op==='/'||n.op==='%'))fail(n.t,'除数不能为零');
            return C.cast(C.fold(n.op,a,b,n.calcType),n.size);
          }
        }
      }
      function field(n,max){
        const x=literal(n);
        if(!Number.isInteger(x)||x<0||x>max)fail(n.t,'指令索引需要 0..'+max+' 的常量或 static 下标');
        return x;
      }
      // Fold the byte displacement without moving any effectful expression.
      function address(n,unit){
        const fits=k=>Number.isInteger(k)&&k%unit===0&&k>=-(unit===8?8192:32768)&&k<(unit===8?8192:32768);
        let x=n,k=0;
        while(x.kind==='binary'&&(x.op==='+'||x.op==='-')){
          const delta=literal(x.right);
          if(delta===undefined||!fits(k+(x.op==='+'?delta:-delta)))break;
          k+=x.op==='+'?delta:-delta;x=x.left;
        }
        const a=literal(x);
        if(a!==undefined){
          const signed=(a+k)|0;
          if(fits(signed))return [0,signed];
          const low=signed&(unit===8?8184:32767);
          return [li(n.t,signed-low),low];
        }
        return [expr(x),k];
      }
      function call(n){
        const {t,args:[a,b,c]}=n,[,size,op,id]=table[n.name];
        if(system&&(op==='BAR'||op==='WAIT'))fail(t,'可抢占任务请用 os_wait 和事件同步');
        const result=(r=[],k)=>emit(t,op,size?temp():0,r,k,'device');
        switch(op){
          case 'SVC':{
            const args=n.args.map(expr),regs=args.map((v,i)=>move(t,i+1,v));
            clear();emit(t,'SVC',0,regs,id,'device');clear();
            return size?move(t,temp(),1):0;
          }
          case 'SLOT':{
            const current=emit(t,'LW',temp(),[0],8704,'device');
            return calc(t,'ANDI',[calc(t,'SHRI',[current],7)],3);
          }
          case 'MAIL':return emit(t,'LW',temp(),[0],id+4*field(a,2),'device');
          case 'PORT':{
            const off=field(a,4092);
            if(off%4)fail(t,'设备寄存器需要 4 字节对齐');
            const base=li(t,0x40006000);
            return size?emit(t,'LW',temp(),[base],off,'device'):
              emit(t,'SW',0,[expr(b),base],off,'device');
          }
          case 'HART':case 'THREADS':case 'WIDTHS':case 'IPI':return csr(t,op);
          case 'BAR':sync(t);return 0;
          case 'WAIT':case 'FENCE':case 'VOR':return result();
          case 'SEND':return result([expr(a)]);
          case 'VREAD':return result([],field(a,63));
          case 'QSTORE':{
            // One unsigned range check protects the complete local byte
            // interval. SW still checks alignment before the first write.
            const first=field(b,63),words=field(c,16),shift=field(n.args[3],9);
            if(first%4||!words||first+4*words>64||shift<7)
              fail(t,'pack_local 需要对齐的累加器、1..16 个完整字和 7..9 的移位');
            const base=expr(a);
            clear();h.guard(t,base,8193-4*words,'pack_local');
            for(let i=0;i<words;i++){
              const r=emit(t,'VQ4',temp(),[],(first+4*i)+', '+shift,'device');
              emit(t,'SW',0,[r,base],4*i,'device');
            }
            clear();return 0;
          }
          case 'VQ4':{
            const index=field(a,63);
            if(index&3)fail(a.t,'四路打包应从四的倍数开始');
            return result([],id?index+', '+id:index);
          }
          case 'VBIAS':case 'VSEED':return result([expr(b)],field(a,63));
          case 'VDOT':case 'VFIRST':case 'VBASE':return result([],[field(a,63),field(b,511),field(c,511)].join(', '));
          case 'VLX':case 'VLY':case 'VLX8':case 'VLY8':{
            const [base,off]=address(b,8);
            return result([base],field(a,511)+', '+off);
          }
          case 'QLW':case 'QSW':{
            const [base,off]=address(a,1);
            if(options.optimize!==false&&op==='QSW'&&b.extended&&b.name==='read_acc'&&off%4===0){
              h.stats.fusedStores=(h.stats.fusedStores||0)+1;
              return emit(t,'VST',0,[base],field(b.args[0],63)+', '+off,'device');
            }
            return result(size?[base]:[expr(b),base],off);
          }
          default:return result([expr(a),expr(b)]);
        }
      }
      // Weighted block partition, valid for arbitrary placement of wide
      // cores. The loop bound cap keeps all intermediate products in u32.
      function rank(t,end,widths){
        const op=(k,...r)=>calc(t,k,r);
        const mask=calc(t,'ADDI',[op('SHL',li(t,1),end)],-1);
        const w=op('AND',widths,mask);
        const pairs=op('SUB',w,calc(t,'ANDI',[calc(t,'SHRI',[w],1)],5));
        const pop=op('ADD',calc(t,'ANDI',[pairs],3),calc(t,'SHRI',[pairs],2));
        return op('ADD',end,op('ADD',pop,calc(t,'SHLI',[pop],1)));
      }
      function region(s){
        const t=s.t,kind=s.schedule||s.kind;
        if(system&&kind!=='static')fail(t,'系统任务不可使用全队分片，请用 thread_id 或原子队列');
        if(kind==='static'){
          const count=s.test.right.num;
          if((expansion+=count)>50000)fail(t,'展开规模过大');
          for(let i=0;i<count;i++){ranges.set(s.init,{...L.exact(i),static:true});walk(s.body)}
          ranges.delete(s.init);return;
        }
        const id=csr(t,'HART'),end=label(),step=label();
        regions.push({line:t.line,schedule:kind,queue:s.queue?.num,grain:s.grain?.num});
        sync(t);
        if(kind==='single'){
          emit(t,'BNE',0,[id,0],end);walk(s.body);mark(t,end);sync(t);return;
        }
        if(kind==='sections'){
          // A private cursor always points to this worker's next task.
          // No queue, division or idle worker is required for a short team.
          regions.at(-1).tasks=s.body.length;
          const next=move(t,temp(),id),stride=csr(t,'THREADS');
          for(const [index,task] of s.body.entries()){
            const skip=label();
            emit(task.t,'BNE',0,[next,li(task.t,index)],skip);
            walk(task);
            if(index+1<s.body.length)emit(task.t,'ADD',next,[next,stride]);
            mark(task.t,skip);
          }
          sync(t);return;
        }
        const count=s.test.right.num,dynamic=kind==='dynamic';
        if(count!==undefined&&(count<0||count>=1<<24))fail(s.t,'分片上限应为 0..16777215');
        let bound=0;
        if(count===undefined){
          bound=move(t,temp(),expr(s.test.right));
          const ok=label();
          emit(t,'BLTU',0,[bound,li(t,1<<24)],ok);emit(t,'TRAP');mark(t,ok);
        }else if(!dynamic)bound=li(t,count);
        const i=temp(),body=label(),again=label();
        let stride,limit=bound;
        locals.set(s.init,i);
        if(dynamic){
          const addr=li(t,s.queue.num),join=label();
          emit(t,'BNE',0,[id,0],join);emit(t,'QSW',0,[0,addr],0,'device');mark(t,join);sync(t);
          // Rematerialize these constants at the outer claim site. Keeping
          // them live through the inner loop can cause per-iteration spills.
          mark(t,again);
          emit(t,'QADD',i,[li(t,s.queue.num),li(t,s.grain.num)],undefined,'device');
          if(count!==undefined)bound=li(t,count);
          emit(t,'BGEU',0,[i,bound],end);
          limit=calc(t,'MINU',[bound,calc(t,'ADDI',[i],s.grain.num)]);
        }else{
          const threads=csr(t,'THREADS');
          if(kind==='cyclic'){move(t,i,id);stride=threads}
          else{
            let a=id,b=calc(t,'ADDI',[id],1),total=threads;
            if(kind==='weighted'){
              const widths=csr(t,'WIDTHS');
              a=rank(t,id,widths);b=rank(t,b,widths);total=rank(t,threads,widths);
            }
            const cut=k=>calc(t,'DIVU',[calc(t,'MUL',[bound,k]),total]);
            move(t,i,cut(a));limit=cut(b);
          }
          emit(t,'BGEU',0,[i,limit],end);
        }
        mark(t,body);h.enter();loops.push({end,step});
        if(count>0)ranges.set(s.init,{lo:0,hi:count-1,stride:count===1?0:1});
        walk(s.body);loops.pop();mark(t,step);
        ranges.delete(s.init);
        if(stride)emit(t,'ADD',i,[i,stride]);else emit(t,'ADDI',i,[i],1);
        emit(t,'BLTU',0,[i,limit],body);
        if(kind==='dynamic')jump(t,again);
        h.leave();mark(t,end);sync(t);
      }
      function vectorLoad(t,op,index,base,offset){
        // The encoded byte displacement is a multiple of eight. The
        // effective address has already been proved 16-byte aligned.
        const low=offset&8184,delta=offset-low;
        const r=delta?calc(t,'ADDI',[base],delta):base;
        emit(t,op,0,[r],index+', '+low,'auto-vector');
      }
      function dot(t,index,x,y,steps){
        for(let k=0;k<steps;k++)emit(t,k?'VDOT':'VFIRST',0,[],
          [index,x+k,y+k].join(', '),'auto-vector');
      }
      const aligned=({ref,range:r})=>!(((ref.global?ref.addr:ref.offset)+r.lo)%16)&&r.stride%16===0;
      function reductionInfo(t,n,columns,reuse){
        h.stats.reductions.push({line:t.line,count:n,lanes:16,columns,aligned:true,reuse});
        h.stats.proved+=2*n*columns;
      }
      function reduce(plan,row,addr){
        if(!auto||!h.vector||plan.n%16||!plan.inputs.every(aligned)||addr&&plan.stride%16)return false;
        const {stmt:s,n}=plan,t=s.t,steps=n/16,count=addr?4:1;
        for(let k=0;k<steps;k++)vectorLoad(t,'VLX',k,row[0].base,row[0].offset+16*k);
        for(let i=0;i<count;i++){
          const offset=row[1].offset+(addr?i*plan.stride:0);
          for(let k=0;k<steps;k++)vectorLoad(t,'VLY',k,row[1].base,offset+16*k);
          dot(t,i,0,0,steps);
        }
        for(let i=0;i<count;i++){
          const v=calc(t,'VREAD',[],i);
          if(addr)h.store(t,{...addr,offset:addr.offset+4*i},v);
          else{
            const prior=locals.get(s.left.ref);
            emit(t,'ADD',prior,[prior,v]);
          }
        }
        reductionInfo(t,n,count,false);
        if(addr)h.stats.tiled++;
        return true;
      }
      // A small, pure row/column/K nest can keep the complete operands
      // on-core. Require exact addresses for every specialized row and
      // column, no side effects in the loop and distinct typed arrays.
      function matrix(s,rows){
        if(!auto||s.schedule)return false;
        const body=s.body.kind==='block'?s.body.body:[s.body],col=body[0];
        if(body.length!==1||col.kind!=='for'||col.schedule)return false;
        const cols=L.counted(col);
        if(!cols||col.body.kind!=='block'||col.body.body.some(n=>n.schedule))return false;
        const scope=new Map(ranges);scope.set(rows.v,rows.range);
        const plan=L.tile(col,cols,scope,true);
        if(!plan||plan.n%16||!plan.inputs.every(aligned))return false;
        const {store,inputs,n}=plan,t=plan.stmt.t,steps=n/16;
        const total=rows.n*cols.n;
        if(Math.max(rows.n,cols.n)*steps>512||total*(2+steps)+(rows.n+cols.n)*steps>6200||
           !store.left.ref.global||!inputs.every(v=>v.ref.global))return false;
        const x=[],y=[],dst=[];
        function exact(e){
          const r=L.interval(e,scope);
          return r&&r.lo===r.hi?r.lo:NaN;
        }
        for(let i=0;i<rows.n;i++)for(let j=0;j<cols.n;j++){
          scope.set(rows.v,L.exact(i));scope.set(cols.v,L.exact(j));
          const [u,v]=inputs.map(({base,ref})=>ref.addr+exact(base));
          const out=store.left.ref.addr+4*exact(store.left.index);
          if(![u,v,out].every(Number.isInteger)||u%16||v%16||j&&x[i]!==u||i&&y[j]!==v)return false;
          x[i]=u;y[j]=v;dst.push(out);
        }
        // Reuse a row kernel when A and C advance at fixed strides.
        // This leaves B resident, reloads each A byte exactly once and
        // bounds the loop overhead at three instructions per group.
        const dx=x[1]-x[0],dc=dst[cols.n]-dst[0];
        const regular=dx>0&&dc>0&&x.every((off,i)=>off===x[0]+i*dx)&&
          dst.every((off,i)=>off===dst[0]+Math.floor(i/cols.n)*dc+4*(i%cols.n));
        let group=rows.n;
        if(!options.unrollMatrix&&regular&&total>=128){
          group=Math.max(1,Math.floor(64/cols.n));
          while(rows.n%group||group*dx>32767||group*dc>32767||(group-1)*dx+n>8192)group--;
        }
        const folded=group<rows.n;
        function fill(kind,addresses){
          addresses.forEach((off,i)=>{
            const high=off&~8191,base=li(t,high);
            for(let k=0;k<steps;k++)vectorLoad(t,kind,i*steps+k,base,off-high+16*k);
          });
        }
        clear();
        let from=0,out=0,stop,again;
        if(folded){
          fill('VLY',y);
          from=move(t,temp(),li(t,x[0]));
          out=move(t,temp(),li(t,dst[0]));
          stop=li(t,x[0]+rows.n*dx);
          again=label();mark(t,again);h.enter();
          for(let i=0;i<group;i++)for(let k=0;k<steps;k++)
            vectorLoad(t,'VLX',i*steps+k,from,i*dx+16*k);
        }else{
          fill('VLX',x);fill('VLY',y);
        }
        const tile=group*cols.n;
        for(let at=0;at<tile;at+=64){
          const size=Math.min(tile-at,64);
          for(let j=0;j<size;j++){
            const index=at+j;
            dot(t,j,Math.floor(index/cols.n)*steps,index%cols.n*steps,steps);
          }
          for(let j=0;j<size;j++)h.store(store.t,{v:store.left.ref,base:out,
            offset:dst[at+j]-(folded?dst[0]:0)},calc(t,'VREAD',[],j));
        }
        if(folded){
          emit(t,'ADDI',from,[from],group*dx);
          emit(t,'ADDI',out,[out],group*dc);
          emit(t,'BNE',0,[from,stop],again);h.leave();
        }
        clear();reductionInfo(t,n,total,true);h.stats.tiled+=Math.ceil(tile/64)*(rows.n/group);
        if(folded)h.stats.reductions.at(-1).rowsPerGroup=group;
        return true;
      }
      return {call,region,reduce,matrix};
    }
    const extension={language:system?'Fox 4.1':'Fox 4.0',target:system?'FoxOS':'Q8',prepare:prepareImage,
      validate,lower,isa:system?assemblers.system:isa,intrinsic};
    const program=F.compile(source,{...options,extension});
    program.threads={regions,expanded:expansion,barriers:tag};
    return program;
  }
  return {compile,isa,ops,services};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Fox4;
