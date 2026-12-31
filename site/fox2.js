// Fox 2.0 to B32. This module is shared by the browser and the CLI.
// No JavaScript evaluation, host arithmetic callbacks or assembly escapes.
const Fox2=(()=>{
  const web=typeof module==='undefined';
  const P=web?FoxParse:require('./fox-parse.js');
  const base=web?B32:require('./b32.js');
  const C=web?Fox2Check:require('./fox2-check.js');
  const R=web?Fox2Regs:require('./fox2-regs.js');
  const L=web?Fox2Loops:require('./fox2-loops.js');
  const Lib=web?Fox2Link:require('./fox2-link.js');
  const {fail}=P;
  const loadOp=t=>t===-1?'LB':t===1?'LBU':t===-2?'LH':t===2?'LHU':'LW';
  const storeOp=t=>['','SB','SH','','SW'][Math.abs(t)];
  const loadBits=t=>Math.abs(t)===1?0:Math.abs(t)===2?1:2;
  const simm=n=>n>=-32768&&n<=32767;

  function compile(source,options={}){
    const optimize=options.optimize!==false,vector=optimize&&options.vector!==false;
    const extension=options.extension,B=extension?.isa||base;
    const tree=P.parse(source,{b32:true,threaded:!!extension});
    if(extension)extension.prepare(tree);
    const runtime=Lib.link(tree),model=C.check(tree,extension);
    if(extension)extension.validate(tree);
    const compact=!!options.compact;
    const stats={checks:0,proved:0,unrolled:0,reused:0,tiled:0,hoisted:0,inlined:0,reductions:[]};
    const output=[],functions=[],queue=[model.main],needed=new Set(queue);
    const {main,staticEnd,ramBytes,layout}=model;
    const refs=new Map();
    for(const f of tree.functions)for(const n of f.calls)refs.set(n.fn,(refs.get(n.fn)||0)+1);
    function inlineable(f){
      if(!optimize||compact||f.size||f.params.length||f.localBytes||f.calls.length)return false;
      let size=0;
      function simple(s){
        if(!s)return true;
        if(++size>24)return false;
        if(s.kind==='block')return s.body.every(simple);
        if(s.kind==='if')return simple(s.yes)&&simple(s.no);
        return ['var','assign','call'].includes(s.kind);
      }
      return simple(f.body)&&size*refs.get(f)<=24;
    }
    let effort=0;
    function compileFunction(fn){
      const entry=fn===main;
      const code=[],locals=new Map(),ranges=new Map(),loops=[],traps=[];
      const constants=new Map(),reads=new Map(),scaled=new Map();
      let next=16,serial=0,depth=0;
      const label=()=>'L'+fn.label.slice(1).split('_')[0]+'_'+serial++;
      const temp=()=>next++;
      const clear=()=>{constants.clear();reads.clear();scaled.clear()};
      function emit(t,op,d=0,r=[],k,kind='',detail=''){
        if(++effort>56000)fail(t,'程序展开超出限制，请拆分计算');
        code.push({op,d,r,k,kind,line:t.line,depth,detail});
        if(op===':'||op==='CALL'||op==='SHOW'||op==='J'||op==='RET'||Object.hasOwn(R.inverse,op))clear();
        return d;
      }
      const mark=(t,id)=>emit(t,':',0,[],id);
      const jump=(t,id)=>emit(t,'J',0,[],id);
      const calc=(t,op,r,k)=>emit(t,op,temp(),r,k);
      function move(t,to,from){
        if(to!==from)emit(t,'MOV',to,[from]);
        return to;
      }
      function li(t,n){
        n|=0;
        if(!n)return 0;
        if(optimize&&constants.has(n))return constants.get(n);
        const high=optimize&&(n&65535)===0&&(n< -524288||n>524287);
        const v=calc(t,high?'LUI':'LI',[],high?n>>>16:n);
        // Retain only frequently reused small constants. Long initialization
        // tables otherwise keep unrelated immediates live across the function.
        // Q8 displacement folding uses aligned window bases. Once a basic
        // block has materialized a base, all unrolled fills can share it.
        if(n>=-16&&n<=255||extension&&!(n&8191))constants.set(n,v);
        return v;
      }
      function narrow(t,r,type,from){
        if(!r||Math.abs(type)===4||type===from)return r;
        if(type===-1||type===-2)return calc(t,type===-1?'SEXTB':'SEXTH',[r]);
        return calc(t,'ANDI',[r],type===1?255:65535);
      }
      function known(n){
        if(n.num!==undefined)return n.num;
        if(extension&&n.kind==='name'&&ranges.get(n.ref)?.static)return ranges.get(n.ref).lo;
        if(!optimize)return;
        const range=L.interval(n,ranges);
        if(range&&range.lo===range.hi)return range.lo;
      }
      function guard(t,index,count,name){
        const trap=label();
        traps.push({trap,t,why:'数组下标越界 '+name});
        emit(t,'BGEU',0,[index,li(t,count)],trap,'bounds');stats.checks++;
      }
      function address(v,i,t){
        const origin=v.global?v.addr:v.offset;
        let base=v.global?0:13;
        if(!i)return {v,base,offset:origin,fixed:true};
        const val=known(i);
        if(val!==undefined&&val>=0&&val<v.elements){
          return {v,base,offset:origin+v.width*val,fixed:true};
        }
        // An out-of-range literal is a source error. A constant discovered
        // by specialization may belong to an unreachable iteration. Keep
        // its runtime guard, just like the non-expanded loop.
        if(i.num!==undefined)fail(i.t,'数组下标越界 '+v.name);
        const range=optimize?L.interval(i,ranges):null;
        // A single dynamic check can establish a range for an immutable
        // local. Fold constant byte offsets into later load/store fields.
        // Only accept non-wrapping affine expressions verified by interval().
        if(range&&range.lo>=0&&range.hi<v.elements&&v.global){
          let term=i,extra=0;
          while(term.op==='+'){
            if(known(term.right)!==undefined){extra+=known(term.right);term=term.left}
            else if(known(term.left)!==undefined){extra+=known(term.left);term=term.right}
            else break;
          }
          if(term.kind==='name'&&term.ref.bounded){
            const reg=locals.get(term.ref),key=reg+','+v.width;
            if(!scaled.has(key))scaled.set(key,v.width===1?reg:calc(t,'SHLI',[reg],loadBits(v.size)));
            stats.proved++;
            return {v,base:scaled.get(key),offset:origin+v.width*extra,fixed:false};
          }
        }
        let off=expr(i);
        if(range&&range.lo>=0&&range.hi<v.elements)stats.proved++;
        else guard(i.t,off,v.elements,v.name);
        if(v.width>1)off=calc(t,'SHLI',[off],loadBits(v.size));
        if(base)off=calc(t,'ADD',[base,off]);
        return {v,base:off,offset:origin,fixed:false};
      }
      function load(t,addr,type=addr.v.size){
        const {v,base,offset,fixed}=addr;
        const key=offset+','+type;
        if(optimize&&fixed&&reads.get(v)?.has(key)){
          stats.reused++;return reads.get(v).get(key);
        }
        const r=calc(t,loadOp(type),[base],offset);
        if(optimize&&fixed){
          if(!reads.has(v))reads.set(v,new Map());
          reads.get(v).set(key,r);
        }
        return r;
      }
      function store(t,addr,value){
        const {v,base,offset}=addr;
        reads.delete(v);emit(t,storeOp(v.size),0,[value,base],offset);
      }
      function read(n,addr){
        const v=n.ref;
        if(v.io)return calc(n.t,'IN',[],v.name);
        if(v.global||v.elements)return load(n.t,addr||address(v,n.index,n.t));
        return locals.get(v);
      }
      function jumpIf(n,truth,target){
        const t=n.t,k=known(n);
        if(k!==undefined){if(!!k===truth)jump(t,target);return}
        if(n.kind==='unary'&&n.op==='!'){jumpIf(n.value,!truth,target);return}
        if(C.logic.has(n.op)){
          if((n.op==='||')===truth){
            jumpIf(n.left,truth,target);jumpIf(n.right,truth,target);
          }else{
            const end=label();jumpIf(n.left,!truth,end);jumpIf(n.right,truth,target);mark(t,end);
          }
          return;
        }
        if(C.compare.has(n.op)){
          let a=expr(n.left),b=expr(n.right);
          const swap=n.op==='>'||n.op==='<=';
          if(swap)[a,b]=[b,a];
          let op=n.op==='=='?'BEQ':n.op==='!='?'BNE':
            ((n.op==='>='||n.op==='<=')?'BGE':'BLT')+(n.calcType===4?'U':'');
          if(!truth)op=R.inverse[op];
          emit(t,op,0,[a,b],target);return;
        }
        emit(t,truth?'BNE':'BEQ',0,[expr(n),0],target);
      }
      function select(n){
        const t=n.t,d=temp(),other=label(),end=label(),isIf=n.kind==='select';
        jumpIf(isIf?n.test:n,false,other);
        move(t,d,isIf?expr(n.yes):li(t,1));
        jump(t,end);mark(t,other);move(t,d,isIf?expr(n.no):0);mark(t,end);
        return d;
      }
      function binary(n,old){
        if(C.logic.has(n.op))return select(n);
        if(optimize&&old===undefined&&['+','*','&','|','^'].includes(n.op)&&
           known(n.left)!==undefined&&known(n.right)===undefined)
          return binary({...n,left:n.right,right:n.left});
        const t=n.t,op=n.op,unsigned=n.calcType===4;
        const a=old??expr(n.left),k=known(n.right);
        if(optimize&&k!==undefined){
          const signed=k|0;
          if(op==='+'&&simm(signed))return signed?calc(t,'ADDI',[a],signed):a;
          if(op==='-'&&simm(-signed))return signed?calc(t,'ADDI',[a],-signed):a;
          if(op==='<'&&simm(signed))return calc(t,unsigned?'SLTIU':'SLTI',[a],signed);
          if((op==='&'||op==='|'||op==='^')&&k>=0&&k<=65535)
            return calc(t,op==='&'?'ANDI':op==='|'?'ORI':'XORI',[a],k);
          if(op==='*'&&k>0&&(k&(k-1))===0)return k===1?a:calc(t,'SHLI',[a],Math.log2(k));
          if(extension&&unsigned&&k>0&&(k&(k-1))===0){
            if(op==='/')return k===1?a:calc(t,'SHRI',[a],Math.log2(k));
            if(op==='%'&&k<=65536)return calc(t,'ANDI',[a],k-1);
          }
        }
        if(optimize&&(op==='<<'||op==='>>')&&k===0)return a;
        if((op==='<<'||op==='>>')&&k!==undefined)
          return calc(t,op==='<<'?'SHLI':unsigned?'SHRI':'SARI',[a],k&31);
        const b=expr(n.right);
        if(C.compare.has(op)){
          if(op==='=='||op==='!='){
            const diff=b?calc(t,'XOR',[a,b]):a;
            return op==='=='?calc(t,'SLTIU',[diff],1):calc(t,'SLTU',[0,diff]);
          }
          const swap=op==='>'||op==='<=';
          const v=calc(t,unsigned?'SLTU':'SLT',swap?[b,a]:[a,b]);
          return op==='>='||op==='<='?calc(t,'XORI',[v],1):v;
        }
        const opcode={'+':'ADD','-':'SUB','*':'MUL','/':unsigned?'DIVU':'DIV','%':unsigned?'REMU':'REM',
          '<<':'SHL','>>':unsigned?'SHR':'SAR','&':'AND','|':'OR','^':'XOR'}[op];
        return calc(t,opcode,[a,b]);
      }
      function call(n){
        const t=n.t,name=n.name;
        if(n.extended)return extra.call(n);
        if(n.mmio){
          const address=expr(n.args[0]);
          const value=n.size?0:expr(n.args[1]);
          clear();
          return n.size?emit(t,'LW',temp(),[address],0,'device'):
                        emit(t,'SW',0,[value,address],0,'device');
        }
        if(n.limit){
          const r=expr(n.args[0]);
          guard(t,r,n.limit,'bounded');return r;
        }
        if(Object.hasOwn(C.types,name))return narrow(t,expr(n.args[0]),n.size,n.args[0].size);
        if(name==='out')return emit(t,'OUT',0,[expr(n.args[1])],n.args[0].num);
        if(name==='halt'||name==='show'||name==='trap')return emit(t,name.toUpperCase());
        if(!n.fn&&!n.args.length)return calc(t,'CSRR',[],name.toUpperCase());
        // All operands are evaluated before assigning ABI argument registers.
        const args=n.args.map((x,i)=>{
          const r=expr(x);return n.fn?narrow(x.t,r,n.fn.params[i].size,x.size):r;
        });
        if(n.fn){
          if(inlineable(n.fn)){
            walk(n.fn.body);stats.inlined++;return 0;
          }
          if(!needed.has(n.fn)){needed.add(n.fn);queue.push(n.fn)}
          const regs=args.map((a,i)=>move(t,i+1,a));
          emit(t,'CALL',0,regs,n.fn.label);
          return n.size?move(t,temp(),1):0;
        }
        if(name==='mac'||name==='dot8'){
          const d=move(t,temp(),args[0]);
          return emit(t,name.toUpperCase(),d,args.slice(1));
        }
        const op=name==='mulhi'?'MULH':name==='sin8'?'SIN':name.toUpperCase();
        return calc(t,op+(['MULH','MIN','MAX'].includes(op)&&n.size===4?'U':''),args);
      }
      function expr(n){
        const t=n.t,num=known(n);
        if(num!==undefined)return li(t,num);
        switch(n.kind){
          case 'name':case 'index':return read(n);
          case 'unary':{
            const r=expr(n.value);
            if(n.op==='!')return calc(t,'SLTIU',[r],1);
            if(n.op==='-')return calc(t,'SUB',[0,r]);
            if(n.op==='~')return calc(t,'XOR',[r,li(t,-1)]);
            return r;
          }
          case 'binary':return binary(n);
          case 'select':return select(n);
          case 'call':return call(n);
        }
        throw Error('Missing lowering for '+n.kind);
      }
      function variable(n){
        if(n.constant)return;
        if(!n.elements){
          const r=temp();
          if(n.value)move(n.t,r,narrow(n.t,expr(n.value),n.size,n.value.size));
          else move(n.t,r,0);
          locals.set(n,r);
          if(optimize&&n.size===4&&!n.mutated&&n.value?.limit){
            n.bounded=true;
            ranges.set(n,{lo:0,hi:n.value.limit-1,stride:1});
          }
          return;
        }
        // Initialization is repeated at every entry to the declaration,
        // including in a recursive frame. Zero the tail with a short loop.
        const items=n.value||[];
        for(const [i,v] of items.entries())
          store(v.t,{v:n,base:13,offset:n.offset+n.width*i},expr(v));
        const start=n.offset+items.length*n.width,remaining=n.elements-items.length;
        if(remaining>6){
          const p=calc(n.t,'ADDI',[13],start),end=calc(n.t,'ADDI',[p],remaining*n.width),again=label();
          mark(n.t,again);emit(n.t,storeOp(n.size),0,[0,p],0);
          emit(n.t,'ADDI',p,[p],n.width);emit(n.t,'BNE',0,[p,end],again);
        }else for(let i=0;i<remaining;i++)store(n.t,{v:n,base:13,offset:start+i*n.width},0);
      }
      function storedValue(n,width){
        if(width===4)return n;
        if(n.kind==='call'&&Object.hasOwn(C.types,n.name)&&Math.abs(n.size)>=width)n=n.args[0];
        // In a narrow store, (x - bias) * scale and x * scale have the
        // same low bits when the constant product is a multiple of 2^width.
        if(n.op==='*'&&n.kind==='binary'){
          const side=n.right.num!==undefined?'left':'right';
          const offset=n[side],scale=n[side==='left'?'right':'left'].num;
          if(scale!==undefined&&offset.kind==='binary'&&['+','-'].includes(offset.op)&&
             offset.right.num!==undefined&&!(Math.imul(scale,offset.right.num)&(width===1?255:65535)))
            return {...n,[side]:offset.left};
        }
        return n;
      }
      function assign(s){
        const {t,left:a,right:b}=s,v=a.ref;
        const local=!v.global&&!v.elements;
        const addr=local?null:address(v,a.index,t);
        // An explicit accumulate into the same full-width local has no
        // intervening writes. Fox passes arguments by value.
        if(optimize&&local&&s.op==='='&&Math.abs(v.size)===4&&b.kind==='call'&&
           (b.name==='dot8'||b.name==='mac')&&b.args[0].kind==='name'&&b.args[0].ref===v){
          emit(t,b.name.toUpperCase(),locals.get(v),[expr(b.args[1]),expr(b.args[2])]);return;
        }
        const old=s.calc?read(a,addr):null;
        if(optimize&&local&&s.op==='+='&&b.op==='*'&&Math.abs(v.size)===4){
          emit(t,'MAC',old,[expr(b.left),expr(b.right)]);return;
        }
        // SB/SH already discard the high bits of a register.
        const r=s.calc?binary(s.calc,old):expr(optimize&&!local?storedValue(b,v.width):b);
        if(local)move(t,locals.get(v),narrow(t,r,v.size,(s.calc||b).size));
        else store(t,addr,r);
      }
      function rowAddress(plan){
        const t=plan.stmt.t;
        return plan.inputs.map(({base,ref:v,range})=>{
          const fixed=range.lo===range.hi;
          let baseReg=v.global?0:13;
          if(!fixed){
            const start=expr(base);
            baseReg=v.global?start:calc(t,'ADD',[13,start]);
          }
          return {v,base:baseReg,offset:(v.global?v.addr:v.offset)+(fixed?range.lo:0),fixed};
        });
      }
      function reduce(plan,row=rowAddress(plan),addr=null){
        const {stmt:s,n,lanes}=plan,t=s.t;
        if(extra?.reduce(plan,row,addr))return;
        const sums=addr?Array.from({length:4},()=>move(t,temp(),0)):[locals.get(s.left.ref)];
        stats.reductions.push({line:t.line,count:n,lanes,columns:sums.length,aligned:plan.aligned});
        stats.proved+=2*n*sums.length;
        for(let i=0;i<n;){
          const packed=lanes===4&&i+4<=n;
          const part=(a,j)=>load(t,{...a,offset:a.offset+i+j},packed?4:-1);
          const value=part(row[0],0);
          sums.forEach((sum,c)=>{
            const weight=part(row[1],addr?c*plan.stride:0);
            emit(t,packed?'DOT8':'MAC',sum,[value,weight],undefined,'reduction');
          });
          i+=packed?4:1;
        }
        if(addr){
          const dst=plan.store.left;
          sums.forEach((r,c)=>store(dst.t,{...addr,offset:addr.offset+c*4},r));
          stats.tiled++;
        }
      }
      function tileLoop(s,counted,plan){
        // The only uses of the column index are proven affine. Keep byte
        // pointers instead of recomputing both scaled offsets every trip.
        const t=s.t,again=label(),dst=plan.store.left;
        ranges.set(counted.v,L.exact(0));
        const row=rowAddress(plan),addr=address(dst.ref,dst.index,dst.t);
        ranges.delete(counted.v);
        const b=row[1].base=move(t,temp(),row[1].base);
        const out=addr.base=move(t,temp(),addr.base);
        row[1].fixed=addr.fixed=false;
        const limit=calc(t,'ADDI',[b],counted.n*plan.stride);
        depth++;mark(t,again);reduce(plan,row,addr);
        emit(s.step.t,'ADDI',b,[b],4*plan.stride);
        emit(s.step.t,'ADDI',out,[out],16);
        emit(s.test.t,'BNE',0,[b,limit],again);
        depth--;
      }
      // Move small groups of pure, single-definition literals out of a
      // counted loop. Never move setup across a counter sample or a call.
      function hoist(start){
        const slice=code.slice(start);
        if(slice.some(x=>['CSRR','SHOW','CALL','TRAP'].includes(x.op)))return;
        const isLiteral=x=>x.op==='LI'||x.op==='LUI';
        const setup=slice.filter(isLiteral);
        if(!setup.length||setup.length>4)return;
        code.length=start;
        code.push(...setup,...slice.filter(x=>!isLiteral(x)));stats.hoisted+=setup.length;
      }
      function loop(s){
        const t=s.t;
        const counted=optimize&&L.counted(s);
        if(counted){
          if(vector&&!compact&&extra?.matrix(s,counted))return;
          const plan=L.reduction(s,ranges,vector);
          if(plan){reduce(plan);return}
          if(!compact&&s.body.kind==='block'&&!s.body.body.some(x=>x.schedule)){
            const tile=L.tile(s,counted,ranges,vector);
            if(tile&&simm(counted.n*tile.stride)){tileLoop(s,counted,tile);return}
          }
          if(!compact&&L.expand(s,counted,ranges,vector)){
            stats.unrolled++;
            for(let i=0;i<counted.n;i++){
              ranges.set(counted.v,L.exact(i));walk(s.body);
            }
            ranges.delete(counted.v);return;
          }
        }
        const test=label(),body=label(),step=label(),end=label();
        // Keep the entry test for a possibly empty loop. A simple local
        // comparison can also serve as the back edge, saving a jump.
        const rotate=optimize&&!compact&&s.kind==='while'&&C.compare.has(s.test.op)&&
          [s.test.left,s.test.right].every(x=>x.kind==='name'&&!x.ref.global&&!x.ref.io||
                                               extension&&x.num!==undefined);
        if(s.init)walk(s.init);
        const start=code.length;
        if(counted){
          ranges.set(counted.v,counted.range);
          mark(t,body);
        }else{
          mark(t,test);jumpIf(s.test,false,end);
          if(rotate)mark(t,body);
        }
        depth++;loops.push({end,step});
        walk(s.body);
        loops.pop();mark(t,step);
        if(counted)ranges.delete(counted.v);
        if(s.step)walk(s.step);
        if(counted||rotate)jumpIf(s.test,true,body);else jump(t,test);
        if(counted||extension&&rotate)hoist(start);
        depth--;mark(t,end);
      }
      function walk(n){
        const t=n.t;
        if(n.kind==='single'||n.kind==='sections'||n.schedule)return extra.region(n);
        switch(n.kind){
          case 'block':for(const x of n.body)walk(x);break;
          case 'var':variable(n);break;
          case 'assign':assign(n);break;
          case 'call':call(n);break;
          case 'if':{
            const other=label(),end=label();
            jumpIf(n.test,false,other);walk(n.yes);
            if(n.no){jump(t,end);mark(t,other);walk(n.no);mark(t,end)}
            else mark(t,other);
            break;
          }
          case 'while':case 'for':loop(n);break;
          case 'break':jump(t,loops.at(-1).end);break;
          case 'continue':jump(t,loops.at(-1).step);break;
          case 'return':
            if(n.value)move(t,1,narrow(t,expr(n.value),fn.size,n.value.size));
            emit(t,'RET',0,n.value?[1]:[]);break;
        }
      }
      function globals(){
        // Program and data are separate. The loader clears SRAM, so materialize
        // only nonzero little-endian words using ordinary CPU instructions.
        const data=new DataView(new ArrayBuffer(16384)),tokens=[];
        for(const v of tree.vars)if(!v.constant&&v.value){
          const items=v.elements?v.value:[v.value];
          items.forEach((val,i)=>{
            const at=v.addr+i*v.width;
            data['setUint'+v.width*8](at,val.num,true);tokens[at>>>2]??=val.t;
          });
        }
        for(const [i,t] of tokens.entries())if(t){
          const word=data.getUint32(i*4,true);
          if(word)emit(t,'SW',0,[li(t,word),0],i*4,'init');
        }
        clear();
      }
      const extra=extension?.lower({calc,clear,emit,expr,jump,label,li,locals,loops,mark,move,
        ranges,stats,temp,walk,store,guard,vector,enter:()=>depth++,leave:()=>depth--});
      if(entry)globals();
      fn.params.forEach((v,i)=>locals.set(v,move(v.t,temp(),i+1)));
      walk(fn.body);
      emit(fn.t,'RET',0,fn.size?[1]:[]);
      for(const {trap,t,why} of traps){
        mark(t,trap);emit(t,'TRAP',0,[],undefined,'bounds',why);
      }
      const {lines,info}=R.lower(fn,code,{main:entry,staticEnd,optimize});
      if(lines.length>52000)fail(fn.t,'单个函数超过 B32 指令容量');
      output.push(...lines);functions.push(info);
    }
    for(const f of queue)compileFunction(f);
    const records=[{text:'.entry '+main.label,line:main.t.line},...output];
    const asm=records.map(r=>r.text.endsWith(':')?r.text:'    '+r.text).join('\n');
    let program;
    try{program=B.assemble(asm)}catch(e){
      fail({line:records[e.line-1]?.line||1,col:1},'B32 · '+e.message.replace(/^第 \d+ 行，/,''));
    }
    const listing=program.list.map(({word,pc,row})=>{
      const {line,fn,kind,detail}=records[row-1];
      return {word,pc,line,fn,kind,detail,text:B.disassemble(word,pc,program.words.byteLength)};
    });
    const table=new Map(functions.map(f=>[f.label,f]));
    const active=new Set();
    function peak(f){
      if(active.has(f))return null;
      if(f.peak!==undefined)return f.peak;
      active.add(f);
      const tails=f.calls.map(name=>peak(table.get(name)));
      active.delete(f);
      return f.peak=tails.includes(null)?null:f.frame+Math.max(0,...tails);
    }
    functions.forEach(f=>{f.pc=program.symbols.get(f.label.toUpperCase());peak(f)});
    if(functions[0].peak!==null&&functions[0].peak+staticEnd>16384)
      fail(main.t,'静态数据与调用链所需的栈超过 16 KiB');
    const count=op=>listing.reduce((sum,x)=>sum+(x.word>>>24===B.ops[op]),0);
    stats.dot8=count('DOT8');stats.mac=count('MAC');
    stats.forwarded=functions.reduce((sum,f)=>sum+f.forwarded,0);
    stats.spillSlots=functions.reduce((sum,f)=>sum+f.spillSlots,0);
    if(runtime)Lib.annotate(runtime,{listing,layout,definitions:queue});
    return {language:extension?.language||'Fox 2.0',target:extension?.target||'B32',...(runtime?{runtime}:{}),optimized:optimize,vector,compact,words:program.words,entry:program.entry,
      asm,listing,functions,layout,staticEnd,ramBytes,stackBytes:functions[0].peak,stats};
  }
  return {compile};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Fox2;
