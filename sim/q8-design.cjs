// A controlled comparison. Reuse identical code across P/E layouts, then
// give every layout the same opportunity to change its work distribution.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const F=require('../site/fox4.js'),R=require('../site/q8-runs.js'),H=require('../site/q8-host.js');
const model=require('../experiments/digits/model.json'),test=fs.readFileSync('experiments/digits/test.bin');
const src=t=>fs.readFileSync('site/'+R.programs[t]+'.fox4','utf8');
const methods={
  matrix:['cyclic:64x2','cyclic:64x4','cyclic:64x8','cyclic:64x16','cyclic:32x8','cyclic:16x8',
          'cyclic:8x8','weighted:8x8','dynamic1:16x8','dynamic1:8x8','dynamic1:4x8'],
  digits:['cyclic','block','weighted','dynamic1','dynamic4','dynamic16','dynamic32'],
  fractal:['dynamic16','block','weighted','cyclic','dynamic4','dynamic32','dynamic64']
};
function build(task,desc){
  const [mode,rows]=desc.split(':');
  const strategy=mode==='cyclic'?'':mode.startsWith('dynamic')?'dynamic(262128, '+mode.slice(7)+') ':mode+' ';
  let source=src(task).replace(/parallel (?:dynamic\([^)]+\) |block |weighted )?for/,'parallel '+strategy+'for');
  if(rows){
    const [height,width]=rows.split('x').map(Number);
    source=source.replace('ROWS = 64;', 'ROWS = '+height+';')
      .replace('H = 32;', 'H = '+Math.min(64/width,height)+';')
      .replace('W = 2;', 'W = '+width+';');
  }
  const out=F.compile(source);
  assert.equal(out.threads.regions[0].schedule,mode.replace(/\d+$/,''));
  return out;
}
function main(){
  const csv=['task,wide,narrow,schedule,common,words,clocks,cold,retired,barrier_wait,memory_wait,atomic_ops,work0,work1,work2,work3'];
  const models=R.profiles.map(name=>H.attach(fs.readFileSync('generated/'+name+'.wasm')));
  for(const [task,choices] of Object.entries(methods)){
    const fixture=R.fixture(task,{model,test}),programs=choices.map(x=>build(task,x));
    for(let wide=0;wide<=4;wide++){
      const trials=[];
      for(const [i,program] of programs.entries()){
        const {stats:s}=R.execute(models[wide],fixture,program,4);
        const sum=k=>s.rows.reduce((a,r)=>a+r[k],0);
        if(!i)assert.deepEqual(program.words,F.compile(src(task)).words);
        csv.push([task,wide,4-wide,choices[i],+(i===0),program.words.length,s.clocks,s.total,
          sum('retired'),sum('barrierWait'),sum('memoryWait'),sum('atomics'),...s.workers].join(','));
        trials.push(s.clocks);
      }
      const fast=Math.min(...trials);
      console.log(task,wide+'P',trials[0],'best',fast,choices[trials.indexOf(fast)],trials.join('/'));
    }
  }
  const text=csv.join('\n')+'\n';
  fs.writeFileSync('generated/q8-design.csv',text);
  if(!process.argv.includes('--measure'))assert.equal(text,fs.readFileSync('reports/q8-design.csv','utf8').replace(/\r/g,''));
  console.log('PASS',csv.length-1,'verified four-core runs, 5 P/E configurations, 3 workloads');
}
if(require.main===module)main();
module.exports={methods,build};
