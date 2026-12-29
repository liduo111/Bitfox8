// Shared browser and command-line fixtures. Inputs are byte-identical
// to FabricRuns. Scalar references never feed an accelerator or its clock.
const N75Runs=(()=>{
  const web=typeof module==='undefined';
  const R=web?FabricRuns:require('./fabric-runs.js'),D=web?N75:require('./n75.js');
  const H=web?N75Host:require('./n75-host.js'),Z=web?G7Runs:require('./g7-runs.js');
  const F=web?Fox3:require('./fox3.js'),N=web?FoxNN:require('./fox-nn.js');
  function ensure(ok,message){if(!ok)throw Error('N75 · '+message)}
  function equal(a,b,name){
    ensure(a.length===b.length,name+' length');
    for(let i=0;i<a.length;i++)ensure(a[i]===b[i],name+'['+i+']');
  }
  function fixture(name,model,test,seed=13){
    if(name==='matrix'){
      const bytes=R.inputs(seed),input=new Uint32Array(bytes.buffer);
      return {name,d:D.matrix(),input,seed,out:R.matrix(bytes),hidden:new Uint8Array(),waves:4};
    }
    const count=Number(name),d=D.digits(count);
    ensure(count<=10||test.length>=64*count,'test image file');
    const images=count<=10?model.examples.slice(0,count):
      Array.from({length:count},(_,i)=>test.subarray(i*64,i*64+64));
    const input=R.batchInput(model,images);
    const refs=images.map(image=>R.infer(model,image));
    const hidden=Uint8Array.from(refs.flatMap(q=>q.hidden));
    const out=Int32Array.from(refs.flatMap(q=>[...q.scores,q.prediction,+(q.prediction!==10)]));
    return {name:String(count),d,input,out,hidden,model,images,waves:count===1?1:count===10?2:4};
  }
  function verify(f,raw,hidden,cycles){
    const {d,out}=f;
    ensure(raw.length===d.words,'output length');
    if(d.digit){
      equal(hidden,f.hidden,'hidden');
      for(let i=0;i<raw.length;i++){
        if(i%12===11){
          ensure(out[i]?raw[i]>0&&raw[i]<=cycles:raw[i]===0,'stamp '+(i/12|0));
        }else ensure(raw[i]===out[i],'logit / ID '+i);
      }
    }else equal(raw,out,'matrix');
  }
  function npu(a,f,opts={}){
    const run=a.run(f.d,f.input,{ticket:!f.d.digit,...opts});
    verify(f,run.raw,run.hidden,run.stats.cycles);
    H.verifyTrace(run);
    return run;
  }
  function gpu(g,f,source,waves=f.waves){
    const q=f.d.digit?N.classify(g,N.classifier({waves,fused:true,aligned:f.d.m%8===0}),
                                 f.model,f.images,{capture:4}):
      Z.matrix(g,F.compile(source('panels.fox3')).gpu,{seed:f.seed,waves,capture:0});
    equal(q.input,f.input,'GPU upload');
    verify(f,q.raw,q.hidden,q.stats.cycles);
    return q;
  }
  function cpu(x,f,source,progress){
    let stats,raw,hidden;
    if(f.d.digit){
      const q=R.batch(x,source('batch.fox2'),f.model,f.images,progress);
      equal(q.input,f.input,'B32 upload');
      stats={...q.timing,codeBytes:q.build.words.byteLength,boot:q.boot,cycles:q.cpu};
      raw=q.raw;hidden=Uint8Array.from(q.list.flatMap(v=>v.hidden));
    }else{
      const panel=R.tiles(x,source('tiles.fox2'),{seed:f.seed});
      equal(new Uint32Array(panel.input.buffer),f.input,'B32 upload');
      let q,n=0;
      do{q=panel.next();if(progress)progress(++n)}while(!q.done);
      stats={...q.stats,cycles:q.stats.cpu};raw=q.actual;
    }
    const {codeBytes,boot,cycles,input,run,output,total}=stats;
    verify(f,raw,hidden,cycles);
    return {raw,hidden,stats:{codeBytes,boot,cycles,input,run,output,total,cold:boot+total}};
  }
  return {fixture,verify,npu,gpu,cpu};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=N75Runs;
