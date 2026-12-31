// Drive several dependent kernels without resetting the circuit or XRAM.
// Each BFX2 image is loaded once, then the launch width and item count
// change. Histogram and prefix values must survive between parallel phases.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const F=require('../site/fox4.js'),H=require('../site/q8-host.js'),R=require('../site/q8-runs.js');
const stress=process.argv.includes('--stress');
const grains=stress?[1,2,7,13,64,4096]:[7,4096];
const counts=stress?[0,1,7,31,32,39,64,79,173,257]:[0,1,39];
const source=grain=>`use threads;
u32 scramble(u32 v){
    u32 x = v*1664525+1013904223;
    return (x ^ (x>>17)) + v/257 + v%33;
}
void main(){
    u32 n=shared_get(0);
    u32 nt=thread_count();
    u32 h=thread_id();
    parallel block for(u32 b=0;b<32;b++){
       shared_set(128+b*4,0);
       shared_set(256+b*4,0);
    }
    parallel dynamic(262128, ${grain}) for(u32 i=0;i<n;i++){
       u32 x=scramble(shared_get(4096+i*4));
       shared_set(16384+i*4,x);
       atomic_add(128+(x&31)*4,1);
    }
    parallel weighted for(u32 b=0;b<32;b++){
       u32 s=0;
       for(u32 j=0;j<=b;j++)s+=shared_get(128+j*4);
       shared_set(256+4*b,s);
    }
    u32 check=0;
    parallel for(u32 i=0;i<n;i++){
       u32 x=shared_get(16384+i*4);
       u32 rank=shared_get(256+(x&31)*4);
       check+=rank;
       shared_set(32768+i*4,x^rank);
    }
    shared_set(512+4*h,check);
    barrier();
    single {
        u32 total=0;
        for(u32 i=0;i<nt;i++)total+=shared_get(512+4*i);
        shared_set(4,total);
    }
    if(shared_get(380)!=n)trap();
}`;

function check(d,n,count,input){
  // Use a scalar reference with explicit modulo-2^32 semantics.
  const xs=input.slice(0,count).map(x=>{
    const y=(Math.imul(x,1664525)+1013904223)>>>0;
    return (y^(y>>>17))+Math.floor(x/257)+x%33;
  });
  const hist=new Uint32Array(32);
  for(const x of xs)hist[x&31]++;
  let sum=0,checksum=0;
  const cdf=hist.map(x=>sum+=x);
  const out=xs.map(x=>{checksum+=cdf[x&31];return x^cdf[x&31]});
  d.upload(0,Uint32Array.of(count,0xaaaaaaaa,2222,3333));
  d.upload(4096,input);
  d.upload(16384,new Uint32Array(260).fill(0x12345678));
  d.upload(32768,new Uint32Array(260).fill(0x87654321));
  d.run(n,{limit:160000});
  assert.deepEqual(d.read(0,4).words,Uint32Array.of(count,checksum,2222,3333));
  assert.deepEqual(d.read(128,32).words,hist);
  assert.deepEqual(d.read(256,32).words,cdf);
  const checks=d.read(512,4).words;
  for(let h=0;h<n;h++){
    let total=0;
    for(let i=h;i<count;i+=n)total+=cdf[xs[i]&31];
    assert.equal(checks[h],total);
  }
  for(const [off,arr,canary] of [[16384,xs,0x12345678],[32768,out,0x87654321]]){
    const got=d.read(off,260).words;
    assert.deepEqual(got.slice(0,count),arr);
    assert(got.slice(count).every(x=>x===canary));
  }
  assert.deepEqual(d.read(4096,260).words,input);
  assert.deepEqual(d.read(1024,4).words,Uint32Array.of(314159,271828,42,1));
}

let rounds=0,total=0,seed=339081;
function next(){return seed=(Math.imul(22695477,seed)+1)>>>0}
const images=grains.map(grain=>F.isa.unpack(F.isa.pack(F.compile(source(grain)))));
for(const {name,physical} of R.targets){
  const d=H.attach(fs.readFileSync('generated/'+name+'.wasm'));
  d.reset();
  // A word in a different cache line must even survive image replacement.
  d.upload(1024,Uint32Array.of(314159,271828,42,1));
  for(const [index,image] of images.entries()){
    d.load(image);
    for(let n=1;n<=physical;n++)for(const count of counts){
      const input=Uint32Array.from({length:260},(_,i)=>i<4?[0,0xffffffff,0x80000000,0xff000011][i]:next());
      try{check(d,n,count,input)}
      catch(e){throw new Error(name+' team '+n+' items '+count+' grain '+grains[index],{cause:e})}
      rounds++;total+=count;
    }
  }
}
assert.equal(rounds,stress?1560:156);
assert.equal(total,stress?106548:2080);
console.log('PASS',rounds,'Q8 launches,',total,'inputs, 8 circuits, histogram, scan, reduction, bounds and persistent XRAM');
