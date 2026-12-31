// FoxOS application tests. Every invocation clocks bf_q8_soc from reset
// or a real relaunch. Only the public device ports supply observations.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {create,model,Net:N,OS,Motion:M,resources,stress,Runtime}=require('./os81-fixture.cjs');
const Pins=require('../site/m76-pins.js'),Pulse=require('../site/pulse.js');
const m=Pins.open(resources.circuit);
let elapsed=0;
const rt=create({circuit:{...m,step(){elapsed++;m.step()}}});
const {motion,application,bus,device:d}=rt;
const eq=Runtime.match;
const text=p=>fs.readFileSync('site/'+p,'utf8');
const wrap=s=>'use os; use threads; use hetero; void main(){'+s+'}';
const bad=(s,pattern)=>assert.throws(()=>application({cores:1,source:wrap(s),limit:5000}),pattern,s);
const runBad=/team 1 \/ fault/;
for(const badArgs of ['0,1,1,8','0,0,0,8','0,60,2,8','0,0,17,9','0,0,1,6','0,0,1,10'])
  assert.throws(()=>OS.compile(wrap('pack_local('+badArgs+');')));
for(const s of [
  'pack_local(8180,0,4,8);','pack_local(1,0,1,8);','pack_local(0xfffffffc,0,1,8);',
  'rt_connect(3);','rt_connect(0);','rt_connect(64);rt_connect(64);','rt_disconnect();',
  'rt_copy(0,128,256,1);','rt_copy(128,262016,129,1);','rt_copy(0,17,1,0);',
  'rt_gpu_program(4096,257,1,100);','rt_gpu_program(0,10,0,10);','rt_npu_open(31,0,100);',
  'rt_npu_open(8,1,100);','rt_weights(64,128,64,65);','rt_npu_open(0,0,1000);rt_npu_start(0,256,65540,1);',
  'rt_join(3,1);','rt_gpu_start();','rt_release();'
])bad(s,runBad);
const packed=application({source:'use os; use threads; u32 bank[2048] @ 0; void main(){'+
  'static for(u32 i=0;i<64;i++) seed_acc(i,(64+i)*128);'+
  'pack_local(8128,0,16,7);pack_local(0,60,1,9);pack_local(4,60,1,8);'+
  'shared_set(0,bank[2047]);shared_set(4,bank[0]);shared_set(8,bank[1]);}',cores:1});
eq(packed.raw.slice(0,3),[0x7f7e7d7c,0x20201f1f,0x403f3f3e],'pack bounds');
console.log('PASS bounded local packing, ownership, resource limits and invalid submissions');

d.reset();
// Vary both ends of partial stripe masks, including the final XRAM line.
for(const start of [0,16,48,96,112,256,262016,262128]){
  for(const count of [4,8,12,28,32,36,60,84]){
    if(start+4*count>262144)continue;
    const image=Uint32Array.from({length:count},(_,i)=>Math.imul(i+start,123457)^count);
    bus.upload(start,image);eq(d.read(start,count).words,image,'tile to line');
    d.upload(start,image.reverse());eq(bus.read(start,count).words,image,'line to tile');
  }
}
for(const start of [-16,1,15,262144])assert.throws(()=>bus.read(start,4));
assert.throws(()=>bus.upload(0,new Uint32Array(3)));
assert.throws(()=>motion({resident:true}),/resident/);
const reads=[];
for(const port of ['dual','tile','line']){
  elapsed=0;
  const a=motion({port,guard:false,capture:false,verify:false,count:35});
  assert.equal(a.clocks.total,elapsed);
  assert.equal(a.verified,false);
  if(reads.length)eq(a.raw,reads[0].raw,'transport invariant');
  reads.push(a);
}
assert(reads[0].clocks.total<reads[1].clocks.total&&reads[1].clocks.total<reads[2].clocks.total);
assert.equal(reads[0].clocks.overlap,reads[0].clocks.upload);
const warm=motion({resident:true,count:35});
// Relaunch retains M76 cache and arbitration state. Both owner ID and
// the completion cycle may change. Compare every data word and clip ID.
function sameData(a,b,label){
  eq(a.scores,b.scores,label);
  eq(a.predictions,b.predictions,label);
  for(let i=0;i<a.count;i++)assert.equal(a.raw[20*i+18],b.raw[20*i+18]);
}
sameData(warm,reads[0],'same resident result');
assert.equal(warm.clocks.load,0);assert.equal(warm.clocks.cold,null);
assert(warm.clocks.warm<reads[0].clocks.total);
assert.throws(()=>motion({resident:true,quantum:1024}),/resident/);
const changed=motion({resident:true,count:35,scene:'rain',first:13});
const cold=motion({scene:'rain',first:13,count:35});
sameData(changed,cold,'changed pixels');
const wrongLabels=motion({pixels:cold.pixels,labels:new Uint8Array(140).fill(255)});
eq(wrongLabels.raw,cold.raw,'host labels are never visible');
assert.equal(wrongLabels.accuracy.joint,0);
rt.tasks();
assert.throws(()=>motion({resident:true}),/resident/);
console.log('PASS partial stripes, simultaneous upload, cold and resident clock accounting, hidden labels');
for(const o of [{count:0},{count:145},{batch:7},{waves:0},{waves:5},{mode:'cpu',snapshot:true},
  {cores:5},{mode:'foo'},{port:'foo'},{pixels:new Uint8Array(3)},{pixels:new Uint8Array(1024).fill(128)},
  {gpuBudget:0},{npuBudget:16777216}])assert.throws(()=>motion(o));
const all=motion();
assert(all.trace.counts.tripleMAC>0&&all.trace.counts.sixMAC>0&&all.trace.counts.allUserRetire>0);
assert(all.jobs.every(n=>n>0));
assert.equal(all.usefulMAC,144*76288);
assert.equal(all.issuedMAC,all.usefulMAC);
assert.equal(all.trace.counts.dma,0);
for(const [mode,cores] of [['stream',1],['serial',2],['pipeline',3],['cpu',4]]){
  const count=9,params={mode,count,cores,batch:8,scene:'shade',first:21};
  const a=motion(params);
  const b=motion({...params,mode:'stream',cores:4,resident:true,snapshot:true});
  eq(a.predictions,b.predictions,'class');eq(a.scores,b.scores,'scores');
  assert.equal(a.physical,16);
  assert.equal(b.trace.counts.dma,b.state[12]);assert(b.state[12]>0);
  assert.equal(a.trace.counts.cpuDots*(16)+a.trace.counts.gpuMAC*256+
    a.trace.counts.npuIssue*1024,a.issuedMAC);
}
console.log('PASS identical CPU, serialized, software pipelined and streamed scores, DMA and simultaneous issue');

let failures=0;
for(const mode of ['stream','pipeline','serial']){
  for(const npu of [false,true]){
    const opt={count:64,mode,[npu?'npuBudget':'gpuBudget']:1,expectFailure:npu?0x208:0x108};
    const a=motion(opt);
    assert.equal(a.state[0],0xffffffff);assert.equal(a.state[4],0);
    assert.equal(a.raw.length,0);assert.equal(a.trace.counts.dma,0);
    assert.throws(()=>motion({resident:true}),/resident/);
    const b=motion({mode,reset:false,count:19,guard:false});
    assert(b.verified);failures++;
  }
}
for(const npu of [false,true]){
  const f=motion({count:144,mode:'stream',snapshot:true,
    [npu?'npuBudget':'gpuBudget']:6033,expectFailure:npu?0x208:0x108});
  assert(f.state[2]>0&&f.state[2]<144);assert.equal(f.state[4],0);
  assert.equal(f.raw.length,0);assert.equal(f.trace.counts.dma,0);
  assert(motion({reset:false,count:81,guard:false}).verified);
  failures++;
}
console.log('PASS',failures,'early and late device failures, unpublished outputs, retries without reset');
const cfg={source:text('pulse.fox4'),kernel:text('pulse.fox3')};
for(const cores of stress?[1,2,3,4]:[4]){
  const a=Pulse.run(rt,{...cfg,cores});
  assert.equal(a.sum,293779);
  assert(a.trace.counts.dmaUser>0);
}
console.log('PASS independent Fox 3 + 4.1 sensor job, 12288 projections and activations, 48 KiB snapshot');
if(stress){
  let total=0;
  for(const mode of ['serial','pipeline','stream']){
    for(let i=0;i<16;i++){
      const count=[1,2,3,4,5,6,7,8,9,15,16,17,49,95,137,143][i];
      const x=motion({count,mode,cores:i%4+1,waves:(i*3+2)%4+1,batch:[8,16,24,32,48,64,96,144][i%8],
        seed:1402+i,scene:M.scenes[(i>>1)%4],snapshot:!!(i&2),reuse:!(i&4),
        quantum:[128,512,1024,8192][(i>>2)%4]});
      assert.equal(x.verified,true);total++;
    }
  }
  for(const count of [1,3,9,33]){
    const a=motion({mode:'cpu',count,cores:count===33?1:4});
    eq(a.scores,motion({resident:true,count}).scores,'CPU tail');
  }
  console.log('PASS',total,'accelerator tail cases and four CPU partitions including empty ranks');
}
