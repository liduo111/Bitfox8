// Disposable worker. A fresh instance isolates this lab from the running
// console. The bundled probes observe the accelerator and XMEM directly.
let files;
self.onmessage=({data})=>{
  try{
    const {chip,model,test,name,mode,ink,custom}=data;
    files=data.sources;
    const w=new WebAssembly.Instance(chip).exports;
    const a=N75Host.attach(w),g=G7Host.attach(w),src=n=>files[n];
    if(mode==='vision'){
      const vision=N75Vision.run(a,data.vision);
      self.postMessage({vision},[vision.rgb.buffer,vision.output.buffer]);
      return;
    }
    if(custom){
      const d=N75.layout(custom);
      let seed=custom.seed;
      const next=()=>seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const bytes=size=>Int8Array.from({length:size},()=>next()>>>24);
      const input=N75.pack(d,{a:bytes(d.m*d.k),w:bytes((d.h||d.n)*d.k),w2:bytes(d.h*d.n),
        bias:Int32Array.from({length:d.h+d.n},()=>next()>>18)});
      const ref=N75.reference(d,input);
      const run=a.run(d,input);
      N75Host.verifyTrace(run);
      function same(x,y){if(x.length!==y.length||!x.every((v,i)=>v===y[i]))throw Error('逐值核对失败')}
      same(run.raw,ref.out);same(run.hidden,ref.hidden);
      // Compile the generated host, launch it from B32, and read the
      // resulting XMEM words a second time with no host NPU commands.
      const host=N75.host(d),code=Fox2.compile(host),{x}=a;
      a.power();x.d.load(code);x.d.launch();x.upload(XMem.BASE,input);
      x.upload(XMem.BASE+d.y,new Uint32Array(d.words).fill(0xabad1dea));
      const end=x.d.run();
      if(end.rc!==2||x.d.peek(0)!==run.stats.cycles)throw Error('B32 调度结果不符');
      same(new Int32Array(x.download(XMem.BASE+d.y,d.words).words.buffer),ref.out);
      self.postMessage({custom:true,d,host,program:B32.pack(code),stats:run.stats,
                        raw:run.raw,input,hidden:run.hidden,cpu:end.cycles});
      return;
    }
    if(ink)model.examples=[Array.from(ink)];
    const f=N75Runs.fixture(ink?'1':name,model,test);
    if(mode==='io'){
      const baseline=N75Runs.npu(a,f);
      const flow=N75Runs.npu(a,f,{stream:true,traffic:true});
      const audit=N75Host.verifyReadback(flow);
      self.postMessage({io:true,baseline:baseline.stats,flow:flow.stats,audit});
      return;
    }
    const progress=i=>{
      if(i%20===0||!f.d.digit)self.postMessage({progress:i,of:f.d.digit?f.d.m:33});
    };
    if(mode==='cpu'){
      const q=N75Runs.cpu(a.x,f,src,progress);
      self.postMessage({cpu:q.stats});return;
    }
    const first=N75Runs.npu(a,f);
    self.postMessage({first:true,npu:first.stats,d:f.d,events:first.record.events,
                      raw:first.raw,input:f.input,hidden:first.hidden});
    const warm=N75Runs.npu(a,f,{reuse:true});
    const gpu=N75Runs.gpu(g,f,src);
    const cpu=ink||name==='1'||name==='10'?N75Runs.cpu(a.x,f,src).stats:null;
    self.postMessage({warm:warm.stats,gpu:gpu.stats,cpu});
  }catch(error){self.postMessage({error:error.message})}
};
