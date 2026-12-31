// Exercise the bounded multi-producer FIFO, placement, back pressure,
// validated receipts, device retries and counter wrap within one boot.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {create,stress,write,report,OS}=require('./os81-fixture.cjs');
const Relay=require('../site/relay.js');
const text=name=>fs.readFileSync('site/'+name,'utf8');
const source=text('relay.fox4'),kernel=text('pulse.fox3');
const rt=create(),full=stress||write;
const rows=['cores,placement,width,rounds,quantum,seed,retry,bfx2_words,execution,total,commands,peak,gpu,npu,dma,both,triple,ipi,interrupts,restores,median_queue,max_queue'];
function run(cores,width,placement='auto',rounds=5,quantum=512,retry=false,seed=81){
  const r=Relay.run(rt,{source,kernel,seed,cores,width,rounds,quantum,retry,placement});
  const {trace:t,clocks,commands,peak}=r,c=t.counts;
  assert.equal(commands.length,3*cores*rounds+Number(retry));
  assert.equal(commands.filter(x=>x.failed).length,Number(retry));
  assert.equal(peak<=width,true);
  const waits=commands.map(x=>x.dispatch-x.posted).sort((a,b)=>a-b);
  const sum=(a,k)=>a.reduce((s,v)=>s+v[k],0);
  rows.push([cores,r.placement,width,rounds,quantum,seed,+retry,r.words,clocks.execution,clocks.total,
    commands.length,peak,c.gpu,c.npu,c.dma,c.both,c.dmaBoth,sum(t.rows,'ipi'),
    sum(r.stats.rows,'interrupts'),sum(t.rows,'restored'),waits[waits.length>>1],waits.at(-1)].join(','));
  return r;
}
const f=run(4,3);
assert.equal(f.peak,3);
assert(f.trace.counts.dmaBoth);
assert.equal(f.commands.length,60);
if(full){
  for(const placement of ['shared','split','grouped'])for(const width of [1,2,3]){
    const r=width===3&&placement==='split'?f:run(4,width,placement);
    assert.equal(r.peak,width);
    assert.equal(r.words,f.words);
    if(width===1||placement==='shared')assert(r.clocks.total>f.clocks.total);
  }
  for(const n of [1,2,3,4])run(n,3,'auto',5,512,true);
  for(const quantum of [64,128,256,1024,2048,4096,8192])run(4,3,'split',5,quantum,false,80);
  run(4,3,'split',16,64,true,0xffffffff);
  run(4,2,'shared',6,128,true,576);
  run(4,1,'grouped',3,256,true,22);
  report('queues',rows);
}else run(2,2,'auto',1,256,true);
console.log('PASS Relay',rows.length-1,'runs, three receipt queues, issue limits, wrap, duplicate rejection and retry');

// One dedicated server and all other fifteen task slots concurrently
// submit copies to the same pipe. Force scheduling at a tiny quantum,
// then verify every copied word and FIFO sequence after repeated wraps.
const copy=`
use os; use threads; use queues;
void main() {
    u32 owner=thread_id()*4+os_id();
    if (!os_id()) if (!os_spawn(1) || !os_spawn(2) || !os_spawn(3)) trap();
    if (!owner) {
        rq_serve(4096,15,3);
        shared_set(0,os_sequence(2));
        return;
    }
    for(u32 i=0;i<4;i++) {
        u32 src=8192+owner*128;
        u32 dst=16384+owner*128;
        if (!rq_prepare(4096,2,src,dst)) trap();
        if (rq_prepare(4096,2,src,dst)) trap();
        if (!i) os_yield();
        u32 ticket=rq_post(4096,2,128,owner*4+i);
        if (rq_wait(4096,ticket)) trap();
        shared_set(1024+owner*16+i*4,ticket);
    }
    rq_done(4096);
    if (rq_prepare(4096,2,0,128)) trap();
}`;
const input=new Uint32Array(18432/4);
for(let i=2048;i<2560;i++)input[i]=Math.imul(i,0xbbc5c33d);
const expected=Array.from({length:60},(_,j)=>4*j+3);
for(const quantum of full?[64,129,256,1024,8192]:[1024]){
  const {raw:a}=rt.application({source:copy,cores:4,quantum,input,readback:[0,input.length]});
  assert.equal(a[0],60);
  assert.deepEqual([...a.slice(260,320)].sort((a,b)=>a-b),expected);
  assert.deepEqual(a.slice(4096+32,4096+512),input.slice(2048+32,2048+512));
  for(let j=260;j<320;j+=4)for(let i=1;i<4;i++)assert(a[j+i]>a[j+i-1]);
}
const fail=body=>assert.throws(()=>rt.application({source:'use os; use threads; use queues; void main(){'+body+'}',
  cores:1,limit:9000,input}),/team 1 \/ fault/);
for(const op of ['rq_post(4096,0,0,0);','rq_wait(4096,1);','rq_ready(4096,4);',
  'rq_prepare(4,2,0,0);','rq_prepare(262144,0,0,0);','rq_prepare(4096,3,0,0);',
  'rq_prepare(4096,0,0,0);rq_done(4096);','rq_done(4096);rq_done(4096);','rq_serve(4096,16,3);',
  'rq_serve(4096,1,4);'])fail(op);
assert.throws(()=>OS.compile('use os; use queues; use queues; void main(){}'));
for(const o of [{cores:3,placement:'split'},{rounds:0},{rounds:17},{width:4},{placement:'free'}])
  assert.throws(()=>Relay.run(rt,{source,kernel,...o}));
console.log('PASS 15 simultaneous DMA clients, 60 FIFO tickets per run, invalid pages, tickets and retirement');
