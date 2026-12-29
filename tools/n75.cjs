#!/usr/bin/env node
// ABI-1 command line. A single launch is replayed through B32 as well
// as host AXI. Tensor plans stage their own sequence of descriptors.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const D=require('../site/n75.js'),H=require('../site/n75-host.js'),T=require('../site/n75-tensors.js');
const B=require('../site/b32.js'),F=require('../site/fox2.js'),R=require('../site/fabric-runs.js');
const file=name=>fs.readFileSync(path.resolve(__dirname,'..',name));
function main(argv){
  let prefix=null;
  const stream=argv.includes('--stream');
  if(stream)argv.splice(argv.indexOf('--stream'),1);
  const at=argv.indexOf('-o');
  if(at!==-1){
    if(at!==argv.length-2||!argv[at+1])throw Error('use -o PREFIX at the end');
    prefix=argv[at+1];argv.splice(at,2);
  }
  if(!argv.length||argv[0]==='--help'){
    console.log('node tools/n75.cjs matrix | digits [1..2000] | JOB.json [--stream] [-o PREFIX]');
    console.log('Use --stream to drain committed output while the NPU runs. Single jobs also run the baseline.');
    console.log('Single-job JSON uses {shape,tensors}. Add "kind":"linear" or "kind":"conv2d" for automatic tiling.');
    return;
  }
  const [name,count='10']=argv;
  if(argv.length>(name==='digits'?2:1))throw Error('unexpected arguments');
  const w=new WebAssembly.Instance(new WebAssembly.Module(file('generated/bitfox.wasm'))).exports;
  const a=H.attach(w),{x}=a,M=0x20000000;
  const save=(ext,data)=>{
    if(!prefix)return;
    fs.mkdirSync(path.dirname(path.resolve(prefix)),{recursive:true});
    fs.writeFileSync(prefix+'.'+ext,data);
  };
  const binary=v=>Buffer.from(v.buffer,v.byteOffset,v.byteLength);
  const describe=o=>save('json',JSON.stringify(o,null,2)+'\n');
  let d,input,out,hidden,images,model;
  if(name==='matrix'){
    const bytes=R.inputs(13);
    d=D.matrix();input=new Uint32Array(bytes.buffer);out=R.matrix(bytes);
  }else if(name==='digits'){
    d=D.digits(Number(count));
    model=JSON.parse(file('experiments/digits/model.json'));
    const samples=file('experiments/digits/test.bin');
    images=d.m<=10?model.examples.slice(0,d.m):
      Array.from({length:d.m},(_,i)=>samples.subarray(64*i,64*i+64));
    input=R.batchInput(model,images);
    const results=images.map(v=>R.infer(model,v));
    out=Int32Array.from(results.flatMap(q=>[...q.scores,q.prediction,+(q.prediction!==10)]));
    hidden=Uint8Array.from(results.flatMap(q=>q.hidden));
  }else{
    const {shape,tensors,kind='single',tile,order}=JSON.parse(fs.readFileSync(name,'utf8'));
    if(kind==='conv2d'||kind==='linear'){
      const {out,hidden,...meta}=T[kind](a,shape,tensors,{capture:true,guard:true,stream,tile,order});
      save('i32',binary(out));if(hidden)save('hidden',binary(hidden));describe(meta);
      console.log('N75',kind,meta.shape.join('x'),meta.jobs.length,'jobs,',meta.core,'core clocks,',
                  meta.clocks,'summed device windows,',out.length,'logical words');
      return;
    }
    if(kind!=='single'||shape?.digit)throw Error('unsupported job type');
    d=D.layout(shape);input=D.pack(d,tensors);
    ({out,hidden}=D.reference(d,input));
  }
  const q=a.run(d,input,{ticket:name==='matrix'});
  H.verifyTrace(q);
  if(hidden)assert.deepEqual(q.hidden,hidden);
  function verify(raw,cycles){
    assert.equal(raw.length,out.length);
    for(let i=0;i<out.length;i++){
      if(d.digit&&i%12===11)assert(out[i]?raw[i]>0&&raw[i]<=cycles:raw[i]===0);
      else assert.equal(raw[i],out[i],'output word '+i);
    }
  }
  verify(q.raw,q.stats.cycles);
  const host=D.host(d),artifact=B.pack(F.compile(host));
  a.power();x.d.load(B.unpack(artifact));x.d.launch();x.upload(M,input);
  x.upload(M+d.y,new Uint32Array(d.words).fill(0xabcdef12));
  const end=x.d.run();
  assert.equal(end.rc,2,end.reason);assert.equal(x.d.peek(0),q.stats.cycles);
  const result=new Int32Array(x.download(M+d.y,d.words).words.buffer);
  verify(result,x.d.peek(0));assert.deepEqual(result,q.raw);
  save('fox2',host);save('bfx2',artifact);
  save('input',binary(input));save('output',binary(q.raw));
  if(q.hidden.length)save('hidden',binary(q.hidden));
  let streamed;
  if(stream){
    const flow=a.run(d,input,{ticket:name==='matrix',stream:true});
    H.verifyTrace(flow);verify(flow.raw,flow.stats.cycles);
    assert.deepEqual(flow.hidden,q.hidden);
    streamed=flow.stats;
    save('stream.output',binary(flow.raw));
    console.log('PASS overlapped download',streamed.cycles,'contended core clocks,',
                streamed.total,'with transfers,',streamed.earlyBytes,'bytes before done poll');
  }
  describe({descriptor:d,stats:q.stats,b32Cycles:end.cycles,streamed});
  console.log('PASS N75 + B32',d.m,d.k,d.h,d.n,q.stats.cycles,'core clocks,',
              q.stats.total,'with transfers,',d.words,'checked words,',q.hidden.length,'hidden bytes');
}
try{main(process.argv.slice(2))}catch(e){console.error('N75:',e.message);process.exitCode=1}
