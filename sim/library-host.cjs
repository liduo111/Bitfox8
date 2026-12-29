// Replay changing inputs on one CPU-owned device program. Check every
// output word on both sides of SHOW, including the classifier timestamps.
const fs=require('node:fs'),assert=require('node:assert/strict');
const B=require('../site/fox-blas.js'),N=require('../site/fox-nn.js'),H=require('../site/g7-host.js');
const L=require('../site/fox-gallery.js'),O=require('../site/fox-offload.js');
const mod=new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'));
const g=H.attach(new WebAssembly.Instance(mod).exports);
const table=['kernel,cpu_words,gpu_words,b32_load,cpu_first,cpu_resident,gpu_first,gpu_repeat,release,upload,download,checked'];
const model=require('../experiments/digits/model.json'),test=fs.readFileSync('experiments/digits/test.bin');
const images=Array.from({length:2000},(_,i)=>test.subarray(64*i,64*i+64));
let checked=0;
for(const [name,p] of [
  ['vector',B.vector({n:1497,op:'axpy',alpha:-1.25})],
  ['dot',B.vector({n:673,op:'dot'})],
  ['batch',B.gemm({m:11,n:17,k:71,batch:2,beta:1,type:'bf16',transposeB:true,sharedB:true})],
  ['dense',L.build('dense')],
  ['mlp',L.build('mlp')],
  ['classify',L.build('classify')]
]){
  const q=[0,1].map(i=>p.kind==='digits'?N.classify(g,p,model,i?images.slice().reverse():images,{capture:4}):
    B.measure(g,p,L.data(p,51+i),{capture:0}));
  assert(q[0].raw.some((v,i)=>v!==q[1].raw[i]),'inputs must change');
  const start=checked;
  const r=O.run(g,p,q.map(v=>v.input),{onRead:(raw,i)=>{
    assert.deepEqual(raw,q[i].raw);checked+=raw.length;
  }});
  const [first,second]=r.launches;
  assert(first.b32>second.b32&&second.b32>second.gpu);
  assert.equal(first.gpu,q[0].stats.cycles);assert.equal(second.gpu,q[1].stats.cycles);
  assert.equal(g.read(5),0);
  table.push([name,r.code.cpu.words.length,p.kernel.words.length,r.load,first.b32,second.b32,first.gpu,
    second.gpu,r.release,first.upload,first.output,checked-start].join(','));
}
const text=table.join('\n')+'\n';
fs.writeFileSync('generated/library-host.csv',text);
if(process.argv.includes('--write'))fs.writeFileSync('reports/library-host.csv',text);
else assert.equal(text,fs.readFileSync('reports/library-host.csv','utf8').replaceAll('\r',''));
console.log('PASS B32 residency and release ·',checked,'output words verified with changing inputs');
console.log(text.trim());
