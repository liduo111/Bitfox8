// Compare results, clocks and transfer boundaries on one RTL image.
// --stress replays the long B32 jobs and sweeps all four G7 wave counts.
const fs=require('node:fs'),assert=require('node:assert/strict');
const H=require('../site/n75-host.js'),G=require('../site/g7-host.js'),D=require('../site/n75.js');
const R=require('../site/n75-runs.js'),V=require('./n75-vectors.cjs');
const ref=require('../generated/g7.json'),model=require('../experiments/digits/model.json');
const test=fs.readFileSync('experiments/digits/test.bin'),source=n=>fs.readFileSync('site/'+n,'utf8');
const w=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports;
const a=H.attach(w),g=G.attach(w);
const write=process.argv.includes('--write'),stress=write||process.argv.includes('--stress');
const path='generated/n75.json',previous=write?null:JSON.parse(fs.readFileSync(path));
const report={version:'7.5.0',...a.power(),jobs:{}};
const fields='cycles boot input run output total cold reads writes'.split(' ');
const table=['task,engine,waves,macs,'+fields.join(',')+',useful_mac_per_cycle,mac_peak_fraction'];
const packets=[];
const words=v=>Buffer.from(Uint32Array.from(v).buffer);
const binary=v=>Buffer.from(v.buffer,v.byteOffset,v.byteLength);
function packet(d,input,q,ticket=false,stream=false){
  const s=q.stats;
  const header=[...d.regs,input.length,d.words,q.hidden.length,+ticket+2*stream,...D.fields.map(k=>s[k]),
                s.boot,s.input,s.run,s.output];
  const padded=new Uint8Array((q.hidden.length+3)&~3);
  padded.set(q.hidden);
  packets.push(Buffer.concat([words(header),binary(input),binary(q.raw),binary(padded)]));
}
function row(task,engine,macs,s,peak){
  const rate=macs/s.cycles;
  table.push([task,engine,s.waves||'',macs,...fields.map(k=>s[k]??''),rate.toFixed(4),
              peak?(rate/peak).toFixed(6):''].join(','));
  assert.equal(s.input+s.output+s.run,s.total);
  assert.equal(s.boot+s.total,s.cold);
}
for(const name of ['matrix','1','10','2000']){
  const f=R.fixture(name,model,test),d=f.d;
  const base=(d.digit?ref.digits.find(j=>j.n===d.m):ref.matrix).cpu;
  const cpu=stress||(d.digit&&d.m<=10)?R.cpu(a.x,f,source).stats:base;
  assert.deepEqual(cpu,base);
  const sweep=stress?[1,2,3,4].map(waves=>R.gpu(g,f,source,waves).stats):[R.gpu(g,f,source).stats];
  const gpu=sweep.reduce((a,b)=>a.cycles<=b.cycles?a:b);
  assert.equal(gpu.waves,f.waves,'update tuned G7 selection');
  const q=R.npu(a,f),npu=q.stats,warm=R.npu(a,f,{reuse:true}).stats;
  packet(d,f.input,q,!d.digit);
  assert.equal(npu.input,cpu.input);assert.equal(npu.output,cpu.output);
  assert.equal(gpu.input,cpu.input);assert.equal(gpu.output,cpu.output);
  assert(npu.cycles<gpu.cycles&&gpu.cycles<cpu.cycles&&warm.cycles<npu.cycles);
  assert(npu.issues===warm.issues&&npu.reads>warm.reads&&npu.writes===warm.writes);
  const task=d.digit?'digits-'+name:'gemm-128';
  const entry={macs:d.macs,cpu,gpu,npu,warm};
  if(name==='matrix'||name==='2000'){
    const flow=R.npu(a,f,{stream:true,traffic:true});
    const io=H.verifyReadback(flow);
    const s=entry.stream=flow.stats;
    assert(s.total<npu.total&&s.cycles>npu.cycles&&s.earlyBytes>0);
    assert(s.issues===npu.issues&&s.reads===npu.reads&&s.writes===npu.writes);
    assert(io.simultaneous>0&&io.count===d.words/4);
    packet(d,f.input,flow,!d.digit,true);
    console.log('PASS streamed',task,s.total,'with I/O,',s.cycles,'under contention,',
                s.earlyBytes,'early bytes,',io.simultaneous,'concurrent write and read clocks');
  }
  if(stress)entry.waveSweep=sweep.map(s=>s.cycles);
  else entry.waveSweep=previous.jobs[name].waveSweep;
  assert.equal(entry.waveSweep[gpu.waves-1],gpu.cycles);
  if(d.digit){
    const cm=Array.from({length:10},()=>Array(10).fill(0));
    for(let i=0;i<d.m;i++)cm[d.m===2000?Math.floor(i/200):i][q.raw[12*i+10]]++;
    entry.correct=cm.reduce((v,r,i)=>v+r[i],0);
    if(d.m===2000)assert.deepEqual(cm,model.confusion);
    assert.equal(entry.correct,d.m===2000?1984:d.m);
    console.log('PASS',name,'images',q.hidden.length,'hidden bytes,',10*d.m,'logits,',d.m,'IDs,',entry.correct,'correct');
  }else{
    assert(npu.useful>.95&&npu.issues===2048);
    assert.equal(q.raw.length,16384);
  }
  if(name==='2000')assert(npu.occupancy>.97&&npu.issues===3750);
  report.jobs[name]=entry;
  for(const [engine,s,peak] of [['B32',cpu],['G7',gpu,256],['N75',npu,npu.peak],['N75-resident',warm,warm.peak]])
    row(task,engine,d.macs,s,peak);
  if(entry.stream)row(task,'N75-stream',d.macs,entry.stream,npu.peak);
  console.log('PASS',task,'core',cpu.cycles,gpu.cycles,npu.cycles,'with I/O',cpu.total,gpu.total,npu.total,
              'cold',cpu.cold,gpu.cold,npu.cold,'resident',warm.cycles);
}
for(const v of V.trials().slice(0,-3)){
  const q=a.run(v.d,v.input);
  H.verifyTrace(q);
  if(v.d.digit)R.verify(v,q.raw,q.hidden,q.stats.cycles);
  else{assert.deepEqual(q.raw,v.out);assert.deepEqual(q.hidden,v.hidden)}
  packet(v.d,v.input,q);
}
if(write)fs.writeFileSync(path,JSON.stringify(report,null,2)+'\n');
else assert.deepEqual(report,previous,'N75 benchmark changed');
fs.writeFileSync('generated/n75.csv',table.join('\n')+'\n');
fs.writeFileSync('generated/n75-native.bin',Buffer.concat([words([0x4e373501,packets.length]),...packets]));
console.log('PASS',packets.length,'pin replay packets. B32 long runs',stress?'replayed':'previously measured');
