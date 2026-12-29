// Fox Compute machine IR. A variable can have several definitions. Liveness
// follows both edges of a branch, including loop backedges and early exits.
const Fox3IR=(()=>{
  const web=typeof module==='undefined',G=web?G7:require('./g7.js');
  const {fail}=web?FoxParse:require('./fox-parse.js');
  const jumps=new Set(['JMP','BZ','BNZ','BLT','BGE']);
  const stops=new Set(['END','TRAP','JMP']);
  const sideEffect=new Set(['LD','VLD','VLD8','ATADD','SWAP','RDA','RDB','ROA','ROB','MM','MMA','HMM','HMMA','BMM','BMMA']);
  function flow(rows){
    const labels=new Map();
    rows.forEach((r,i)=>{if(r.op===':')labels.set(r.a[0],i)});
    for(const [i,r] of rows.entries()){
      r.next=[];
      if(!stops.has(r.op)&&i+1<rows.length)r.next.push(i+1);
      if(jumps.has(r.op))r.next.push(labels.get(r.a.at(-1)));
      r.read=new Set(r.a.filter(q=>q?.id));
      if(r.acc)r.read.add(r.d);
      r.live=new Set();
    }
    for(let again=true;again;){
      again=false;
      for(let i=rows.length-1;i>=0;i--){
        const r=rows[i],before=r.live.size;
        for(const j of r.next)for(const q of rows[j].read)r.live.add(q);
        if(r.live.size!==before)again=true;
        for(const q of r.live)if(q!==r.d)r.read.add(q);
      }
    }
  }
  function prune(rows){
    const targets=new Map();
    rows.forEach((r,i)=>{if(r.op===':')targets.set(r.a[0],i)});
    const inverse={BZ:'BNZ',BNZ:'BZ',BLT:'BGE',BGE:'BLT'};
    for(const [i,r] of rows.entries()){
      // Branch directly to the exit instead of jumping over a jump.
      if(inverse[r.op]&&rows[i+1]?.op==='JMP'&&targets.get(r.a.at(-1))===i+2){
        r.op=inverse[r.op];r.a[r.a.length-1]=rows[i+1].a[0];rows[i+1].skip=true;
      }
    }
    const seen=new Set(),todo=[0];
    function chase(i){
      const passed=new Set();
      while(rows[i]?.op===':'||(rows[i]?.op==='JMP'&&!rows[i].skip)){
        if(passed.has(i))break;
        passed.add(i);
        i=rows[i].op===':'?i+1:targets.get(rows[i].a[0]);
      }
      return i;
    }
    while(todo.length){
      const i=todo.pop(),r=rows[i];
      if(!r||seen.has(i))continue;
      seen.add(i);
      if(r.skip){todo.push(i+1);continue}
      if(jumps.has(r.op)){
        let label=r.a.at(-1),q=targets.get(label);
        const goal=chase(q);
        if(rows[goal-1]?.op===':'){
          label=rows[goal-1].a[0];r.a[r.a.length-1]=label;q=goal-1;
        }
        todo.push(q);
        if(chase(i+1)===goal&&goal>i)r.skip=true;
      }
      if(!stops.has(r.op)||r.skip)todo.push(i+1);
    }
    return rows.filter((r,i)=>seen.has(i)&&!r.skip);
  }
  // Move pure invariants out of loops. Only single-definition temporaries
  // derived from constants, parameters and lane/wave IDs may move. Select
  // a pressure budget independently for the two physical register files.
  function hoist(rows){
    const loops=new Set(),byName=new Map(),invariant=new Set(),values=new Map();
    rows.forEach((r,i)=>{if(r.op===':')byName.set(r.a[0],i)});
    rows.forEach((r,i)=>{
      if(!jumps.has(r.op))return;
      const start=byName.get(r.a.at(-1));
      for(let j=start;j<i;j++)loops.add(rows[j]);
    });
    if(!loops.size)return rows;
    flow(rows);
    const space={s:15,v:15};
    for(const r of loops)for(const bank of ['s','v']){
      const count=[...r.live].filter(q=>q.bank===bank).length;
      space[bank]=Math.min(space[bank],15-count);
    }
    const moved=[],keep=[],alias=new Map();
    for(const row of rows){
      const {op,d,a}=row;
      if(!d||!d.pure||a.some(q=>q?.id&&!invariant.has(q))){
        keep.push(row);continue;
      }
      // Keep the dependency graph explicit. Never hoist a mutable variable.
      const sig=op+' '+a.map(q=>q?.bank?(q.id?values.get(q):q.bank+'0'):q).join(' ');
      if(sig.length>256){keep.push(row);continue}
      values.set(d,'('+sig+')');
      if(!loops.has(row)){keep.push(row);continue}
      if(alias.has(sig)){invariant.add(d);alias.set(d,alias.get(sig));continue}
      if(space[d.bank]<=0){keep.push(row);continue}
      space[d.bank]--;invariant.add(d);alias.set(sig,d);moved.push(row);
    }
    // A hoisted constant always dominates every use, including loop exits.
    for(const r of [...moved,...keep])r.a=r.a.map(q=>alias.get(q)||q);
    return moved.concat(keep);
  }
  function allocate(source,rows,waves,budget){
    rows=hoist(prune(rows));
    for(;;){
      flow(rows);
      const kept=rows.filter(r=>!r.d||r.live.has(r.d)||sideEffect.has(r.op));
      if(kept.length===rows.length)break;
      rows=kept;
    }
    const nodes=new Set(),edge=(a,b)=>{
      if(a!==b&&a.bank===b.bank){a.adj.add(b);b.adj.add(a)}
    };
    for(const r of rows)if(r.d){
      nodes.add(r.d);
      for(const q of r.live)if(r.op!=='MOV'||q!==r.a[0])edge(q,r.d);
      if(r.op==='MOV'&&r.a[0].id){
        r.a[0].prefer.add(r.d);r.d.prefer.add(r.a[0]);
      }
    }
    const pressure={s:0,v:0};
    for(const bank of ['s','v']){
      const unassigned=new Set([...nodes].filter(q=>q.bank===bank));
      while(unassigned.size){
        let best,highest=-1;
        for(const q of unassigned){
          const used=new Set([...q.adj].map(x=>x.color).filter(Boolean));
          const score=used.size*4096+q.adj.size;
          if(score>highest){best=q;highest=score}
        }
        const used=new Set([...best.adj].map(x=>x.color));
        let color=[...best.prefer].map(q=>q.color).find(c=>c&&!used.has(c))||1;
        while(used.has(color))color++;
        if(color>15)fail(best.t,'同时活动的 '+bank+' 寄存器超过 15 个，请缩短变量的生存期');
        best.color=color;unassigned.delete(best);
        pressure[bank]=Math.max(pressure[bank],color);
      }
    }
    const fmt=q=>q?.bank?q.bank+q.color:String(q);
    const asm=['.waves '+waves,'.budget '+budget],map=[];
    let removed=0;
    for(const {op,d,a,t} of rows){
      if(op===':'){asm.push(a[0]+':');continue}
      let ins=op,args=d?[fmt(d),...a.map(fmt)]:a.map(fmt);
      if(op==='MOV'){
        if(args[0]===args[1]){removed++;continue}
        ins=d.bank==='s'?'ADD':'VADD';args.push(d.bank+'0');
      }
      if(map.length===256)fail(t,'G7 内核超过 256 个指令字，请拆分内核');
      asm.push('  '+ins+(args.length?' '+args.join(', '):''));
      map.push({line:t.line,col:t.col,asm:asm.length});
    }
    const listing=asm.join('\n');
    let program;
    try{program=G.assemble(listing)}catch(e){
      const where=map.find(q=>q.asm===e.line);
      if(where)fail(where,e.message.replace(/^.*? · /,''));
      throw e;
    }
    return {...program,asm:listing,source,map,pressure,removed};
  }
  return {allocate};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Fox3IR;
