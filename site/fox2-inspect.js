// Decode metadata via the compiled layout. All counters and descriptors
// come from B32 memory. Debug stops may see a partially updated list.
const Fox2Inspect=(()=>{
  const P=typeof module==='undefined'?Fox2Profile:require('./fox2-profile.js');
  const errors=['OK','SIZE','FULL','HANDLES','STALE','RANGE','ALIGN','SHAPE','ALIAS','GENERATION'];
  function attach(d,build){
    const rt=build.runtime;
    if(!rt)return null;
    const fields=new Map(build.layout.map(v=>[v.name,v]));
    function get(name,limit=Infinity){
      const field=fields.get(name);
      if(!field)return [];
      return P.read(d,{...field,count:Math.min(limit,field.count)}).data;
    }
    const first=name=>get(name,1)[0];
    const internal=key=>first('__fx_'+key);
    const array=key=>get('__fx_'+key);
    function heap(){
      if(!rt.bytes)return null;
      const base=rt.base,capacity=rt.bytes;
      const handles=array('handle'),offsets=array('offset'),lengths=array('len');
      const prev=array('prev'),next=array('next');
      const blocks=[],regions=[];
      let consistent=true,requested=0,used=0,largest=0,gaps=0,end=0,last=0;
      for(let slot=1;slot<handles.length;slot++){
        const handle=handles[slot];
        if(!handle)continue;
        const offset=offsets[slot],size=lengths[slot],span=(size+15)&~15;
        if((handle&63)!==slot||!size||offset%16||offset+span>capacity){consistent=false;continue}
        requested+=size;used+=span;
        blocks.push({slot,handle,offset,addr:base+offset,size,span});
      }
      blocks.sort((a,b)=>a.offset-b.offset);
      function gap(at){
        const span=at-end;
        if(span<=0)return;
        gaps++;largest=Math.max(largest,span);
        regions.push({slot:0,offset:end,addr:base+end,size:span,span});
      }
      for(const b of blocks){
        if(b.offset<end||prev[b.slot]!==last||next[last]!==b.slot)consistent=false;
        gap(b.offset);regions.push(b);end=b.offset+b.span;last=b.slot;
      }
      gap(capacity);
      const live=internal('live'),peak=internal('peak'),error=internal('error');
      if(live!==blocks.length||internal('used')!==used||peak<used||peak>capacity||next[last]||prev[0]!==last)
        consistent=false;
      return {base,capacity,live,peak,used,requested,free:capacity-used,largest,gaps,
        allocs:internal('allocs'),frees:internal('frees'),errors:internal('errors'),
        error,reason:errors[error]||'UNKNOWN',consistent,blocks,regions};
    }
    function scheduler(){
      if(!rt.tasks.length)return null;
      const steps=array('steps'),wait=array('wait'),done=array('done');
      const tasks=rt.tasks.map((name,i)=>({name,steps:steps[i],wait:wait[i],done:!!done[i]}));
      return {ticks:internal('ticks'),running:!!internal('running'),current:internal('current'),
        completed:internal('completed'),tasks};
    }
    function snapshot(){
      return {modules:rt.modules.map(m=>m.name),heap:heap(),scheduler:scheduler()};
    }
    function bytes(b,limit=256){
      if(!b||b.addr<rt.base||b.addr+b.size>rt.base+rt.bytes)throw Error('Invalid buffer');
      return P.read(d,{addr:b.addr,size:1,count:Math.min(limit,b.size),type:'u8'}).data;
    }
    return {snapshot,get,first,bytes};
  }
  return {attach,errors};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Fox2Inspect;
