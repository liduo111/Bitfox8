// Runs only the supplied RTL model. Snapshots are taken at the same
// pre-edge convention used in Icarus and the Verilator driver.
let files,assets,model,rt,last,cacheKey;
function archive(pieces){
  const encoder=new TextEncoder(),headers=[],blocks=[],central=[];
  let size=0;
  function crc32(data){
    let c=-1;
    for(const byte of data){
      c^=byte;
      for(let i=0;i<8;i++)c=(c>>>1)^((c&1)?0xedb88320:0);
    }
    return ~c>>>0;
  }
  for(const [key,item] of Object.entries(pieces)){
    const name=encoder.encode(key),data=typeof item==='string'?encoder.encode(item):item;
    const head=new Uint8Array(30+name.length),v=new DataView(head.buffer);
    v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);
    v.setUint16(12,0x21,true);v.setUint32(14,crc32(data),true);
    v.setUint32(18,data.length,true);v.setUint32(22,data.length,true);
    v.setUint16(26,name.length,true);head.set(name,30);
    const dir=new Uint8Array(46+name.length),d=new DataView(dir.buffer);
    d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);dir.set(head.subarray(4,30),6);
    d.setUint32(42,size,true);dir.set(name,46);
    size+=head.length+data.length;headers.push(head);blocks.push(head,data);central.push(dir);
  }
  const end=new Uint8Array(22),e=new DataView(end.buffer);
  e.setUint32(0,0x06054b50,true);
  e.setUint16(8,headers.length,true);e.setUint16(10,headers.length,true);
  e.setUint32(12,central.reduce((n,h)=>n+h.length,0),true);e.setUint32(16,size,true);
  return new Blob([...blocks,...central,end],{type:'application/zip'});
}
function recorder(){
  let pc=new Uint16Array(4*16384),flags=new Uint32Array(16384);
  function sample(p){
    const t=p.elapsed;
    if(t>=flags.length){
      const words=new Uint16Array(pc.length*2),bits=new Uint32Array(flags.length*2);
      words.set(pc);bits.set(flags);pc=words;flags=bits;
    }
    flags[t]=p.commit|(p.dot_issue<<4)|(p.irq_take<<8)|(p.g7_mac<<12)|
      ((p.npu_events[1]>>>31)<<13)|(p.rt_notify<<14)|(p.rt_hold<<15)|
      (p.rt_published<<16)|(p.rt_poison<<29)|(p.g7_busy<<30)|(p.npu_busy<<31);
    for(let i=0;i<4;i++)pc[4*t+i]=(p.pc[i]>>>2)|(((p.valid>>i)&1)<<14)|(((p.halted>>i)&1)<<15);
  }
  function done(n){
    const length=n+1;
    return {pc:pc.slice(0,4*length),flags:flags.slice(0,length)};
  }
  return {sample,done};
}
function execute(job){
  const {task,source,gpu,options}=job;
  const resources={...assets};
  if(task==='motion'){resources.source=source;resources.kernel=gpu}
  if(task==='duet'){resources.duet=source;resources.kernel=gpu}
  if(task==='tasks')resources.task=source;
  if(task==='pulse'||task==='relay'){resources[task]=source;resources.filter=gpu}
  const key=[task,source,gpu].join('\0');
  if(!rt||cacheKey!==key){
    rt=FoxRuntime.setup(resources);cacheKey=key;
  }
  const track=recorder();
  const opts={...options,limit:2500000,sample:track.sample,progress:n=>postMessage({kind:'progress',n})};
  const program=task==='pulse'||task==='relay'||task==='duet'?FoxOS.compile(source,{quantum:opts.quantum}):
    rt.compile(task==='motion'?'motion':'task',opts.quantum);
  let result;
  if(task==='motion'){
    if(opts.resident){
      postMessage({kind:'warming'});
      rt.motion({...options,resident:false,record:false,progress:opts.progress});
    }
    result=rt.motion(opts);
  }else if(task==='duet')result=Duet.run(rt,{...opts,source,model});
  else if(task==='pulse')result=Pulse.run(rt,{...opts,source,kernel:gpu});
  else if(task==='relay')result=Relay.run(rt,{...opts,source,kernel:gpu});
  else result=rt.tasks(opts);
  const pins=track.done(result.clocks.execution);
  const listing=program.listing.map(i=>[i.text,i.fn,i.line]);
  last={job,resources,result,program,options:task==='tasks'?{...options,source}:options};
  postMessage({kind:'result',task,result,pins,listing,base:program.base,stack:program.stackBytes,
    modified:source!==files[task==='tasks'?'switch.fox4':task+'.fox4']||
      (task!=='tasks'&&gpu!==files[task==='motion'||task==='duet'?'temporal.g7':'pulse.fox3'])},
    [pins.pc.buffer,pins.flags.buffer]);
}
self.onmessage=({data})=>{
  try{
    if(data.kind==='init'){
      const d=data.data;
      files=d.files;model=d.model;
      const circuit=new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(atob(d.circuit),c=>c.charCodeAt(0))));
      assets={model,circuit,source:files['motion.fox4'],kernel:files['temporal.g7'],task:files['switch.fox4'],
        relay:files['relay.fox4'],pulse:files['pulse.fox4'],filter:files['pulse.fox3']};
      postMessage({kind:'ready'});
    }else if(data.kind==='run')execute(data);
    else if(data.kind==='export'){
      if(!last)throw Error('No completed transaction');
      const {result,program,resources,options}=last;
      const file=data.format==='zip'?archive(FoxBundle.pack(rt,resources,result,options)):
        data.format==='bfx2'?new Blob([FoxOS.isa.pack(program)]):
        new Blob([FoxBundle.json({summary:FoxBundle.summary(result),trace:result.trace})],{type:'application/json'});
      postMessage({kind:'export',file,format:data.format});
    }
  }catch(e){
    if(data.kind==='run'){rt=null;last=null}
    postMessage({kind:'error',message:e.message});
  }
};
