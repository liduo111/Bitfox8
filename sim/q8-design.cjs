// A controlled comparison. Reuse identical code across P/E layouts, then
// give every layout the same opportunity to change its work distribution.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const F=require('../site/fox4.js'),R=require('../site/q8-runs.js'),H=require('../site/q8-host.js');
const model=require('../experiments/digits/model.json'),test=fs.readFileSync('experiments/digits/test.bin');
const src=t=>fs.readFileSync('site/'+R.programs[t]+'.fox4','utf8');
const {methods,source,parse,best}=require('../site/q8-plan.js');
function build(task,desc){
  const program=F.compile(source(file=>fs.readFileSync('site/'+file,'utf8'),task,desc));
  if(desc.startsWith('stripe:'))assert.equal(program.threads.barriers,2);
  else assert.equal(program.threads.regions[0].schedule,desc.split(':')[0].replace(/\d+$/,''));
  return program;
}
function main(){
  const csv=['task,wide,narrow,schedule,common,words,clocks,cold,retired,barrier_wait,memory_wait,atomic_ops,work0,work1,work2,work3'];
  const models=R.targets.map(({name})=>H.attach(fs.readFileSync('generated/'+name+'.wasm')));
  for(const [task,choices] of Object.entries(methods)){
    const fixture=R.fixture(task,{model,test}),programs=choices.map(x=>build(task,x));
    for(const [index,{wide,physical}] of R.targets.entries()){
      const trials=[];
      for(const [i,program] of programs.entries()){
        const {stats:s}=R.execute(models[index],fixture,program,physical);
        const sum=k=>s.rows.reduce((a,r)=>a+r[k],0);
        if(!i)assert.deepEqual(program.words,F.compile(src(task)).words);
        csv.push([task,wide,physical-wide,choices[i],+(i===0),program.words.length,s.clocks,s.total,
          sum('retired'),sum('barrierWait'),sum('memoryWait'),sum('atomics'),...s.workers,...Array(4-physical).fill(0)].join(','));
        trials.push(s.clocks);
      }
      const fast=Math.min(...trials);
      console.log(task,wide+'P+'+(physical-wide)+'E',trials[0],'best',fast,choices[trials.indexOf(fast)],trials.join('/'));
    }
  }
  const text=csv.join('\n')+'\n';
  const rows=parse(text);
  for(const task of Object.keys(methods))for(const {wide,physical} of R.targets)for(const metric of ['cold','clocks']){
    const choice=best(rows,task,wide,metric,physical);
    assert.equal(choice[metric],Math.min(...rows.filter(r=>r.task===task&&r.wide===wide&&r.narrow+wide===physical).map(r=>r[metric])));
    assert.equal(choice.words,build(task,choice.schedule).words.length);
  }
  fs.writeFileSync('generated/q8-design.csv',text);
  if(!process.argv.includes('--measure'))assert.equal(text,fs.readFileSync('reports/q8-design.csv','utf8').replace(/\r/g,''));
  console.log('PASS',csv.length-1,'verified runs, 8 physical configurations, 3 workloads');
}
if(require.main===module)main();
module.exports={methods,build};
