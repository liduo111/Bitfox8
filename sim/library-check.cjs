// Run on the synthesized SoC and construct replay packets for independent
// native pin-level verification. Never use an SDK packer in the CPU oracle.
const assert=require('node:assert/strict'),fs=require('node:fs');
const B=require('../site/fox-blas.js'),N=require('../site/fox-nn.js'),C=require('../site/fox-compute.js');
const G=require('../site/g7.js'),H=require('../site/g7-host.js'),Z=require('../site/g7-runs.js');
const P=require('../site/fox-profile.js'),D=require('../site/fp-runs.js'),L=require('../site/fox-gallery.js');
const R=require('./library-reference.cjs'),{encode,decode}=require('./fp-reference.cjs');
const {narrow}=require('./mixed-reference.cjs');
const replay=require('./compute-replay.cjs').replay('libraries');
const image=new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'));
const chip=()=>new WebAssembly.Instance(image).exports;
const g=H.attach(chip()),stress=process.argv.includes('--stress'),write=process.argv.includes('--write');
const file=name=>fs.readFileSync('site/'+name+'.fox3','utf8');
const table=['name,type,shape,algorithm,waves,words,cycles,issued,reads,writes,sram_bytes,mac_feeds,fp_feeds,arith_io_overlap,input,output,total,cold'];
let compared=0,features=0,ticks=0,profiles=0;
function equal(a,b,label){
  assert.equal(a.length,b.length,label);
  for(let i=0;i<a.length;i++)assert.equal(a[i]>>>0,b[i]>>>0,label+' ['+i+']');
  compared+=a.length;
}
function checkProfile(q){
  const {profile:p,stats:s,record:r}=q;
  assert.equal(p.cycles,s.cycles);assert.equal(p.all.clocks,s.cycles);assert.equal(p.all.issued,s.issued);
  assert.equal(p.all.sleep+p.all.blocked,s.stalls);assert.deepEqual(p.perWave,s.perWave);
  assert(p.hotspots.length>0&&p.windows.length<=128);
  assert.equal(P.csv(p).trim().split('\n').length,p.windows.length+1);
  assert.equal(p.hotspots.reduce((n,j)=>n+j.issued,0),s.issued);
  if(r.length&&!r.lost){
    const exact=new Map();
    let reads=0,writes=0,writebacks=0,overlap=0,int8=0,fp=0,blocked=0,gap=0;
    for(let i=0;i<r.length;i++){
      const e=r.at(i);
      if(e.issue)exact.set(e.pc,1+(exact.get(e.pc)||0));
      reads+=+e.read;writes+=+e.store;writebacks+=+e.write;
      int8+=+e.mac;fp+=+e.fpFeed;
      if((e.mac||e.fpFeed)&&(e.read||e.store))overlap++;
      if(!e.issue&&e.ready)blocked++;
      if(!e.issue&&!e.mac&&!e.fpFeed&&!e.read&&!e.store)gap++;
    }
    for(const [name,n] of Object.entries({reads,writes,writebacks,overlap,int8,fp,blocked,gap}))
      assert.equal(n,p.all[name==='fp'?'floating':name],name);
    for(const row of p.code)assert.equal(row.issued,exact.get(row.pc)||0);
  }
  ticks+=p.cycles;profiles++;
}
function report(plan,q,label,shape){
  const s=q.stats;
  const kind=plan.algorithm||(plan.fused===undefined?(['dot','asum'].includes(plan.kind)?'reduction':'elementwise'):plan.fused?'fused':'split');
  table.push([label,plan.type||'i8',shape,kind,s.waves,plan.kernel.words.length,s.cycles,s.issued,
    s.reads,s.writes,16*(s.reads+s.writes),s.beats,q.profile.all.floating,q.profile.all.overlap,
    s.input,s.output,s.total,s.cold].join(','));
}
function checkHidden(p,q,expected){
  const {record:r}=q,fp=p.type!=='i8',size=fp?2:1,parts=p.hp*size/8;
  const count=[0,0,0,0];
  assert(!r.truncated);assert.equal(r.packs,p.mp/8*parts);
  for(let i=0;i<r.packs;i++){
    const packet=r.packed(i),j=count[packet.wave]++,row=8*(packet.wave+Math.floor(j/parts)*p.waves);
    assert.equal(packet.part,j%parts);
    for(let a=0;a<8&&row+a<p.m;a++)for(let b=0;b<8;b++){
      const byte=8*packet.part+b,col=Math.floor(byte/size);
      if(col>=p.h)continue;
      const v=expected[(row+a)*p.h+col];
      const bits=fp?narrow(encode(v),p.type==='bf16')>>>((byte&1)*8):v;
      assert.equal(packet.bytes[a*8+b],bits&255,'hidden byte '+i+'/'+a+'/'+b);
      features++;
    }
  }
}
function run(p,data,label='',save=false){
  const q=B.measure(g,p,data,{capture:23});
  const name=label||p.kind+' '+p.type,words=new Uint32Array(q.values.buffer);
  let shape=String(p.n);
  if(p.kind==='gemm'){
    equal(words,R.gemm(p,data),name);shape=[p.batch,p.m,p.n,p.k].join('x');
  }else if(p.kind==='mlp'){
    const ref=R.mlp(p,data);
    equal(words,ref.y,name);checkHidden(p,q,ref.hidden);
    shape=[p.m,p.k,p.h,p.n].join('x');
  }else equal(words,R.vector(p,data),name);
  checkProfile(q);
  if(label)report(p,q,label,shape);
  if(save)replay.add(p.kernel,[0],q.input,p.at,q.raw,q.stats,q.stats.fp,q.record);
  return q;
}
function paired(make,data,label){
  let first;
  for(const fused of [false,true]){
    const plan=make(fused),q=run(plan,data,label+(fused?'_fused':'_split'),true);
    if(!first){first=q;continue}
    equal(q.raw,first.raw,label+' fused vs split');
    const removed=plan.kind==='mlp'?plan.mp*plan.hp*4:plan.mp*plan.np*plan.batch*4;
    assert.equal((first.stats.reads-q.stats.reads)*16,removed);
    assert.equal((first.stats.writes-q.stats.writes)*16,removed);
    if(label.startsWith('dense')||plan.type==='i8')assert(q.stats.cycles<first.stats.cycles,label);
  }
}
for(const op of ['dot','axpy','asum','scal']){
  const p=B.vector({n:4093,op,alpha:-1.35});
  run(p,L.data(p),op,true);
  for(const n of [1,63,64,65,127,129,255,257]){
    const f=B.vector({op,n,waves:1+(n%4),alpha:.4375});
    const d=L.data(f,n);
    if(n===63)for(const [i,x] of [0,-0,1,0x7fc00000,0xff800000,0x7f800000,0x80000001].entries())d.x[i]=decode(x);
    run(f,d);
  }
}
for(const type of ['i8','fp16','bf16']){
  const dense={samples:63,inputs:61,outputs:51,type,waves:4};
  paired(fused=>N.dense({...dense,fused}),L.data(N.dense(dense)),'dense_'+type);
  const mlp={samples:31,inputs:39,hidden:23,outputs:24,type,waves:4};
  paired(fused=>N.mlp({...mlp,fused}),L.data(N.mlp(mlp)),'mlp_'+type);
  const shape={m:13,n:17,k:25,batch:3,type,bias:true,alpha:type==='i8'?-3:-.25,beta:type==='i8'?2:1.25,
               transposeA:true,transposeB:true,sharedB:true,activation:'relu'};
  const data=L.data(B.gemm(shape),38476);
  const a=run(B.gemm({...shape,algorithm:'stream'}),data,'batch_stream_'+type,true);
  const b=run(B.gemm({...shape,algorithm:'resident'}),data,'batch_resident_'+type,true);
  equal(a.raw,b.raw,'batch variants');
  run(B.gemm({m:7,n:91,k:117,type,bias:true,alpha:2,beta:-1}),
    L.data(B.gemm({m:7,n:91,k:117,type})),'wide_'+type,true);
  const big=B.gemm({m:3,n:11,k:319,type,bias:true});
  run(big,L.data(big),'long_k_'+type,true);
  for(const h of [1,64])for(const fused of [false,true]){
    const f=N.mlp({type,samples:9,inputs:63,hidden:h,outputs:55,fused,waves:3});
    run(f,L.data(f,792));
  }
}
// Tune on all requested launch shapes. Compare every candidate against
// the CPU and ensure the selected objective is minimal in the table.
const opt={m:17,n:32,k:39,type:'fp16',bias:true,activation:'relu'};
const fixture=L.data(B.gemm(opt));
const pick=B.tune(g,opt,fixture);
assert.equal(pick.trials.length,8);
assert.equal(pick.metrics.total,Math.min(...pick.trials.map(q=>q.total)));
for(const item of pick.trials){
  const plan=B.gemm({...opt,algorithm:item.algorithm,waves:item.waves});
  const q=run(plan,fixture,'tune_'+item.algorithm+'_'+item.waves);
  assert.equal(q.stats.total,item.total);
}
console.log('PASS tuning',JSON.stringify(pick.metrics));
// Snapshot the two gallery inputs so CLI, browser and published timings
// remain in lockstep. A separate CPU oracle verifies the winning outputs.
const tuning=['example,type,shape,algorithm,waves,words,cycles,total,cold,reads,writes,winner'];
for(const name of ['dense','mlp']){
  const observed=[];
  const best=L.tune(g,name,{},(v,count)=>{assert.equal(count,observed.push(v))});
  const p=best.plan,values=L.data(p);
  const shape=name==='dense'?[p.m,p.k,p.n]:[p.m,p.k,p.h,p.n];
  assert.deepEqual(best.trials,observed);
  assert.equal(observed.length,name==='dense'?8:4);
  assert.equal(best.metrics.total,Math.min(...observed.map(v=>v.total)));
  const q=B.measure(g,p,values,{capture:0});
  assert.equal(q.stats.total,best.metrics.total);
  assert.deepEqual(new Uint32Array(q.values.buffer),name==='dense'?R.gemm(p,values):R.mlp(p,values).y);
  for(const t of best.trials)tuning.push([name,p.type,shape.join('x'),t.algorithm,t.waves,
    t.words,t.cycles,t.total,t.cold,t.reads,t.writes,Number(t===best.metrics)].join(','));
}
const tuneCSV=tuning.join('\n')+'\n';
fs.writeFileSync('generated/library-tuning.csv',tuneCSV);
if(write)fs.writeFileSync('reports/library-tuning.csv',tuneCSV);
else assert.equal(fs.readFileSync('reports/library-tuning.csv','utf8').replaceAll('\r',''),tuneCSV);
// The fixed classifier uses the same image and parameter layout as V7.0.
const model=require('../experiments/digits/model.json'),pixels=fs.readFileSync('experiments/digits/test.bin');
const images=Array.from({length:2000},(_,i)=>pixels.subarray(i*64,i*64+64));
const refImages=[new Uint8Array(64),new Uint8Array(64).fill(63),...images.slice(0,11)];
let baseline;
for(const aligned of [false,true])for(const fused of [false,true]){
  const plan=N.classifier({aligned,fused});
  if(aligned)assert.equal(plan.source,file(fused?'classify':'classify-split').replaceAll('\r',''));
  const q=N.classify(g,plan,model,images,{capture:23});
  const label='digits_'+(aligned?'full':'masked')+(fused?'_fused':'_split');
  const raw=q.raw.filter((v,i)=>i%12!==11);
  if(baseline)equal(raw,baseline,label);
  else baseline=raw;
  checkProfile(q);report(plan,q,label,'2000x64x24x10');
  assert.equal(q.record.packs,750);
  if(aligned&&fused){
    assert(q.stats.cycles<31000);
    assert.equal(q.stats.reads,8159);assert.equal(q.stats.writes,6000);
    const correct=q.list.filter((v,i)=>v.prediction===Math.floor(i/200)).length;
    assert.equal(correct,1984);assert.equal(q.list.length,2000);
    assert(q.record.length===q.stats.cycles);
  }
  if(aligned&&!fused){
    assert.equal(q.stats.reads,20159);assert.equal(q.stats.writes,18000);
    assert(q.record.lost>0);
  }
  replay.add(plan.kernel,[],q.input,131072,q.raw,q.stats,D.counters(g),q.record);
  if(!aligned){
    const t=N.classify(g,plan,model,refImages);
    assert.equal(t.list[0].prediction,10);
    assert.equal(t.list[0].stamp,0);
    checkProfile(t);
  }else{
    assert.throws(()=>N.classify(g,plan,model,refImages));
  }
}
// A malformed pixel must trap on the device even when the host packer
// is bypassed. A zero model exercises lowest-class tie breaking.
{
  const plan=N.classifier({aligned:true});
  const zeros={...model,weights:model.weights.map(()=>0),bias:model.bias.map(()=>0)};
  const r=N.classify(g,plan,zeros,refImages.slice(0,8));
  assert.equal(r.list[0].prediction,10);
  assert.equal(r.list[1].prediction,0);
  const bad=r.input.slice();bad[512+15]|=0x80000000;
  assert.throws(()=>Z.run(g,plan.kernel,{capture:0},bad,131072,96),e=>e.stats?.fault===7);
}
// Check buffer relocation, a shared queue, warm program reuse, update
// without a second allocation, and out-of-order use of freed bindings.
{
  const ctx=C.attach(chip());
  const prefix=ctx.alloc(127);
  const p=N.mlp({inputs:19,outputs:7,samples:13,hidden:11,type:'bf16'});
  const a=L.data(p,14),b=L.data(p,291),b0=N.bind(ctx,p,a),b1=N.bind(ctx,p,b);
  const expected=v=>R.mlp(p,v).y;
  b0.enqueue({capture:16});b1.enqueue({capture:16});assert.throws(()=>b1.free());
  const batch=ctx.wait();assert.equal(batch.length,2);
  assert(!batch[0].cached&&batch[1].cached);assert.equal(batch[1].load,0);
  equal(new Uint32Array(b0.read().buffer),expected(a),'queue A');
  equal(new Uint32Array(b1.read().buffer),expected(b),'queue B');
  b1.update(a);const q=b1.run({capture:16});assert(q.cached);
  equal(new Uint32Array(q.values.buffer),expected(a),'updated');
  b0.free();b1.free();assert.throws(()=>b0.read());
  const f=B.vector({op:'axpy',n:179,alpha:1.3}),v=L.data(f),r=B.bind(ctx,f,v);
  equal(new Uint32Array(r.run().values.buffer),R.vector(f,v),'relocated vector');
  r.free();ctx.free(prefix);assert.equal(ctx.bytes,0);
}
for(const bad of [{n:0},{k:3.5},{type:'fp64'},{algorithm:'tuned'},{activation:'bogus'},{m:4096,n:4096},
  {type:'i8',alpha:1.5},{type:'fp16',alpha:Infinity},{waves:5},{k:300,algorithm:'resident'}])
  assert.throws(()=>B.gemm({m:31,n:13,k:45,...bad}),RangeError);
assert.throws(()=>B.vector({n:20480,op:'axpy',alpha:Infinity}));
assert.throws(()=>B.vector({n:65536,op:'scal'}));
assert.throws(()=>B.vector({op:'unknown',n:128}));
assert.throws(()=>N.mlp({samples:4,inputs:1,outputs:65,hidden:64}));
assert.throws(()=>N.mlp({samples:4,inputs:65,outputs:1,hidden:64,type:'fp16'}));
assert.throws(()=>N.mlp({samples:4,inputs:1,outputs:1,hidden:1,shift:31}));
assert.throws(()=>B.gemm({m:1,n:1,k:1,type:'i8'}).pack({a:[-129],b:[1]}));
assert.throws(()=>B.gemm({m:2,n:2,k:2}).pack({a:[1],b:[]}));
let seed=6814;
const rng=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>9)%n;
for(let i=0;i<(stress?96:9);i++){
  const t=['i8','fp16','bf16'][i%3],int=t==='i8';
  const opts={m:1+rng(29),n:1+rng(27),k:1+rng(162),type:t,transposeA:!!rng(2),transposeB:!!rng(2),
    batch:1+rng(3),waves:1+rng(4),sharedB:!!rng(2),bias:!!rng(2),activation:rng(2)?'relu':'none',
    fused:!!rng(2),algorithm:rng(3)?'auto':'stream',alpha:int?rng(5)-2:(rng(113)-57)/32,
    beta:int?rng(3)-1:(rng(17)-9)/8};
  const plan=B.gemm(opts),data=L.data(plan,seed);
  run(plan,data);
}
if(stress){
  for(const type of ['i8','fp16','bf16']){
    // A full 128^3 product with asymmetric signatures detects errors in
    // the tuned kernel's address relocation, including the second panel.
    const plan=B.gemm({m:128,n:128,k:128,type});
    const a=Array.from({length:16384},(_,i)=>((i*17+(i>>7)*11)%31)-15);
    const b=Array.from({length:16384},(_,i)=>((i*37+(i>>7)*23)%41)-20);
    const ctx=C.attach(chip()),pad=ctx.alloc(65),job=B.bind(ctx,plan,{a,b});
    const q=job.run({capture:16});
    const p=P.analyze(plan.kernel,q.stats,q.record.profile);
    assert.equal(p.cycles,q.stats.cycles);
    for(let i=0;i<128;i++)for(let j=0;j<128;j++){
      let v=0;
      for(let t=0;t<128;t++)v+=a[128*i+t]*b[128*t+j];
      assert.equal(q.values[128*i+j],v);
    }
    compared+=16384;
    job.free();ctx.free(pad);
    assert(q.stats.cycles<(type==='i8'?8900:133000));
  }
}
console.log('PASS library words',compared,'intermediate bytes',features,'profiles',profiles,'full-run clocks',ticks);
replay.save();
const csv=table.join('\n')+'\n';
fs.writeFileSync('generated/libraries.csv',csv);
if(write)fs.writeFileSync('reports/libraries.csv',csv);
else assert.equal(fs.readFileSync('reports/libraries.csv','utf8').replaceAll('\r',''),csv);
console.log(csv.trim());
