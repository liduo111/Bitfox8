// Scheduler and ABI validation. In addition to user-visible results, check
// every restored register and EPC against an independent writeback observer.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const OS=require('../site/foxos.js'),Trace=require('../site/foxos-trace.js');
const d=require('../site/q8-host.js').attach(fs.readFileSync('generated/os81.wasm'));
const source=fs.readFileSync('site/switch.fox4','utf8');
const long=process.argv.includes('--stress'),write=process.argv.includes('--write');
let restores=0,spawned=0;
function run(src,cores=4,quantum=2048,optimize=true){
  const program=OS.compile(src,{quantum,optimize}),trace=Trace.attach(program,cores);
  const again=OS.isa.unpack(OS.isa.pack(program));
  assert.deepEqual(OS.isa.assemble(OS.isa.listing(again)).words,program.words);
  d.reset();d.load(again);d.upload(0,new Uint32Array(256).fill(0xaaaaaaaa));
  const stats=d.run(cores,{limit:500000,sample:trace.sample});
  const t=trace.finish(stats);
  assert(!t.cut);
  for(const h of t.rows){restores+=h.restored;spawned+=h.fresh}
  return {...t,stats,words:d.read(0,256).words};
}
function fold(i){
  let k=0x1200+i;
  const ring=Uint32Array.from({length:8},(_,i)=>k+i*17);
  for(let j=0;j<96+(i%4)*31;j++){
    k=(((k<<7)^(k>>>3))+ring[j%8])>>>0;
    ring[j%8]=Math.imul(k,73)+j;
  }
  return k;
}
const csv=['cores,quantum,clocks,task_cycles,kernel_cycles,sleep_cycles,timer_irqs,ipi_irqs,restores'];
for(const cores of [1,2,3,4])for(const quantum of [64,128,256,512,1024,2048,4096,8192]){
  if(!long&&cores!==4&&quantum!==1024)continue;
  const {words,rows,stats}=run(source,cores,quantum);
  const sum=k=>rows.reduce((s,v)=>s+v[k],0);
  for(let i=0;i<cores*4;i++){
    const [value,begin,end,tag]=words.slice(i*4,i*4+4);
    assert.equal(value,fold(i));assert(end>begin);assert.equal(tag,0x81000000+i);
    if(i%4===2)assert(end-begin>=1500);
  }
  assert.equal(sum('fresh'),3*cores);assert.equal(sum('ipi'),cores);
  if(quantum<1024)assert(sum('timers')>cores);
  csv.push([cores,quantum,stats.clocks,...['work','kernel','sleep','timers','ipi','restored'].map(sum)].join(','));
}
const path='reports/os81-slices.csv';
if(write){assert(long);fs.writeFileSync(path,csv.join('\n')+'\n')}
const data=fs.readFileSync(path,'utf8').trim().split(/\r?\n/);
for(const row of csv)assert(data.includes(row),row);
if(long)assert.deepEqual(csv,data);
console.log('PASS FoxOS time slices, '+(csv.length-1)+' runs, '+spawned+' spawns, '+restores+' audited returns');
const program=body=>'use os; use threads; void main(){'+body+'}';
// Race-free events, wait-any with residual bits, rejected calls, deadline
// expiry while no task can run, voluntary and timed wakeups.
const events=program(`
    u32 at=thread_id()*32;
    if (os_spawn(0) || os_spawn(4) || os_spawn(0xffffffff)) trap();
    if (!os_post(1,768) || os_post(1,2) || os_post(16,256) || os_post(0,256)) trap();
    if (os_wait(256,0)!=256 || os_wait(768,999)!=512) trap();
    if (os_wait(1,0x80000000) || os_wait(0,0)) trap();
    u32 t=cycles();
    if (os_wait(768,3000)) trap();
    if (cycles()-t<3000) trap();
    os_sleep(10);
    os_sleep(0);
    if (!os_post(1,1024)) trap();
    shared_set(at,os_wait(1024,0));
`);
for(const optimize of [true,false]){
  const a=run(events,4,128,optimize);
  for(let i=0;i<4;i++){
    assert.equal(a.words[8*i],1024);assert.equal(a.rows[i].timers,2);assert(a.rows[i].sleep>2000);
  }
}
// Occupied slots reject duplicate spawns. A terminated slot can be
// restarted with a fresh register image and no residual notifications.
const reuse=program(`
    u32 h=thread_id()*16;
    if (os_id()){
        u32 v=os_wait(256,80000);
        if(v!=256 || os_wait(512,80))trap();
        atomic_add(h,1);
        if(!os_post(1,1024))trap();
    }else{
        shared_set(h,0);
        for(u32 k=0;k<6;k++){
            if (!os_spawn(3)||os_spawn(3)) trap();
            if (!os_post(8,256)||os_wait(1024,80000)!=1024)trap();
            os_yield();
        }
    }
`);
const restarted=run(reuse,4,1024);
for(let i=0;i<4;i++)assert.equal(restarted.words[4*i],6);
assert(restarted.rows.every(r=>r.fresh===6));
console.log('PASS early and timed events, sleeping all harts, 24 slot restarts, optimized and plain ABI');
// The secondary task cannot corrupt the resident vector state.
const bad=OS.compile(program('if(os_id())seed_acc(0,77); else os_spawn(1);'));
d.reset();d.load(bad);assert.equal(d.run(1,{allowError:true,limit:3000}).fault,7);
for(const text of ['barrier();','wait_signal();','parallel for(u32 i=0;i<2;i++)os_sleep(i);',
    'os_load(13);','os_store(4096,0);','os_duration(3);','os_spawn();',
    'u32 x[390]; shared_set(0,x[os_id()]);'])assert.throws(()=>OS.compile(program(text)),undefined,text);
for(const src of ['void main(){}','use os; use os; void main(){}','use os; u32 v=4; void main(){}',
  'use os; u32 v[2049]; void main(){}',
  'use os; void f(){f();} void main(){f();}'])assert.throws(()=>OS.compile(src),undefined,src);
for(const q of [0,1,63,524288,NaN,1.5])assert.throws(()=>OS.compile(source,{quantum:q}));
console.log('PASS reserved resources, stack and global bounds, SIMD ownership and syscall rejection');
