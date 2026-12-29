// Decodes the 64-entry retirement ring in bounded chunks. No profiling
// opcodes or counters are injected into the user's program.
const Fox2Profile=(()=>{
  const B=typeof module==='undefined'?B32:require('./b32.js');
  function open(d,build={}){
    const profile={retired:0,stackPeak:0,loads:0,stores:0,bytesRead:0,bytesWritten:0,
      mac:0,dot8:0,mul:0,spills:0,reloads:0,saves:0,restores:0,calls:0,cyclesReads:[]};
    const lines=new Map();
    // Charge the clocks since the preceding retirement to this instruction.
    // Callees have their own totals, including their first fetch after a call.
    let previous=d.status().cycles;
    if(build.runtime)profile.functionClocks=Object.create(null);
    function run({budget=4194304,clocks=4194304,...options}={}){
      let s=d.status(),left=budget,remaining=clocks;
      do{
        const part=Math.min(64,left);
        const before=s;
        s=d.run({...options,budget:part,clocks:remaining});
        const n=(s.retired-before.retired)>>>0;
        if(n>part||n!==((s.head-before.head)>>>0))throw Error('Lost B32 retirement trace');
        left-=n;remaining-=(s.cycles-before.cycles)>>>0;
        for(const e of d.trace(n)){
          const op=B.names[e.word>>>24],item=build.listing?.[e.pc>>>2];
          if(profile.functionClocks){
            const bucket=item?.fn||'(assembly)';
            profile.functionClocks[bucket]=(profile.functionClocks[bucket]||0)+((e.cycle-previous)>>>0);
            previous=e.cycle;
          }
          if(item&&item.word!==e.word)throw Error('Source map does not match the program');
          if(item?.line)lines.set(item.line,(lines.get(item.line)||0)+1);
          profile.retired++;
          if(e.dest===13)profile.stackPeak=Math.max(profile.stackPeak,16384-e.value);
          if(item?.kind==='spill')profile.spills++;
          if(item?.kind==='reload')profile.reloads++;
          if(item?.kind==='save')profile.saves++;
          if(item?.kind==='restore')profile.restores++;
          if(op==='MAC')profile.mac++;
          if(op==='MUL')profile.mul++;
          if(op==='DOT8')profile.dot8++;
          if(op==='JAL'&&(e.word>>>20&15)===15)profile.calls++;
          if(op==='CSRR'&&!(e.word&0xfffff)){
            if(profile.cyclesReads.length<4096)profile.cyclesReads.push({pc:e.pc,value:e.value,cycle:e.cycle});
            else profile.droppedReads=(profile.droppedReads||0)+1;
          }
          if(['LB','LBU','LH','LHU','LW'].includes(op)){
            profile.loads++;profile.bytesRead+=op==='LW'?4:op.startsWith('LH')?2:1;
          }
          if(['SB','SH','SW'].includes(op)){
            profile.stores++;profile.bytesWritten+=op==='SW'?4:op==='SH'?2:1;
          }
        }
        if(s.rc!==3||!n||!remaining)break;
      }while(left>0);
      return s;
    }
    function report(){
      return {...profile,hotLines:[...lines].sort((a,b)=>b[1]-a[1]||a[0]-b[0])
        .slice(0,12).map(([line,hits])=>({line,hits}))};
    }
    return {run,profile,report};
  }
  function read(d,field){
    const {addr,size,count,type}=field;
    const data=Array.from({length:count},(_,i)=>{
      const at=addr+i*size,n=d.peek(at&~3)>>>((at&3)*8);
      const shift=32-size*8;
      return type[0]==='i'?n<<shift>>shift:n<<shift>>>shift;
    });
    return {...field,data};
  }
  return {open,read};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Fox2Profile;
