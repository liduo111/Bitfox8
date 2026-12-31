// Capture the R16 WebAssembly observer records. Run inside a
// V7.6 source checkout. Only numerical checks and accepted signals are retained.
const path=require('node:path'),fs=require('node:fs');
const src=n=>path.resolve(process.cwd(),n);
const H=require(src('site/n75-host.js')),R=require(src('site/n75-runs.js'));
const a=H.attach(new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(src('generated/bitfox.wasm')))).exports);
const output=src('generated/waves');
fs.mkdirSync(output,{recursive:true});
const model=require(src('experiments/digits/model.json'));
const images=fs.readFileSync(src('experiments/digits/test.bin'));
for(const key of ['matrix','2000']){
  const f=R.fixture(key,model,images);
  for(const reuse of [false,true]){
    const q=R.npu(a,f,{reuse});
    const data=Buffer.from(q.record.events.buffer,q.record.events.byteOffset,q.record.events.byteLength);
    fs.writeFileSync(path.join(output,key+'-'+Number(reuse)+'.events'),data);
    console.log('PASS',key,reuse?'warm':'first',q.stats.cycles,'RTL events',data.byteLength);
  }
}
