const fs=require('node:fs'),assert=require('node:assert/strict');
const B=require('../site/b32.js'),H=require('../site/b32-host.js');
const F=require('../site/fox2.js'),Prof=require('../site/fox2-profile.js');
const wasm=new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'));
const read=p=>fs.readFileSync(p,'utf8');
function host(){
  const d=H.attach(new WebAssembly.Instance(wasm).exports);
  d.power();return d;
}
function start(d,build){
  const pkg=B.unpack(B.pack(build));
  const upload=d.load(pkg);d.launch();
  return {d,upload,pkg,trace:Prof.open(d,build)};
}
function run(d,source,options={},rc=2){
  const f=F.compile(source,options);
  const {trace}=start(d,f);
  const s=trace.run();
  assert.equal(s.rc,rc,'unexpected '+s.reason+' at '+s.pc+', line '+f.listing[s.pc>>>2]?.line);
  assert.equal(s.retired,trace.profile.retired);
  assert.equal(B.assemble(f.asm).words.length,f.listing.length);
  return {s,f,p:trace.profile,mem:name=>Prof.read(d,f.layout.find(x=>x.name===name)).data};
}
module.exports={B,H,F,Prof,host,start,run,read,assert};
