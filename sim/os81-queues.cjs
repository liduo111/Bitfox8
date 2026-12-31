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

// Concurrent ownership of three slots per sender. Submit G7, then N75,
// then DMA, and wait for the copy first. One NPU job deliberately times
// out. Retry it before collecting the original GPU ticket. A coalesced
// IPI must not lose another receipt in the same mailbox.
const fanout=`
use os; use threads; use queues;
const u32 Q=4096;
void main(){
    u32 h=thread_id();
    if (!h && !os_id()) {
        rt_gpu_program(1024,shared_get(0),4,100000);
        rt_npu_open(0,0,100000);
        rt_weights(8192,0,0,16);
        if (!os_spawn(1)) trap();
        rq_serve(Q,thread_count(),KEY);
        rt_release();
        shared_set(16,os_sequence(0));
        shared_set(20,os_sequence(1));
        shared_set(24,os_sequence(2));
        return;
    }
    if (!rq_prepare(Q,0,65536,131072+h*12288)) trap();
    u32 g=rq_post(Q,0,12288,512+h*16);
    if (!rq_prepare(Q,1,16384,81920+h*12288)) trap();
    u32 n=rq_post(Q,1,(256<<16)|192,h?100000:1);
    if (!rq_prepare(Q,2,16384+h*128,180224+h*20480)) trap();
    u32 d=rq_post(Q,2,20480,h+1);
    if (rq_prepare(Q,0,0,0) || rq_prepare(Q,1,0,0) || rq_prepare(Q,2,0,0)) trap();
    if (rq_wait(Q,d)) trap();
    u32 failure=rq_wait(Q,n);
    if (!h) {
        if (failure!=8 || !rq_prepare(Q,1,16384,81920)) trap();
        u32 more=rq_post(Q,1,(256<<16)|192,100000);
        if (more<=n || rq_wait(Q,more)) trap();
    } else if (failure) trap();
    if (rq_wait(Q,g)) trap();
    shared_set(64+16*h,g);
    shared_set(68+16*h,n);
    shared_set(72+16*h,d);
    shared_set(76+16*h,failure);
    rq_done(Q);
}`;
for(const [cores,keys,quantum] of full?[[1,1,64],[4,1,243],[3,2,2048],[4,3,512],[4,3,8192]]:[[4,3,512]]){
  const {input,a,w,filter}=Relay.prepare(kernel,{seed:keys+quantum});
  const {raw}=rt.application({source:fanout,input,cores,keys,quantum,readback:[0,2048]});
  assert.deepEqual([...raw.slice(4,7)],[cores,cores+1,cores]);
  assert.equal(raw[1888],cores);
  for(let dev=0;dev<3;dev++){
    const seen=new Set();
    for(let h=0;h<cores;h++){
      const ticket=raw[16+h*4+dev];
      assert.equal(ticket&3,dev+1);
      assert((ticket>>>2)<cores+(dev===1));
      seen.add(ticket);
    }
    assert.equal(seen.size,cores);
  }
  const expected=new Int32Array(3072);
  for(let i=0;i<192;i++)for(let j=0;j<16;j++)for(let k=0;k<256;k++)
    expected[i*16+j]+=a[i*256+k]*w[j*256+k];
  for(let h=0;h<cores;h++){
    assert.equal(raw[19+h*4],h===0?8:0);
    assert.equal(raw[128+h*4],12288);
    const out=(addr,n)=>rt.bus.read(addr,n).words;
    assert.deepEqual(out(81920+h*12288,3072),new Uint32Array(expected.buffer));
    assert.deepEqual(out(131072+h*12288,3072),Uint32Array.from(filter,v=>Math.min(127,Math.max(0,(v+64)>>7))));
    assert.deepEqual(out(180224+h*20480,5120),input.slice(4096+h*32,9216+h*32));
  }
}
console.log('PASS three outstanding tickets per client, reverse joins, NPU retry and independent output buffers');
