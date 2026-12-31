// B32 register allocator. Virtual registers start at 16. Physical registers
// at call boundaries participate in the same interference graph.
const Fox2Regs=(()=>{
  const {fail}=typeof module==='undefined'?FoxParse:require('./fox-parse.js');
  const {align}=typeof module==='undefined'?Fox2Check:require('./fox2-check.js');
  // The stack pointer stays fixed within a function. No frame pointer is
  // required, so r14 is a ninth volatile arithmetic register.
  const caller=[1,2,3,4,5,6,7,8,14],saved=[9,10,11,12];
  const inverse={BEQ:'BNE',BNE:'BEQ',BLT:'BGE',BGE:'BLT',BLTU:'BGEU',BGEU:'BLTU'};
  const branch=op=>Object.hasOwn(inverse,op);
  const accum=op=>op==='MAC'||op==='DOT8';
  const uses=x=>accum(x.op)?[x.d,...x.r]:x.r;
  const defs=x=>x.op==='CALL'?caller:x.op==='SVC'?[1]:x.d?[x.d]:[];
  const terminal=op=>['J','RET','TRAP','HLT'].includes(op);
  // Forward an earlier fixed-address store only within one basic block.
  // A register write invalidates its old value. Dynamic stores and calls
  // can alias any address. Respect byte width and sign on a subword reload.
  function forward(flow){
    let count=0;
    const compatible={SW:{LW:'MOV'},SH:{LHU:'ANDI',LH:'SEXTH'},SB:{LBU:'ANDI',LB:'SEXTB'}};
    for(const b of flow){
      const stores=new Map();
      for(const x of b.body){
        if(x.op==='CALL'||x.op==='SHOW'||x.kind==='device')stores.clear();
        if(x.kind==='device')continue;
        if(x.r[0]===0&&['LW','LH','LHU','LB','LBU'].includes(x.op)){
          const a=stores.get(x.k>>>2);
          const op=a&&compatible[a.op][x.op];
          if(op&&x.k===a.offset){
            x.r=[a.r];x.op=op;
            x.k=op==='ANDI'?(a.op==='SH'?65535:255):undefined;
            x.kind='forward';count++;
          }
        }
        if(x.d)for(const [addr,v] of stores)if(v.r===x.d)stores.delete(addr);
        if(Object.hasOwn(compatible,x.op)){
          if(x.r[1]!==0)stores.clear();
          else stores.set(x.k>>>2,{op:x.op,offset:x.k,r:x.r[0]});
        }
      }
    }
    return count;
  }
  // Retarget an adjacent, single-use definition directly into the final
  // destination. This also fuses two successive left shifts of an index.
  function combine(flow){
    const read=new Map(),write=new Map();
    for(const b of flow)for(const x of b.body){
      for(const v of uses(x))read.set(v,(read.get(v)||0)+1);
      for(const v of defs(x))write.set(v,(write.get(v)||0)+1);
    }
    for(const b of flow){
      const out=[];
      for(const x of b.body){
        const prev=out.at(-1),v=prev?.d;
        if(v>=16&&x.r[0]===v&&read.get(v)===1&&write.get(v)===1&&!accum(prev.op)){
          if(x.op==='MOV'){prev.d=x.d;continue}
          if(x.op==='SHLI'&&prev.op==='SHLI'&&prev.k+x.k<=31){
            prev.k+=x.k;prev.d=x.d;continue;
          }
        }
        out.push(x);
      }
      b.body=out;
    }
  }
  function blocks(code){
    // Collapse fall-through jumps, including an inverted conditional around J.
    const lines=[];
    for(const x of code){
      if(x.op===':'){
        const prev=lines.at(-1),test=lines.at(-2);
        if(prev?.op==='J'){
          if(prev.k===x.k)lines.pop();
          else if(test&&branch(test.op)&&test.k===x.k){
            lines.pop();test.op=inverse[test.op];test.k=prev.k;
          }
        }
      }
      lines.push(x);
    }
    const list=[],labels=new Map();
    let cur;
    for(const x of lines){
      if(!cur||x.op===':'){
        cur={body:[],succ:[],pred:[],live:new Set(),out:new Set()};
        list.push(cur);
      }
      if(x.op===':')labels.set(x.k,cur);
      cur.body.push(x);
      if(branch(x.op)||terminal(x.op))cur=null;
    }
    for(const [i,b] of list.entries()){
      const end=b.body.at(-1);
      if(end.op==='J'||branch(end.op))b.succ.push(labels.get(end.k));
      if(!terminal(end.op)&&list[i+1])b.succ.push(list[i+1]);
      for(const s of b.succ)s.pred.push(b);
    }
    const work=[list[0]];
    while(work.length){
      const b=work.pop();
      if(!b.reachable){b.reachable=true;work.push(...b.succ)}
    }
    return list.filter(b=>b.reachable);
  }

  function graph(flow,f){
    const work=[];
    for(const b of flow){
      b.read=new Set();b.def=new Set();
      for(const x of b.body){
        for(const v of uses(x))if(v&&!b.def.has(v))b.read.add(v);
        for(const v of defs(x))b.def.add(v);
      }
      b.queued=true;work.push(b);
    }
    let effort=0;
    while(work.length){
      const b=work.pop();b.queued=false;
      for(const s of b.succ)for(const v of s.live)b.out.add(v);
      const old=b.live.size;
      for(const v of b.read)b.live.add(v);
      for(const v of b.out)if(!b.def.has(v))b.live.add(v);
      if((effort+=b.live.size+b.out.size)>3000000)fail(f.t,'控制流过于复杂，请拆分函数');
      if(old!==b.live.size)for(const p of b.pred)if(p.reachable&&!p.queued){
        work.push(p);p.queued=true;
      }
    }
    const edges=new Map(),prefer=new Map(),weight=new Map();
    function add(v){
      if(!edges.has(v)){edges.set(v,new Set());prefer.set(v,[]);weight.set(v,0)}
    }
    for(const b of flow){
      const live=new Set(b.out);
      for(let j=b.body.length-1;j>=0;j--){
        const x=b.body[j],read=uses(x),write=defs(x);
        if((effort+=live.size+1)>6000000||live.size>512)fail(f.t,'同时活跃的变量过多，请拆分函数');
        for(const v of [...read,...write]){
          add(v);weight.set(v,weight.get(v)+Math.pow(6,Math.min(x.depth,3)));
        }
        if(x.op==='MOV'){
          prefer.get(x.d).push(x.r[0]);prefer.get(x.r[0]).push(x.d);
        }
        for(const d of write){
          for(const v of live)if(v!==d&&v!==0&&!(x.op==='MOV'&&v===x.r[0])){
            add(v);edges.get(d).add(v);edges.get(v).add(d);
          }
        }
        for(const v of write)live.delete(v);
        for(const v of read)if(v)live.add(v);
      }
    }
    return {edges,prefer,weight};
  }
  function color(g,allowSpill){
    const {edges,prefer,weight}=g;
    const colors=new Map(Array.from({length:16},(_,i)=>[i,i]));
    const palette=[...caller.filter(v=>!allowSpill||v<6||v>8),...saved];
    const nodes=[...edges.keys()].filter(v=>v>=16);
    // Simplify low-degree nodes first. A min-heap of candidates is not
    // needed here, as a single pass supplies the initial simplification queue.
    const rank=v=>weight.get(v)/(edges.get(v).size+1);
    const order=nodes.slice().sort((a,b)=>rank(a)-rank(b)||a-b);
    const remaining=new Map(nodes.map(v=>[v,edges.get(v).size]));
    const stack=[],ready=nodes.filter(v=>remaining.get(v)<palette.length);
    let pos=0;
    while(remaining.size){
      while(ready.length&&!remaining.has(ready.at(-1)))ready.pop();
      while(!ready.length&&!remaining.has(order[pos]))pos++;
      const v=ready.length?ready.pop():order[pos++];
      remaining.delete(v);stack.push(v);
      for(const u of edges.get(v))if(remaining.has(u)){
        const d=remaining.get(u)-1;
        remaining.set(u,d);if(d===palette.length-1)ready.push(u);
      }
    }
    const spilled=[];
    while(stack.length){
      const v=stack.pop(),busy=new Set([...edges.get(v)].map(u=>colors.get(u)));
      const want=prefer.get(v).map(u=>colors.get(u)).find(c=>palette.includes(c)&&!busy.has(c));
      const c=want??palette.find(c=>!busy.has(c));
      if(c===undefined)spilled.push(v);else colors.set(v,c);
    }
    return {colors,spilled};
  }
  function lower(fn,code,{main,staticEnd,optimize}){
    const flow=blocks(code);
    const forwarded=optimize?forward(flow):0;
    if(optimize)combine(flow);
    const body=flow.flatMap(b=>b.body);
    const g=graph(flow,fn);
    let a=color(g,false);
    if(a.spilled.length)a=color(g,true);
    const {colors,spilled}=a;
    const used=new Set([...colors.entries()].filter(([v])=>v>=16).map(([,r])=>r));
    const save=main?[]:saved.filter(r=>used.has(r));
    const calls=body.filter(x=>x.op==='CALL').map(x=>x.k);
    if(!main&&calls.length)save.push(15);
    const base=align(fn.localBytes,4);
    const slots=new Map(spilled.map((v,i)=>[v,base+i*4]));
    const offset=base+slots.size*4,frame=align(offset+save.length*4,16);
    if(staticEnd+frame>16384)fail(fn.t,'栈帧与全局数据超过 16 KiB');
    const lines=[];
    let current={line:fn.t.line};
    function line(text,kind=''){
      lines.push({text,line:current.line,fn:fn.name,kind,detail:current.detail||''});
    }
    line(fn.label+':');
    if(frame){
      line('SLTIU r8, sp, '+(staticEnd+frame),'guard');
      line('BNE r8, zero, '+fn.label+'_STACK','guard');
      line('ADDI sp, sp, -'+frame,'stack');
      save.forEach((r,i)=>line('SW r'+r+', sp, '+(offset+4*i),'save'));
    }
    function restore(){
      save.forEach((r,i)=>line('LW r'+r+', sp, '+(offset+4*i),'restore'));
      if(frame)line('ADDI sp, sp, '+frame,'stack');
    }
    for(const x of body){
      current=x;
      if(x.op===':'){line(x.k+':');continue}
      if(x.op==='RET'){restore();line(main?'HLT':'RET');continue}
      if(x.op==='CALL'){line('CALL '+x.k);continue}
      if(x.op==='SVC'){line('SVC '+x.k,'device');continue}
      if(x.op==='HLT'){if(main)restore();line('HLT');continue}
      // A spilled operation has at most three distinct operands, including
      // the old destination of an accumulating operation. r6..r8 were
      // removed from the entire palette before any reloads were inserted.
      const temps=new Map();
      function reg(v){
        if(colors.has(v))return 'r'+colors.get(v);
        if(!slots.has(v))throw Error('Unallocated register '+v);
        if(!temps.has(v)){
          const t='r'+(6+temps.size);
          if(temps.size>=3)throw Error('Too many spill temporaries');
          temps.set(v,t);
          if(uses(x).includes(v))line('LW '+t+', sp, '+slots.get(v),'reload');
        }
        return temps.get(v);
      }
      const args=x.r.map(reg);
      if(x.d)args.unshift(reg(x.d));
      if(x.op==='MOV'&&args[0]===args[1])continue;
      if(x.k!==undefined)args.push(x.k);
      line(x.op+(args.length?' '+args.join(', '):''),x.kind);
      if(slots.has(x.d))line('SW '+reg(x.d)+', sp, '+slots.get(x.d),'spill');
    }
    if(frame){
      current={line:fn.t.line,detail:'栈空间不足'};
      line(fn.label+'_STACK:');line('TRAP','guard');
    }
    return {lines,info:{name:fn.name,label:fn.label,frame,locals:fn.localBytes,forwarded,
      spillSlots:slots.size,save,calls:[...new Set(calls)],registers:[...used].sort((a,b)=>a-b)}};
  }
  return {lower,inverse};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Fox2Regs;
