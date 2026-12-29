// Fox 3 passes on the synthesized design. Independent integer arithmetic,
// discontinuous control flow, mutable buffers, driver and fault boundaries.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {execFileSync}=require('node:child_process');
const F=require('../site/fox3.js'),G=require('../site/g7.js'),H=require('../site/g7-host.js');
const X=require('../site/xmem.js'),C=require('../site/fox-compute.js'),B=require('../site/b32.js');
const wasm=new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'));
const hardware=()=>new WebAssembly.Instance(wasm).exports;
const source=n=>fs.readFileSync('site/'+n+'.fox3','utf8');
const compiler=code=>F.compile(code).gpu;
const k=body=>compiler('kernel void probe(buffer x, buffer y) { '+body+' }');
const rt=C.attach(hardware()),a=rt.alloc(256),b=rt.alloc(256);
assert.equal(rt.bytes,2048);
let seed=278314;
const random=()=>seed=(Math.imul(seed,1664525)+1013904223)>>>0;
const data=Uint32Array.from({length:256},random);
data.set([0,1,0x7fff,0x8000,65535,65536,0x7fffffff,0x80000000,0xffffffff,0x80008000,0xffff8000]);
rt.upload(a,data);
const results=()=>rt.download(b).words;
const match=fn=>assert.deepEqual([...results()],Array.from(data,(x,i)=>fn(x|0,i)>>>0));
const square=k('v32 n=x[global_id()]; y[global_id()] = n * (n + 65537);');
const shift=k('y[global_id()] = x[global_id()] * 3 + global_id();');
const id=rt.enqueue(square,[a,b]);rt.enqueue(square,[a,b]);rt.enqueue(shift,[b,a]);
assert.throws(()=>rt.free(a));assert.throws(()=>rt.upload(b,data));assert.throws(()=>rt.download(b));
assert.equal(rt.wait(id)[0].cached,false);
const [second,third]=rt.wait();assert(second.cached&&second.load===0&&!third.cached);
match(x=>Math.imul(x,x+65537));
assert.deepEqual([...rt.download(a).words],Array.from(data,(x,i)=>(Math.imul(x,x+65537)*3+i)>>>0));
rt.upload(a,data);
rt.run(k('v32 n=x[global_id()]; y[global_id()] = (n<0 ? 11 : 22) + (n==1 ? 11 : 22);'),[a,b]);
match(x=>(x<0?11:22)+(x===1?11:22));
rt.run(k('v32 n=x[global_id()]; for(i32 i=0;i<9;i++){ if(i==3) continue; if(i>=7) break; n=n*3+i; } y[global_id()]=n;'),[a,b]);
match(x=>{for(let i=0;i<7;i++)if(i!==3)x=(Math.imul(x,3)+i)|0;return x});
rt.run(k('i32 z=wave_id(); v32 n=lane_id(); if (z==0 || z==1) n+=7; else if(z>=2 && z!=3) n-=8; else n*=3; y[global_id()]=n;'),[a,b]);
match((x,i)=>i<128?(i&63)+7:i<192?(i&63)-8:(i&63)*3);
rt.run(k('v32 n=x[global_id()]; v32 c=dot8(n,n,0x01010101); y[global_id()]=n+c;'),[a,b]);
match(x=>2*x+(x>>24)+(x<<8>>24)+(x<<16>>24)+(x<<24>>24));
assert.throws(()=>rt.run(k('trap();'),[a,b]),/TRAP/);
assert(!rt.pending);rt.run(shift,[a,b]);match((x,i)=>3*x+i);
const saved=rt.alloc(64);
assert.throws(()=>rt.enqueue(shift,[a,saved]));
rt.free(saved);assert.throws(()=>rt.free(saved));assert.throws(()=>rt.download(saved));
assert.throws(()=>rt.download(a,257));assert.throws(()=>rt.upload(a,data,1));
assert.throws(()=>rt.alloc(65536));assert.throws(()=>rt.enqueue(shift,[a]));
assert.throws(()=>rt.enqueue(shift,[a,{offset:0}]));
const more=rt.alloc(1);assert.equal(more.offset,2048);assert.equal(rt.download(more).words[0],0);
rt.free(more);
const iterations=process.argv.includes('--stress')?160:16;
for(let j=0;j<iterations;j++){
  const c=random()|0,d=random()|0,r=random()&31;
  const code='v32 n=x[global_id()]; v32 scale=n ^ '+d+'; v32 v=(n+'+c+')*scale; y[global_id()]=(v >> '+r+') ^ shr(v,'+r+');';
  rt.run(k(code),[a,b]);
  match(x=>{const v=Math.imul(x+c,x^d);return (v>>r)^(v>>>r)});
}
for(const bad of ['v32 a=missing;','v32 t=3; if (t) trap();','i32 z=lane_id();',
   'y[lane_id()]=3;','y[global_id()]=x[0];','break;','v32 t;','v32 t=wave_id(1);',
   'v32 t=0; t+=v32(7)>>32;','i32 z=1; i32 z=2;','v32 t=x[global_id()]; store64(0,shuffle(t,3));',
   'v32 t=mm(0,1,3);','barrier(1);','tile_a(0,8,0,20);','i32 a=1; const i32 b=a;','x=3;',
   'i32 a=1;'.repeat(600),'fence();'.repeat(257)])
  assert.throws(()=>k(bad),e=>e instanceof SyntaxError&&e.line>0,bad);
assert.throws(()=>compiler('kernel void t() @ 5 {}'));
assert.throws(()=>compiler('kernel void t() {} kernel void t() {}'));
assert.throws(()=>compiler('kernel void t(i32 a,i32 b,i32 c,i32 d,i32 e,i32 f,i32 g,i32 h,i32 i){}'));
assert.throws(()=>compiler('v32 bad(v32 a){return bad(a);} kernel void t(){store64(0,bad(1));}'));
const pressure=Array.from({length:16},(_,i)=>'v32 v'+i+'=load64('+i*256+');');
assert.throws(()=>k(pressure.join('')+'store64(0,'+pressure.map((_,i)=>'v'+i).join('+')+');'),/15/);
const g=H.attach(hardware()),d=g.x.d;
const {gpu,cpu}=F.compile(source('dispatch'));
g.power();d.load(cpu);d.launch();
for(let i=1;i<=2;i++){
  assert.equal(d.run().rc,1);assert.equal(d.peek(4),256*i);assert(d.peek(0)>0);
  assert.equal(g.read(5),gpu.words.length);assert.equal(g.read(32),(i-1)*2048);
}
assert.equal(d.run().rc,2);assert.equal(g.read(5),0);
const multi=F.compile('kernel void a(){store(0,7);} kernel void b(){store(0,9);} host { void main(){launch_a(); compute_wait(); launch_b(); compute_wait(); compute_release();} }');
g.power();d.load(multi.cpu);d.launch();assert.equal(d.run().rc,2);assert.equal(g.x.read(X.BASE),9);
const out=path.resolve('generated/test-fox3');
const run=(...args)=>execFileSync(process.execPath,['tools/fox3.cjs',...args],{encoding:'utf8'});
run('build','site/dispatch.fox3','-o',out);
assert.deepEqual(B.unpack(fs.readFileSync(out+'.bfx2')).words,cpu.words);
assert.deepEqual(G.unpack(fs.readFileSync(out+'.bfg7')).words,gpu.words);
assert.match(run('run','site/dispatch.fox3','--host'),/STOP .* 512/);
fs.writeFileSync(out+'.in',data);
run('run','site/vector.fox3','--input',out+'.in','--trace',out+'.csv','--read','1024,256','-o',out);
const bin=fs.readFileSync(out+'.bin');
for(let i=0;i<256;i++)assert.equal(bin.readInt32LE(4*i),Math.max(0,(3*data[i]+7)^(i&63)));
console.log('PASS Fox 3 ·',256*iterations,'random lane results, full i32 multiply, masks, CFG, pressure, fault recovery, two dispatch paths, CLI and B32 reuse');
