// N75 batch sweep. Run at the root of the V7.6 NPU SDK or full source tree.
const fs=require('node:fs'),assert=require('node:assert/strict');
const get=p=>require('../'+p);
const H=get('site/n75-host.js'),R=get('site/n75-runs.js'),G=get('site/g7-host.js');
const state=get('generated/n75.json'),model=get('experiments/digits/model.json');
const test=fs.readFileSync('experiments/digits/test.bin');
const program=n=>fs.readFileSync('site/'+n,'utf8');
const w=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports;
const a=H.attach(w),g=G.attach(w);
assert.equal(a.power().rows,16);
const counts=[...Array.from({length:129},(_,i)=>i+1),
  144,160,192,224,240,255,256,257,320,384,448,511,512,513,640,768,1024,1536,1984,1999,2000];
if(process.argv[2]==='--sizes'){
  console.log(JSON.stringify(counts));
  process.exit(0);
}
const list=process.argv.length>2?process.argv.slice(2).map(Number):counts;
assert(list.length&&list.every(m=>Number.isInteger(m)&&m>=1&&m<=2000),'batch must be 1..2000');
console.log('count,macs,b32,g7,n75,warm,b32_io,g7_io,n75_io,warm_io,stream_io,warm_stream_io,early_bytes,issues,g7_waves,wave1,wave2,wave3,wave4,stream_core,warm_stream_core');
for(const m of list){
  const f=R.fixture(String(m),model,test);
  const ref=state.jobs[m];
  // Every sample re-executes B32 and all four GPU wave counts.
  const cpu=R.cpu(a.x,f,program).stats;
  const gpu=[1,2,3,4].map(n=>R.gpu(g,f,program,n).stats);
  const best=gpu.reduce((a,b)=>a.cycles<=b.cycles?a:b);
  const run=(reuse,stream)=>{
    // A warm run follows its own cold launch on exactly the same weights.
    const q=R.npu(a,f,{reuse,stream,traffic:stream&&m*12>256});
    if(stream&&m*12>256)H.verifyReadback(q);
    return q.stats;
  };
  const npu=run(false,false),warm=run(true,false);
  const flow=run(false,true),both=run(true,true);
  for(const s of [cpu,...gpu,npu,warm,flow,both]){
    assert.equal(s.total,s.input+s.output+s.run);
    assert.equal(s.cold,s.total+s.boot);
  }
  if(ref){
    for(const [field,q] of Object.entries({cpu,gpu:best,npu,warm})){
      for(const k of ['cycles','total'])assert.equal(ref[field][k],q[k]);
    }
    if(ref.stream)assert.equal(flow.total,ref.stream.total);
  }
  assert.equal(cpu.input,best.input);
  assert.equal(cpu.input,npu.input);
  assert.equal(cpu.output,best.output);
  assert.equal(cpu.output,npu.output);
  assert.equal(f.d.macs,1776*m);
  console.log([m,f.d.macs,cpu.cycles,best.cycles,npu.cycles,warm.cycles,cpu.total,best.total,npu.total,warm.total,
    flow.total,both.total,flow.earlyBytes,npu.issues,best.waves,...gpu.map(q=>q.cycles),flow.cycles,both.cycles].join(','));
}
