// Runs in an isolated worker. The only executable content comes from the
// bundled toolchain. Editor input passes through the typed Fox compiler.
onmessage=({data:q})=>{
  try{
    const p=Fox4.compile(q.source),B=Fox4.isa;
    const build={asm:B.listing(p),binary:B.pack(p),words:p.words.length,threads:p.threads,
      stats:p.stats,lines:p.listing.map(item=>item.line)};
    if(q.action==='compile'){postMessage({build});return}
    const d=Q8Host.attach(q.circuit);
    const opts={trace:q.action==='compare'?0:2048,from:q.from,limit:16000000,
      progress:n=>postMessage({clock:n})};
    let result;
    if(q.task==='custom'){
      // By convention this view displays the first 256 shared bytes.
      const ticks=new Uint32Array(64),owners=new Uint8Array(64);
      function sample(pin){
        if(!pin.accepted)return;
        for(let i=0;i<q.cores;i++)if(pin.accepted&(1<<i)){
          const op=(pin.action>>>(i*2))&3,addr=pin.word_addr[i>>1]>>>(16*(i&1))&65535;
          if(op&&addr<64){ticks[addr]=pin.elapsed;owners[addr]=i+1}
        }
      }
      d.reset();const code=d.load(p),input=d.upload(0,new Uint32Array(64));
      const {frames,...r}=d.run(q.cores,{...opts,sample});
      const {words,ticks:output}=d.read(0,64);
      const workers=r.rows.map(row=>row.writes+row.atomics);
      const stats={...r,workers,task:q.task,code,input,output,total:code+input+output+r.launch+r.drain+r.clocks,macs:0};
      result={stats,raw:new Int32Array(words.buffer),owners,ticks,frames};
    }else{
      const f=Q8Runs.fixture(q.task,{test:q.test,model:q.model,seed:q.seed,count:q.count,
        images:q.task==='latency'?[q.model.examples[q.index]]:undefined});
      result=Q8Runs.execute(d,f,p,q.cores,opts);
      result.input=f.input;
    }
    if(q.action==='compare')postMessage({control:result.stats});
    else postMessage({build,result});
  }catch(e){postMessage({error:e.message||String(e)})}
};
