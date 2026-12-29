// This script is appended to the bundled toolchain in an isolated Worker.
// It receives plain data, source text and a compiled Verilog/Wasm model.
// It never evaluates the submitted source as JavaScript.
let files;
self.onmessage=event=>{
  try{
    const {chip,mode,cpu,kernel,source,waves,images,digits,view,width,iterations,libs}=event.data;
    files=libs;
    const g=G7Host.attach(new WebAssembly.Instance(chip).exports);
    const progress=(index,total)=>postMessage({progress:index,total});
    if(cpu){
      if(mode==='matrix'){
        const task=FabricRuns.tiles(g.x,source);
        let q;
        do{
          q=task.next();
          if(!q.done)progress(q.job+1,task.total);
        }while(!q.done);
        const {cpu,boot,input,run,output,total}=q.stats;
        postMessage({raw:q.actual,stats:{cycles:cpu,boot,input,run,output,total,cold:boot+total}});
      }else{
        const b=FabricRuns.batch(g.x,source,digits,images,i=>{
          if(i%25===0||i===images.length)progress(i,images.length);
        });
        const {boot,timing,raw}=b;
        postMessage({raw,hidden:Uint8Array.from(b.list.flatMap(r=>r.hidden)),
           stats:{cycles:b.cpu,boot,...timing,cold:boot+timing.total}});
      }
      return;
    }
    const Z=G7Runs;
    let q;
    if(mode==='matrix')q=Z.matrix(g,source,{waves});
    else if(mode==='digits')q=Z.digits(g,source,digits,images,{waves});
    else if(mode==='fractal')q=Z.fractal(g,source,{waves,view,width,iterations});
    else{
      const program=G7.assemble(source);
      const budget=Math.min(program.budget,100000);
      // Fixed I/O layouts. Untrusted programs use a fresh private model.
      let args=[],input,start,words;
      if(kernel==='digits'){
        input=FabricRuns.batchInput(digits,digits.examples);start=131072;words=120;
      }else if(kernel==='vector'){
        input=Uint32Array.from({length:256},(_,i)=>17*i-1275);start=1024;words=256;
      }else if(kernel==='fractal'){
        input=new Uint32Array(4);start=16384;words=128*80;
        const [x,y,step,jx,jy]=Z.views.julia;
        args=[160,128,x,y,step,28,jx,jy].map(v=>v>>>0);
      }else{
        input=new Uint32Array(FabricRuns.inputs().buffer);start=32768;words=16384;
      }
      q=Z.run(g,program,{capture:7,budget,args},input,start,words,start===32768);
      q.start=start;q.budget=budget;
    }
    if(q.record.length&&!q.record.lost&&!q.record.missed&&!q.record.truncated)Z.verifyTrace(q);
    const {at,packed,...record}=q.record;
    delete q.traffic;
    delete q.program;
    postMessage({...q,record});
  }catch(e){
    postMessage({error:e.message,line:e.line,pc:e.pc});
  }
};
