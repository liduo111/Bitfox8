// Fox back end. The compiler emits only ordinary, inspectable Bitfox
// instructions. All targets, including CALL, are one fixed-size word.
const Fox=(()=>{
  const node=typeof module!=='undefined'&&module.exports;
  const M=node?require('./machine.js'):BFMachine;
  const {parse,fail}=node?require('./fox-parse.js'):FoxParse;
  const {check,compare,logical}=node?require('./fox-check.js'):FoxCheck;
  const inverse={JZ:'JNZ',JNZ:'JZ',JC:'JNC',JNC:'JC',JHI:'JLS',JLS:'JHI'};
  const branches={'==':'JZ','!=':'JNZ','>=':'JC','<':'JNC','>':'JHI','<=':'JLS'};
  const reversed={'==':'==','!=':'!=','>=':'<=','<':'>','>':'<','<=':'>='};
  const pair={'+':'ADD','-':'SUB','*':'MUL','&':'AND','|':'OR','^':'XOR'};
  const hex=(n,d=2)=>'$'+n.toString(16).toUpperCase().padStart(d,'0');
  const changesZ=new Set('LDI LDA LDF LDFX TXA XCHG ADDX SUBX MULX ADDI SUBI ADCI SBCI ANDI ORI XORI MULI NEG LSL LSR ASR SHL SHR MINI MAXI NOT ROLC RORC ADDF SUBF ADCF SBCF ANDF ORF XORF MULF MINF MAXF RSUBF INC DEC ADDTO SUBFROM ADCTO BUMP'.split(' '));
  // Follow only unique control-flow edges, including taken branches.
  // Reusing A is legal when the next op replaces Z. When a comparison
  // also matches, both original flags survive into the second branch.
  function reuseComparisons(list,redirect){
    const sole=new Map([[list[0],null]]);
    const from=(n,p)=>sole.set(n,sole.has(n)?null:p);
    list.forEach((n,i)=>{
      if(n.target)from(n.target,n);
      if(!['JMP','HLT','RET','TRAP'].includes(n.op))from(list[i+1],n);
    });
    const origin=new Set(['LDF','STF','INC','DEC','ADDTO','SUBFROM','ADCTO','BUMP']);
    for(let i=list.length-2;i>0;i--){
      const load=list[i],next=list[i+1];
      if(load.op!=='LDF')continue;
      const jump=sole.get(load);
      if(!jump||!inverse[jump.op])continue;
      const cmp=sole.get(jump);
      if(!cmp||!['CMPF','CMPI'].includes(cmp.op))continue;
      const prev=sole.get(cmp);
      if(!prev||!origin.has(prev.op)||prev.arg!==load.arg)continue;
      if(next.op===cmp.op&&next.arg===cmp.arg&&sole.get(next)===load&&list[i+2]){
        redirect.set(next,redirect.get(list[i+2])||list[i+2]);
      }else if(!changesZ.has(next.op)&&!['CMPF','CMPI'].includes(next.op))continue;
      redirect.set(load,redirect.get(next)||next);
    }
  }
  function link(rows,optimized){
    const marks=new Map(),ops=[];
    for(const op of rows){
      if(op.op===':')marks.set(op.arg,ops.length);
      else ops.push(op);
    }
    const branch=item=>item.op.startsWith('J')||item.op==='CALL';
    for(const ins of ops){
      if(branch(ins)){
        ins.target=ops[marks.get(ins.arg)];
        if(!ins.target)fail(ins.t,'缺少跳转目标 '+ins.arg);
      }
    }
    // A target is an instruction object until the last pass. Forming a
    // shorter sequence cannot invalidate a branch, source map or CALL.
    let list=ops;
    if(optimized)for(let pass=0;pass<8;pass++){
      const order=new Map(list.map((v,i)=>[v,i]));
      const roots=new Set([list[0]]);
      for(const v of list)if(v.target)roots.add(v.target);
      let edited=false;
      for(let i=0;i<list.length;i++){
        const ins=list[i],after=list[i+1];
        if(!ins.target)continue;
        let count=0;
        while(ins.target.op==='JMP'&&ins.target!==ins.target.target&&count++<16){
          ins.target=ins.target.target;
        }
        if(inverse[ins.op]&&after?.op==='JMP'&&ins.target===list[i+2]&&!roots.has(after)){
          ins.op=inverse[ins.op];ins.target=after.target;after.target=list[i+2];edited=true;
        }
        if(ins.op==='JMP'&&['RET','HLT'].includes(ins.target.op)){
          ins.op=ins.target.op;delete ins.target;delete ins.arg;edited=true;
        }
      }
      const live=new Set(),pending=[list[0]];
      while(pending.length){
        const n=pending.pop();
        if(!n||live.has(n))continue;
        live.add(n);
        if(n.target)pending.push(n.target);
        if(!['JMP','HLT','RET','TRAP'].includes(n.op))pending.push(list[order.get(n)+1]);
      }
      const redirect=new Map();
      reuseComparisons(list,redirect);
      for(let i=list.length-2;i>=0;i--){
        const v=list[i],next=list[i+1];
        if(v.target===next&&v.op!=='CALL')redirect.set(v,redirect.get(next)||next);
      }
      for(const n of list)while(redirect.has(n.target))n.target=redirect.get(n.target);
      const prev=list;
      list=prev.filter(n=>live.has(n)&&!redirect.has(n));
      if(!edited&&list.length===prev.length)break;
    }
    if(list.length>4096)fail(list[4096].t,'程序需要 '+list.length+' 字，容量为 4096 字');
    const pc=new Map(list.map((v,i)=>[v,i]));
    const listing=list.map((n,i)=>{
      const arg=n.target?hex(pc.get(n.target),3):n.arg===undefined?'':hex(n.arg);
      const extra=n.other===undefined?'':', '+hex(n.other);
      return {pc:i,line:n.t.line,column:n.t.col,op:n.op,text:n.op+(arg?' '+arg:'')+extra};
    });
    const asm=listing.map(n=>n.text).join('\n');
    const {words}=M.assemble(asm,{wide:true});
    listing.forEach((n,i)=>n.word=words[i]);
    return {asm,listing,words,folded:ops.length-list.length};
  }

  function compile(source,{optimize=true}={}){
    const tree=parse(source);
    const {main,functions,used,layout}=check(tree);
    const out=[],loops=[],temps=[];
    let seq=0,current,home,exitPoint,lastA=null,flagZ=false,spillBytes=0;
    let checkedX=null;
    const optimized=!!optimize;
    const label=()=>++seq;
    const mark=id=>emit(':',id);
    function emit(op,arg,other){
      if(out.length>65536)fail(current,'中间程序太长');
      // A named private byte has no external writer. Never elide a mapped
      // read. Drop cached facts at joins, calls and unknown indexed stores.
      const key=op==='LDI'?'i'+arg:op==='LDF'?'m'+arg:null;
      if(optimized&&key&&key===lastA&&flagZ)return;
      if(checkedX&&op!=='LDFX'&&!(op==='STF'&&arg!==checkedX.addr))checkedX=null;
      if(op==='STF')lastA='m'+arg;
      else if(['INC','DEC','BUMP','ADDTO','SUBFROM','ADCTO'].includes(op))lastA='m'+arg;
      else if(['SET','STZ','SXF'].includes(op)){
        if(lastA==='m'+arg)lastA=null;
      }else if(op==='STFX')lastA=null;
      else if(!['STA','LIX','LXF','TAX','CLC','SEC','CMPF','CMPI','CHECK'].includes(op))lastA=key;
      if(changesZ.has(op))flagZ=true;
      else if(!['STF','STA','SXF','STFX','STZ','SET','CHECK','CLC','SEC'].includes(op))flagZ=false;
      out.push({op,arg,other,t:current});
    }
    const local=(addr,size=1)=>({size,addr});
    const immediate=(num,size=1)=>({num,size});
    const literal=(num,size=1)=>({kind:'num',t:current,num,size});
    function temporary(size=1){
      // Temporary storage is private to a function. A nested CALL may use
      // its own temporaries without clobbering a partially evaluated parent.
      const pool=home.pool||(home.pool=[]);
      let r=pool.find(r=>r.size===size&&!temps.includes(r));
      if(!r){
        let addr=240-size;
        while(addr>=32&&used.slice(addr,addr+size).some(Boolean))addr--;
        if(addr<32)fail(current,'没有足够的 RAM 保存表达式中间结果');
        used.fill(true,addr,addr+size);spillBytes+=size;
        r=local(addr,size);pool.push(r);
      }
      temps.push(r);return r;
    }
    function address(n){
      if(n.kind==='ref')return n.addr;
      if(n.kind==='name'&&!n.ref.io&&!n.ref.constant)return n.ref.addr;
      if(n.kind==='index'&&n.index.num!==undefined)return n.ref.addr+n.index.num*n.size;
      return null;
    }
    function direct(n){
      if(n.num!==undefined)return immediate(n.num,n.size);
      const addr=address(n);
      return addr===null?null:local(addr,n.size);
    }
    const part=(r,hi=0)=>hi>=r.size?immediate(0):
      r.num!==undefined?immediate((r.num>>(8*hi))&255):local(r.addr+hi);
    function load(r){emit(r.num!==undefined?'LDI':'LDF',r.num??r.addr)}
    function action(verb,r){emit(verb+(r.num!==undefined?'I':'F'),r.num??r.addr)}
    function save(r){emit('STF',r.addr);if(r.size===2)emit('SXF',r.addr+1)}
    function fetch(r){
      if(r.size===2)emit(r.num!==undefined?'LIX':'LXF',r.num!==undefined?r.num>>8:r.addr+1);
      load(part(r));
    }
    function constantStore(addr,v){
      if(optimized&&addr<16)emit('SET',addr,v);
      else if(optimized&&!v)emit('STZ',addr);
      else{emit('LDI',v);emit('STF',addr)}
    }
    function stable(n,copy=false){
      const ref=direct(n);
      if(ref&&(!copy||n.num!==undefined))return ref;
      const r=temporary(n.size);
      value(n);save(r);return r;
    }
    function canCall(n){
      if(n.kind==='select')return canCall(n.test)||canCall(n.yes)||canCall(n.no);
      return n.kind==='call'?!!n.fn||n.args.some(canCall):n.kind==='index'?canCall(n.index):
        n.kind==='unary'?canCall(n.value):n.kind==='binary'?canCall(n.left)||canCall(n.right):false;
    }
    function operands(a,b){return [stable(a,canCall(b)),stable(b)]}
    function indexOf(n){
      value(n.index);emit('CHECK',n.ref.elements);
      if(n.size===2)emit('SHL');
    }
    function indexedRead(n){
      if(n.size===2){
        const high=temporary();
        emit('LDFX',n.ref.addr+1);save(high);emit('LDFX',n.ref.addr);emit('LXF',high.addr);
      }else emit('LDFX',n.ref.addr);
    }
    function assignByte(adr,n){
      if(n.num!==undefined)constantStore(adr,n.num);
      else{value(n);emit('STF',adr)}
    }
    function asValue(n,size){
      value(n);
      if(size===2&&n.size===1)emit('LIX',0);
    }
    function byteBinary(verb,a,b){
      const left=direct(a),right=direct(b);
      if(right){
        value(a);action(verb,part(right));
      }else if(left&&!canCall(b)&&verb!=='SUB'){
        value(b);action(verb,part(left));
      }else{
        const lhs=stable(a,canCall(b));
        value(b);
        if(verb==='SUB'){
          if(lhs.num===undefined)emit('RSUBF',lhs.addr);
          else{emit('NEG');if(lhs.num)emit('ADDI',lhs.num)}
        }else action(verb,part(lhs));
      }
    }
    function compareRefs(a,b){
      const lower=label();
      if(a.size===2||b.size===2){
        load(part(a,1));action('CMP',part(b,1));emit('JNZ',lower);
      }
      load(part(a));action('CMP',part(b));mark(lower);
    }
    function cmp(n){
      const {left:a,right:b,op}=n;
      // An unsigned byte wraps precisely when sum < addend. A direct
      // addend must be different from the destination and still live.
      if(optimized&&a.size===1&&b.size===1&&(op==='<'||op==='>=')){
        const dest=address(a),rhs=address(b),prev=out.at(-1),src=out.at(-2);
        if(dest!==null&&prev?.arg===dest&&prev.op==='ADDTO'&&rhs!==null&&rhs!==dest&&
           ['LDF','STF'].includes(src?.op)&&src.arg===rhs)return op==='<'?'JC':'JNC';
      }
      if(a.size===2||b.size===2)compareRefs(...operands(a,b));
      else if(direct(b)){
        value(a);
        if(optimized&&b.num===0&&flagZ&&['==','!=','>','<='].includes(op))
          return op==='=='||op==='<='?'JZ':'JNZ';
        action('CMP',part(direct(b)));
      }
      else{
        const ref=stable(a,canCall(b));value(b);action('CMP',part(ref));
        return branches[reversed[op]];
      }
      return branches[op];
    }
    function jump(n,truth,dst){
      const prior=current,cut=temps.length;
      current=n.t;
      if(n.num!==undefined){
        if(!!n.num===truth)emit('JMP',dst);
      }else if(n.kind==='unary'&&n.op==='!')jump(n.value,!truth,dst);
      else if(n.kind==='select'){
        const alt=label(),end=label();
        jump(n.test,false,alt);jump(n.yes,truth,dst);emit('JMP',end);
        mark(alt);jump(n.no,truth,dst);mark(end);
      }else if(logical.has(n.op)){
        const short=n.op==='||';
        if(short===truth){jump(n.left,truth,dst);jump(n.right,truth,dst)}
        else{const skip=label();jump(n.left,short,skip);jump(n.right,truth,dst);mark(skip)}
      }else if(compare.has(n.op)){
        const branch=cmp(n);emit(truth?branch:inverse[branch],dst);
      }else{
        value(n);
        if(n.size===2){
          const lo=temporary();save(lo);emit('TXA');emit('ORF',lo.addr);
        }
        if(!optimized||!flagZ)emit('CMPI',0);
        emit(truth?'JNZ':'JZ',dst);
      }
      temps.length=cut;current=prior;
    }
    function boolean(n){
      const yes=label(),end=label();
      jump(n,true,yes);emit('LDI',0);emit('JMP',end);mark(yes);emit('LDI',1);mark(end);
    }

    function wideBinary(verb,a,b){
      const [ar,br]=operands(a,b),lo=temporary();
      load(part(ar));action(verb,part(br));save(lo);
      load(part(ar,1));action(({ADD:'ADC',SUB:'SBC'})[verb]||verb,part(br,1));
      emit('TAX');load(lo);
    }
    function product(a,b){
      if(a.size===1&&b.size===1){byteBinary('MUL',a,b);return}
      // Low 16 bits from al*bl + ((ah*bl + al*bh) << 8).
      const [ar,br]=operands(a,b),v=temporary(2);
      load(part(ar));action('MUL',part(br));save(v);
      for(const [l,r] of [[ar,br],[br,ar]]){
        if(l.size===2&&part(l,1).num!==0){
          load(part(l,1));action('MUL',part(r));emit('ADDTO',v.addr+1);
        }
      }
      fetch(v);
    }
    function shift(n,lowOnly=false){
      const left=n.op==='<<',k=n.right.num,src=n.left,op=left?'LSL':'LSR';
      if(!k){value(src);return}
      if(src.size===1){value(src);emit(op,k);return}
      const r=stable(src),lo=part(r),hi=part(r,1);
      if(k>=8){
        load(left?lo:hi);
        if(k>8)emit(op,k-8);
        if(left){emit('TAX');emit('LDI',0)}
        else if(!lowOnly)emit('LIX',0);
        return;
      }
      // Shift each byte and merge disjoint bits. Truncation often needs
      // only the low half, as in u8(distance >> 3) on the race course.
      if(left){
        if(!lowOnly){
          load(lo);emit('LSR',8-k);emit('TAX');
          load(hi);emit('LSL',k);emit('ADDX');emit('TAX');
        }
        load(lo);emit('LSL',k);
      }else{
        load(lo);emit('LSR',k);emit('TAX');
        load(hi);emit('LSL',8-k);emit('ADDX');
        if(!lowOnly){
          const low=temporary();save(low);
          load(hi);emit('LSR',k);emit('TAX');load(low);
        }
      }
    }
    function division(n){
      const {size,left:a,right:b}=n;
      if(optimized&&b.num!==undefined&&(b.num&(b.num-1))===0){
        if(n.op==='/'){
          const k=Math.log2(b.num);
          if(k>=a.size*8){value(a);emit('LDI',0)}
          else shift({op:'>>',left:a,right:literal(k)});
        }else{
          value(a);
          if(b.num<256)emit('ANDI',b.num-1);
          if(a.size===2){
            if(b.num<=256)emit('LIX',0);
            else{emit('XCHG');emit('ANDI',(b.num>>8)-1);emit('XCHG')}
          }
        }
        if(size===2&&a.size===1)emit('LIX',0);
        return;
      }
      const q=temporary(size),r=temporary(size),count=temporary();
      asValue(a,size);save(q);
      const den=stable(b);
      if(den.num===undefined){
        const ok=label();
        load(part(den));if(den.size===2)action('OR',part(den,1));
        emit('JNZ',ok);emit('TRAP');mark(ok);
      }
      for(let j=0;j<size;j++)constantStore(r.addr+j,0);
      constantStore(count.addr,size*8);
      const again=label(),take=label(),skip=label();
      mark(again);
      // Unsigned restoring division. The extra bit is live in C between
      // the final ROLC and the branch, even for divisors above 0x7FFF.
      for(const v of [q,r])for(let j=0;j<size;j++){
        const p=part(v,j);
        load(p);emit(v===q&&!j?'SHL':'ROLC');save(p);
      }
      emit('JC',take);compareRefs(r,den);emit('JNC',skip);
      mark(take);
      for(let j=0;j<size;j++){
        load(part(r,j));action(j?'SBC':'SUB',part(den,j));save(part(r,j));
      }
      emit('INC',q.addr);
      mark(skip);emit('DEC',count.addr);emit('JNZ',again);
      fetch(n.op==='/'?q:r);
    }
    function call(n){
      const {fn,name,args}=n,[a,b]=args;
      if(fn){
        if(fn.inline){
          const outer=exitPoint;
          exitPoint=label();statement(fn.body);mark(exitPoint);
          exitPoint=outer;
          return;
        }
        // Evaluate arguments left to right. A call inside a later argument
        // may alias the callee's statically allocated parameter slots.
        const refs=args.map((arg,i)=>stable(arg,args.slice(i+1).some(canCall)));
        refs.forEach((r,i)=>{
          const p=fn.params[i];fetch(r);
          if(p.size===2&&r.size===1)emit('LIX',0);
          save(p);
        });
        emit('CALL',fn.id);
      }else if(name==='show'||name==='halt')emit(name==='show'?'SHOW':'HLT');
      else if(name==='u8'){
        if(optimized&&a.kind==='binary'&&['<<','>>'].includes(a.op))shift(a,true);
        else if(optimized&&direct(a))load(part(direct(a)));
        else value(a);
      }else if(name==='u16')asValue(a,2);
      else if(name==='asr8'){value(a);emit('ASR',b.num)}
      else if(name==='sin8'){value(a);emit('TAX');emit('LDA',M.io.SIN)}
      else if(name==='mul16')byteBinary('MUL',a,b);
      else if(n.size===1)byteBinary(name.toUpperCase(),a,b);
      else{
        const [l,r]=operands(a,b),second=label(),end=label();
        compareRefs(l,r);emit(name==='min'?'JC':'JNC',second);
        fetch(l);if(l.size===1)emit('LIX',0);
        emit('JMP',end);mark(second);fetch(r);if(r.size===1)emit('LIX',0);
        mark(end);
      }
    }
    function lower(n){
      const r=direct(n);
      if(r)return fetch(r);
      if(n.kind==='name')emit('LDA',n.ref.addr);
      else if(n.kind==='index'){
        // Adjacent loads such as a[i]*b[i] can share X and the range
        // check if the first bound was at least as strict as the second.
        const addr=address(n.index),limit=n.ref.elements;
        if(!optimized||n.size!==1||addr===null||!checkedX||checkedX.addr!==addr||checkedX.limit>limit){
          indexOf(n);emit('TAX');
          if(n.size===1&&addr!==null)checkedX={addr,limit};
        }
        indexedRead(n);
      }
      else if(n.kind==='call')call(n);
      else if(n.kind==='select'){
        const alt=label(),end=label();
        jump(n.test,false,alt);asValue(n.yes,n.size);emit('JMP',end);
        mark(alt);asValue(n.no,n.size);mark(end);
      }
      else if(n.op==='!'||logical.has(n.op)||compare.has(n.op))boolean(n);
      else if(n.kind==='unary'){
        if(n.size===2&&n.op==='-')wideBinary('SUB',literal(0),n.value);
        else{
          value(n.value);
          if(n.op==='-')emit('NEG');
          if(n.op==='~'){
            emit('NOT');
            if(n.size===2){emit('XCHG');emit('NOT');emit('XCHG')}
          }
        }
      }else if(n.op==='>>'||n.op==='<<')shift(n);
      else if(n.op==='/'||n.op==='%')division(n);
      else if(n.size===1)byteBinary(pair[n.op],n.left,n.right);
      else if(n.op==='*')product(n.left,n.right);
      else wideBinary(pair[n.op],n.left,n.right);
    }
    function value(n){
      const prior=current,cut=temps.length;
      current=n.t;lower(n);temps.length=cut;current=prior;
    }
    function store(addr,size,n){
      if(size===1)assignByte(addr,n);
      else if(n.num!==undefined){
        constantStore(addr,n.num&255);constantStore(addr+1,n.num>>8);
      }else{
        asValue(n,size);save(local(addr,size));
      }
    }
    function assignment(n){
      const {left,right,op}=n,addr=address(left),size=left.size;
      if(addr!==null){
        if(optimized&&size===1&&(op==='+='||op==='-=')&&!canCall(right)){
          const add=op==='+=';
          if(right.num===1)emit(add?'INC':'DEC',addr);
          else if(right.num!==undefined&&addr<16)emit('BUMP',addr,(add?right.num:-right.num)&255);
          else{value(right);emit(add?'ADDTO':'SUBFROM',addr)}
        }else if(optimized&&size===2&&op==='+='&&right.size===1&&!canCall(right)){
          const done=label();
          value(right);emit('ADDTO',addr);emit('JNC',done);emit('INC',addr+1);mark(done);
        }else if(optimized&&size===2&&op==='+='&&!canCall(right)){
          // The product of MUL and all other wide values already live in
          // X:A. Commit low then high while TXA preserves the low carry.
          value(right);emit('ADDTO',addr);emit('TXA');emit('ADCTO',addr+1);
        }else store(addr,size,n.calc||right);
      }else if(left.kind==='name'){
        value(n.calc||right);emit('STA',left.ref.addr);
      }else{
        const index=temporary();
        indexOf(left);save(index);
        if(n.calc){
          const old=temporary(size);
          emit('TAX');indexedRead(left);save(old);
          value({...n.calc,left:{...old,kind:'ref',t:left.t}});
        }else asValue(right,size);
        const hi=size===2?temporary():null;
        if(hi)emit('SXF',hi.addr);
        emit('LXF',index.addr);emit('STFX',left.ref.addr);
        if(hi){load(hi);emit('STFX',left.ref.addr+1)}
      }
    }
    function initialize(n,global){
      if(n.constant)return;
      for(let i=0;i<(n.elements||1);i++){
        const init=(n.elements?n.value?.[i]:n.value)||literal(0);
        if(global&&init.num===0)continue; // cartridge launch clears RAM
        store(n.addr+i*n.size,n.size,init);
      }
    }
    function statement(n){
      const prior=current,cut=temps.length;
      current=n.t;
      switch(n.kind){
        case 'block': for(const item of n.body)statement(item);break;
        case 'var': initialize(n,false);break;
        case 'call': value(n);break;
        case 'assign': assignment(n);break;
        case 'if':{
          const end=label(),alt=n.no?label():end;
          jump(n.test,false,alt);statement(n.yes);
          if(n.no){emit('JMP',end);mark(alt);statement(n.no)}
          mark(end);break;
        }
        case 'for':case 'while':{
          const head=label(),step=label(),end=label();
          if(n.init)statement(n.init);
          mark(head);jump(n.test,false,end);
          loops.push({step,end});statement(n.body);loops.pop();
          mark(step);if(n.step)statement(n.step);
          emit('JMP',head);mark(end);break;
        }
        case 'break':emit('JMP',loops.at(-1).end);break;
        case 'continue':emit('JMP',loops.at(-1).step);break;
        case 'return':
          if(n.value)asValue(n.value,home.size);
          if(exitPoint)emit('JMP',exitPoint);
          else emit(home===main?'HLT':'RET');
          break;
      }
      temps.length=cut;current=prior;
    }
    for(const fn of functions.values()){
      fn.id=label();
      fn.inline=optimized&&fn.refs===1&&!fn.size&&!fn.params.length;
    }
    home=main;
    for(const v of tree.vars){current=v.t;initialize(v,true)}
    for(const fn of [main,...tree.functions.filter(f=>f!==main&&!f.inline)]){
      current=fn.t;home=fn;
      mark(fn.id);
      statement(fn.body);
      emit(fn===main?'HLT':fn.size?'TRAP':'RET');
    }
    const linked=link(out,optimized);
    return {...linked,layout,spillBytes,ramBytes:used.filter(Boolean).length,depth:main.depth,optimized};
  }
  return {compile};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Fox;
