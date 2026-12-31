// Reproducible boot package shared by Node and the browser. An archive
// contains a real BFX2, initial XRAM, key pins and port contract. The
// references are separate files. Replay never injects a computed answer.
const FoxBundle=(()=>{
  const web=typeof module==='undefined';
  const OS=web?FoxOS:require('./foxos.js'),G=web?G7:require('./g7.js');
  const N=web?MotionNet:require('./motion-net.js'),P=web?Pulse:require('./pulse.js');
  const R=web?Relay:require('./relay.js');
  const D=web?Duet:require('./duet.js');
  const bytes=a=>new Uint8Array(a.buffer,a.byteOffset,a.byteLength);
  const json=x=>JSON.stringify(x,(_,v)=>ArrayBuffer.isView(v)?Array.from(v):v,2)+'\n';
  function summary(a){
    const {mode,cores,words,deviceWords,quantum,port,clocks,count,physical,batch,waves,resident,
      snapshot,failure,accuracy,jobs,usefulMAC,issuedMAC,verified,sum}=a;
    return {mode,cores,words,deviceWords,quantum,port,clocks,count,physical,batch,waves,resident,snapshot,
      failure,accuracy,jobs,usefulMAC,issuedMAC,verified,sum,
      samples:a.samples,seed:a.seed,videoEnd:a.videoEnd,sensorStart:a.sensorStart,sensorEnd:a.sensorEnd,intervals:a.intervals,
      width:a.width,placement:a.placement,rounds:a.rounds,peak:a.peak,commands:a.commands,retry:a.retry,
      firstTimestamp:a.times?Math.min(...a.times):undefined,lastTimestamp:a.times?Math.max(...a.times):undefined,
      counters:a.trace.counts,harts:a.trace.rows,coreStats:a.stats.rows};
  }
  function pack(rt,resources,a,options={}){
    const duet=a.mode==='duet',pulse=a.mode==='pulse',relay=a.mode==='relay',motion=N.modes.includes(a.mode);
    N.check(!a.resident&&!a.failure,'export a successful cold run');
    const src=duet?resources.duet:motion?resources.source:pulse?resources.pulse:relay?resources.relay:options.source??resources.task;
    const program=motion?rt.compile('motion',a.quantum):OS.compile(src,{quantum:a.quantum});
    let input=new Uint32Array(64),gpu;
    if(motion){
      input=N.input(resources.model,rt.gpu,a.pixels,{...options,waves:a.waves,batch:a.batch,snapshot:a.snapshot}).words;
      gpu={...rt.gpu,waves:a.waves,budget:options.gpuBudget||1000000};
    }else if(duet){
      ({input,gpu}=D.prepare(resources.model,rt.gpu,a));
    }else if(relay){
      ({input,gpu}=R.prepare(resources.filter,a));
    }else if(pulse){
      ({input,gpu}=P.prepare(resources.filter,a.seed));
    }else if(options.input)input=options.input;
    const start=duet?N.map.out:motion?(a.snapshot?N.map.snapshot:N.map.out):options.readback?.[0]||0;
    const meta={format:'FoxRT-1',profile:'bf_q8_soc',system:1,asyncDDR:0,
      cores:a.cores,port:a.port,keys:motion?N.modes.indexOf(a.mode):relay||duet?a.keys:options.keys??0,
      quantum:a.quantum,start,words:a.raw.length,execution:a.clocks.execution,
      total:a.clocks.total,publication:motion||duet};
    const files={'boot.json':json(meta),'main.fox4':src,'linked.b32':program.asm,
      'program.bfx2':OS.isa.pack(program),'input.bin':bytes(input),'output.bin':bytes(a.raw),
      'trace.json':json(a.trace),'report.json':json(summary(a))};
    if(gpu)files['kernel.bfg7']=G.pack(gpu);
    if(motion||duet){
      files['kernel.g7']=resources.kernel;
      files['mailbox.bin']=bytes(a.state);
    }
    if(pulse||relay)files['kernel.fox3']=resources.filter;
    return files;
  }
  return {pack,json,summary};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=FoxBundle;
