// Fox 4.0. Extend the typed Fox 2 pipeline before register allocation.
// Every region lowers to ordinary control flow in one SPMD BFX2 image.
const Fox4=(()=>{
  const web=typeof module==='undefined',F=web?Fox2:require('./fox2.js');
  const {fail}=web?FoxParse:require('./fox-parse.js');
  const isa=(web?B32:require('./b32.js')).quad;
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
    reduce_x:[0,4,'VOR'],relu_q9:[2,-4,'CLIP'],pack_byte:[2,4,'PACK']
  };
  const intrinsic=name=>Object.hasOwn(ops,name)&&ops[name];
  const parallel=s=>s.kind==='single'||s.schedule&&s.schedule!=='static';
  function prepare(tree){
    const marker=tree.imports.filter(n=>n.name==='threads');
    if(marker.length>1||marker[0]?.capacity!==undefined)fail(marker.at(-1).t,'请只声明一次 use threads;');
    tree.imports=tree.imports.filter(n=>n.name!=='threads');
  }
  function children(n){
    if(n.kind==='block')return n.body;
    if(n.kind==='if')return [n.yes,n.no].filter(Boolean);
    if(['for','while','single'].includes(n.kind))return [n.body];
    return [];
  }
  function validate(tree){
    const collective=new Set();
    function inspect(n){
      if(parallel(n)||n.kind==='call'&&n.name==='barrier')return true;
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
    function visit(s,inside=false,unrolled=false,owner=null){
      const scope=parallel(s);
      if(inside&&(scope||s.kind==='call'&&(s.name==='barrier'||collective.has(s.fn))))
        fail(s.t,'工作分片内不能嵌套全队同步');
      if(inside&&(s.kind==='return'||s.kind==='call'&&s.name==='halt'))
        fail(s.t,'工作分片不能提前退出线程组');
      if(owner&&(s.kind==='break'||owner==='static'&&s.kind==='continue'))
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
      for(const n of children(s))visit(n,inside||scope,unrolled||s.schedule==='static',
        loop?s.schedule||null:owner);
    }
    for(const f of tree.functions)visit(f.body);
  }
  function compile(source,options={}){
    let tag=0,expansion=0;
    const regions=[];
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
        const {t,args:[a,b,c]}=n,[,size,op]=ops[n.name];
        const result=(r=[],k)=>emit(t,op,size?temp():0,r,k,'device');
        switch(op){
          case 'HART':case 'THREADS':case 'WIDTHS':case 'IPI':return csr(t,op);
          case 'BAR':sync(t);return 0;
          case 'WAIT':case 'FENCE':case 'VOR':return result();
          case 'SEND':return result([expr(a)]);
          case 'VREAD':return result([],field(a,63));
          case 'VSEED':return result([expr(b)],field(a,63));
          case 'VDOT':case 'VFIRST':return result([],[field(a,63),field(b,511),field(c,511)].join(', '));
          case 'VLX':case 'VLY':case 'VLX8':case 'VLY8':{
            const [base,off]=address(b,8);
            return result([base],field(a,511)+', '+off);
          }
          case 'QLW':case 'QSW':{
            const [base,off]=address(a,1);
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
        const t=s.t,kind=s.schedule||'single';
        if(kind==='static'){
          const count=s.test.right.num;
          if((expansion+=count)>50000)fail(t,'展开规模过大');
          for(let i=0;i<count;i++){ranges.set(s.init,L.exact(i));walk(s.body)}
          ranges.delete(s.init);return;
        }
        const id=csr(t,'HART'),end=label(),step=label();
        regions.push({line:t.line,schedule:kind,queue:s.queue?.num,grain:s.grain?.num});
        sync(t);
        if(kind==='single'){
          emit(t,'BNE',0,[id,0],end);walk(s.body);mark(t,end);sync(t);return;
        }
        const bound=move(t,temp(),expr(s.test.right)),ok=label();
        emit(t,'BLTU',0,[bound,li(t,1<<24)],ok);emit(t,'TRAP');mark(t,ok);
        const i=temp(),body=label(),again=label();
        let stride,limit=bound;
        locals.set(s.init,i);
        if(kind==='dynamic'){
          const addr=li(t,s.queue.num),chunk=li(t,s.grain.num),join=label();
          emit(t,'BNE',0,[id,0],join);emit(t,'QSW',0,[0,addr],0,'device');mark(t,join);sync(t);
          mark(t,again);emit(t,'QADD',i,[addr,chunk],undefined,'device');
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
        walk(s.body);loops.pop();mark(t,step);
        if(stride)emit(t,'ADD',i,[i,stride]);else emit(t,'ADDI',i,[i],1);
        emit(t,'BLTU',0,[i,limit],body);
        if(kind==='dynamic')jump(t,again);
        h.leave();mark(t,end);sync(t);
      }
      return {call,region};
    }
    const extension={language:'Fox 4.0',target:'Q8',prepare,validate,lower,isa,intrinsic};
    const program=F.compile(source,{...options,extension});
    program.threads={regions,expanded:expansion,barriers:tag};
    return program;
  }
  return {compile,isa,ops};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Fox4;
