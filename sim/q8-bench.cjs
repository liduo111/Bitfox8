// One BFX2 image per workload, executed without recompilation on each team.
// Save complete readbacks so the optional independent NumPy check has no
// dependency on the simulation driver's reference implementation.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const F=require('../site/fox4.js'),H=require('../site/q8-host.js'),R=require('../site/q8-runs.js');
const model=require('../experiments/digits/model.json'),test=fs.readFileSync('experiments/digits/test.bin');
const measure=process.argv.includes('--measure'),stress=process.argv.includes('--stress');
const digest=x=>crypto.createHash('sha256').update(x).digest('hex');
const file=name=>fs.readFileSync(name,'utf8').replace(/\r/g,'');
const bytes=x=>Buffer.from(x.buffer,x.byteOffset,x.byteLength);
const build=task=>F.compile(file('site/'+R.programs[task]+'.fox4'));
const circuit=fs.readFileSync('generated/q8.wasm'),d=H.attach(circuit);
const data={},dir='generated/q8-dumps/';
fs.mkdirSync(dir,{recursive:true});
const columns='workload,cores,words,execution,program_load,input,launch,status,readback,cold,retired,ipc,macs,mac_per_cycle,dots,all_retiring,barrier_wait,memory_wait,speedup,cold_speedup,work0,work1,work2,work3';
const csv=[columns],sum=(rows,key)=>rows.reduce((a,b)=>a+b[key],0);
for(const [task,name,count] of [
  ['matrix','matrix'],['digits','digits',2000],['digits','one',1],['latency','latency',1],
  ['fractal','fractal'],['team','team'],['signal','signal']
]){
  const f=R.fixture(task,{model,test,count}),compiled=build(task);
  const packed=F.isa.pack(compiled),program=F.isa.unpack(packed);
  assert.deepEqual(program.words,compiled.words);
  const report=data[name]={task,words:program.words.length,image:digest(packed),runs:[]};
  fs.writeFileSync(dir+name+'.bfx2',packed);
  if(f.input.length)fs.writeFileSync(dir+name+'-input.bin',bytes(f.input));
  for(let n=1;n<=4;n++){
    const {stats:s,raw,hidden,owners,ticks,hiddenOwners,hiddenTicks}=R.execute(d,f,program,n);
    const r=s.rows,solo=n===1?s:report.runs[0],retired=sum(r,'retired');
    assert.equal(s.parallel.reduce((acc,v,i)=>acc+i*v,0),retired);
    assert.equal(s.code,program.words.length+2);
    assert.equal(s.launch,1026);assert.equal(s.drain,2);
    assert.equal(s.total,s.code+s.launch+s.clocks+s.input+s.output+s.drain);
    assert.equal(s.workers.reduce((a,b)=>a+b),{matrix:16384,digits:2000,one:1,latency:10,fractal:10240,team:31,signal:4096}[name]);
    if(name==='signal')assert(owners.every((id,i)=>id===1+((i>>>10)%n)));
    if(name!=='team'){
      assert(owners.every(x=>x>=1&&x<=n));assert(ticks.every(x=>x>0&&x<=s.clocks));
      fs.writeFileSync(dir+name+'-'+n+'.bin',bytes(raw));
      if(hidden.length)fs.writeFileSync(dir+name+'-'+n+'-hidden.bin',bytes(hidden));
      const values=raw.slice();
      if(hidden.length)for(let i=11;i<values.length;i+=12)values[i]=0; // timestamp is per execution
      const result=digest(Buffer.concat([bytes(values),bytes(hidden)]));
      if(!report.result)report.result=result;
      assert.equal(report.result,result);
    }
    if(task==='matrix')assert.equal(sum(r,'dots')*16,f.macs);
    if(task==='digits')assert.equal(sum(r,'dots'),count*116);
    if(hidden.length){
      assert.equal(hiddenTicks.length,6*f.count);
      assert.equal(hiddenOwners.length,hiddenTicks.length);
      for(let i=0;i<f.count;i++){
        const start=i*12,firstScore=Math.min(...ticks.subarray(start,start+10));
        for(let j=i*6;j<i*6+6;j++){
          assert(hiddenTicks[j]>0&&hiddenTicks[j]<firstScore,'hidden group precedes all scores');
          assert(hiddenOwners[j]>=1&&hiddenOwners[j]<=n);
          if(task==='digits')assert.equal(hiddenOwners[j],owners[start+11]);
        }
      }
    }
    if(name==='digits')assert.equal(s.correct,1984);
    const row=[name,n,report.words,s.clocks,s.code,s.input,s.launch,s.drain,s.output,s.total,retired,
      (retired/s.clocks).toFixed(5),s.macs,(s.macs/s.clocks).toFixed(5),sum(r,'dots'),s.parallel[n],
      sum(r,'barrierWait'),sum(r,'memoryWait'),(solo.clocks/s.clocks).toFixed(5),
      (solo.total/s.total).toFixed(5),...s.workers,...Array(4-n).fill(0)];
    assert.equal(row.length,columns.split(',').length);csv.push(row.join(','));
    report.runs.push(s);
  }
  const [one,,,four]=report.runs,speed=one.clocks/four.clocks;
  if(['digits','fractal','matrix'].includes(name))assert(speed>3.90&&speed<=4.01);
  console.log(name,report.words,'words',report.runs.map(x=>x.clocks).join('/'),
    speed.toFixed(4)+'x','cold',one.total+'/'+four.total,'work',four.workers.join('/'));
}
assert.equal(data.one.result,data.latency.result);
for(let n=1;n<=4;n++){
  const best=R.plan(1,n)==='latency'?data.latency:data.one;
  assert.equal(best.runs[n-1].clocks,Math.min(data.latency.runs[n-1].clocks,data.one.runs[n-1].clocks));
}
if(stress){
  const matrix=build('matrix'),classifier=build('digits');
  for(const [n,id] of [[4,0],[3,1],[2,2],[4,3],[1,4],[4,4]]){
    const q=H.attach(fs.readFileSync('generated/'+R.profiles[id]+'.wasm'));
    R.execute(q,R.fixture('matrix',{seed:(0x98ab12+n+id)>>>0}),matrix,n);
    for(const count of [2,3,7,10,11,33,257])
      R.execute(q,R.fixture('digits',{model,test,count}),classifier,n);
  }
  console.log('PASS additional seeds and 42 partial batches including non-divisible tails');
}
for(const [name,text] of [['q8-bench.csv',csv.join('\n')+'\n'],['q8-bench.json',JSON.stringify(data)+'\n']]){
  fs.writeFileSync('generated/'+name,text);
  if(!measure)assert.equal(digest(text),digest(file('reports/'+name)),name+' drift');
}
console.log('PASS 28 runs, equal result digests across all worker counts, launch and concurrency accounting');
