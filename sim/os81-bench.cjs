// The same linked image, trained weights, public inputs, port schedule
// and publication protocol for all schedulers, including the two CPU
// controls. Motion timings cover every active hart through retirement.
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {create,stress,write,report,Runtime,Motion:M,OS}=require('./os81-fixture.cjs');
const Pulse=require('../site/pulse.js');
const rt=create(),full=stress||write;
const program=rt.compile('motion',2048);
const compiled=OS.isa.pack(program);
assert.deepEqual(OS.isa.assemble(OS.isa.listing(OS.isa.unpack(compiled))).words,program.words);
const columns=['case','mode','scene','seed','count','physical','cores','waves','batch','port','resident','snapshot',
  'bfx2_words','load','upload','overlap','launch','execution','drain','read','total','first_timestamp','last_timestamp',
  'jobs0','jobs1','jobs2','jobs3','cpu_dots','gpu_mac','npu_issue','gpu_busy','npu_busy','both','both_mac',
  'cpu_gpu_npu_mac','six_mac','four_user_retire_both_busy','dma','wait_rows','posts','gpu_jobs','npu_jobs',
  'task_cycles','kernel_cycles','wfi_cycles','useful_mac','issued_mac','joint'];
const rows=[columns.join(',')],baselines=new Map();
function measure(label,options){
  const scene=options.scene||'street',seed=M.testSeed;
  const a=rt.motion({seed,scene,...options,record:false,guard:false});
  const {trace:{counts:c,rows:h},clocks:t}=a;
  const key=[scene,a.count].join('/');
  if(!baselines.has(key))baselines.set(key,a.scores);
  Runtime.match(a.scores,baselines.get(key),'schedule invariance');
  assert.equal(a.words,program.words.length);
  assert(a.verified);
  const sum=k=>h.reduce((s,r)=>s+r[k],0);
  const r=[label,a.mode,scene,seed,a.count,a.physical,a.cores,a.waves,a.batch,a.port,+a.resident,+a.snapshot,
    a.words,t.load,t.upload,t.overlap,t.launch,t.execution,t.drain,t.read,t.total,Math.min(...a.times),Math.max(...a.times),
    ...a.jobs,c.cpuDots,c.gpuMAC,c.npuIssue,c.gpu,c.npu,c.both,c.dualMAC,c.tripleMAC,c.sixMAC,c.allUserRetire,
    c.dma,c.waitRows,c.posts,a.state[6],a.state[7],sum('work'),sum('kernel'),sum('sleep'),
    a.usefulMAC,a.issuedMAC,a.accuracy.joint];
  assert.equal(r.length,columns.length);
  rows.push(r.join(','));
  console.log(label,a.mode,a.cores+'P',a.count,t.execution,t.total);
}
if(!full){
  for(const mode of ['stream','serial','pipeline','cpu'])measure('quick',{mode,count:13});
  console.log('PASS common Motion image, 13 clips and one padded wave');
  process.exit(0);
}
for(const mode of ['stream','serial','pipeline','cpu']){
  for(const cores of mode==='cpu'||mode==='stream'?[1,2,3,4]:[4])measure('common',{mode,cores});
}
for(const port of ['line','tile','dual']){
  measure('transfer',{port});measure('transfer',{port,resident:true});
}
measure('copy',{snapshot:true});
for(const count of [1,4,8,9,16,17,24,32,48,64,80,96,112,128,136,143]){
  measure('size',{count});
  if(count<=16)measure('size',{mode:'cpu',count});
}
for(const scene of ['clear','rain','shade'])measure('render',{scene});
const sweep=fs.readFileSync('reports/os81-search.csv','utf8').trim().split('\n').slice(1).map(s=>s.split(','));
for(const mode of ['stream','serial','pipeline']){
  const candidates=sweep.filter(x=>x[0]===mode);
  assert.equal(candidates.length,72);
  assert(candidates.every(x=>+x[1]===M.devSeed&&x[2]==='street'&&+x[3]===4&&+x[4]===144));
  const best=candidates.sort((a,b)=>+a[7]-b[7])[0];
  measure('dev-pick',{mode,batch:+best[5],waves:+best[6]});
}
report('bench',rows);
const pulse=['cores,seed,cpu_words,gpu_words,execution,total,gpu,npu,dma,both,dma_both,dma_both_user_retire,wait_rows,posts,sum'];
for(const cores of [1,2,3,4]){
  const text=s=>fs.readFileSync('site/pulse.'+s,'utf8');
  const a=Pulse.run(rt,{source:text('fox4'),kernel:text('fox3'),cores});
  const c=a.trace.counts;
  pulse.push([cores,a.seed,a.words,a.deviceWords,a.clocks.execution,a.clocks.total,c.gpu,c.npu,c.dma,c.both,
    c.dmaBoth,c.dmaUser,c.waitRows,c.posts,a.sum].join(','));
}
report('pulse',pulse);
console.log('PASS',rows.length-1,'compared schedules and transfers, four sensor reductions');
