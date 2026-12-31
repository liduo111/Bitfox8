#!/usr/bin/env node
// Exhaust every configuration exposed in the M76 lab. Each worker creates
// a fresh circuit per run, while the parent checks paired timing both ways.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {Worker,isMainThread,workerData,parentPort}=require('node:worker_threads');
const E=require('../site/m76-experiment.js');
const root=path.resolve(__dirname,'..');
const read=(name,enc)=>fs.readFileSync(path.join(root,name),enc);
const file='reports/m76-sweep.csv';
const keys=['rows','task','route','latency','stalls','duplex','path','bytes','paired','pitch',
            'cache','lines','traffic','program','jobs','peers','kernel'];

function variants(){
  const list=[];
  const add=(page,settings)=>{
    const config=E.settings(page,{...E.defaults,...settings});
    assert.deepEqual(config,settings,'missing or unused setting for '+page);
    list.push({page,config});
  };
  const modes=[false,true];
  for(const rows of [16,32]){
    add('joint',{rows});
    for(const jobs of [1,2,4,8])for(const peers of [0,128,1024])
      add('boot',{program:'gemm',rows,jobs,peers});
    for(const task of ['matrix','2000'])for(const route of ['tile','axi'])add('flow',{task,route,rows});
  }
  for(const kernel of ['panels','panels-m76','panels-once'])add('gpu',{task:'matrix',kernel});
  add('gpu',{task:'2000'});
  for(const bytes of [128,512,2048,8192,32768,131072])
    for(const path of ['wide','narrow','tile','axi'])add('copy',{bytes,path});
  for(let pitch=16;pitch<=512;pitch+=16)for(const paired of modes)add('stride',{pitch,paired});
  for(const lines of [16,128,512])for(const traffic of modes)for(const cache of modes)
    add('cache',{lines,traffic,cache});
  for(const latency of [1,24,96,128,256,512,768])for(const stalls of [0,10,25,40]){
    add('boot',{program:'fields',latency,stalls});
    for(const duplex of modes){
      add('ddr',{latency,duplex,stalls});
      for(const rows of [16,32])for(const task of ['matrix','2000'])for(const route of ['flow','ddr'])
        add('flow',{task,rows,route,duplex,latency,stalls});
    }
  }
  return list;
}

function measure({index,jobs}){
  const files={},circuits={};
  const program=n=>files[n]??=read('site/'+n,'utf8');
  const model=JSON.parse(read('experiments/digits/model.json')),test=read('experiments/digits/test.bin');
  const count=Array.from({length:256},(_,i)=>i.toString(2).split('1').length-1);
  const results=[];
  for(const [i,{page,config}] of variants().entries()){
    if(i%jobs!==index)continue;
    try{
      const v=E.variant(page,config);
      const bytes=circuits[v]??=read('generated/'+v+'.wasm');
      const a=E.run(page,config,bytes,model,test,program);
      assert(!a.dropped&&a.trace.length===a.clocks*8&&a.activity.length===a.clocks);
      let reads=0,writes=0;
      for(let j=0;j<a.trace.length;j+=8){
        const mask=a.trace[j];
        reads+=16*count[mask&255];
        writes+=16*count[mask>>>8&255];
      }
      assert.equal(reads,a.readBytes);assert.equal(writes,a.writeBytes);
      results.push({i,clocks:a.clocks,other:a.other??0,reads,writes});
    }catch(e){throw new Error(page+' '+JSON.stringify(config)+'\n'+e.stack)}
  }
  return results;
}
function worker(index,jobs){
  return new Promise((resolve,reject)=>{
    const w=new Worker(__filename,{workerData:{index,jobs}});
    let result;
    w.on('message',v=>{result=v});
    w.once('error',reject);
    w.once('exit',code=>code||!result?reject(new Error('M76 sweep worker '+index+' exited '+code)):resolve(result));
  });
}
async function main(){
  let write=false,jobs=2;
  const args=process.argv.slice(2);
  while(args.length){
    const arg=args.shift();
    if(arg==='--write')write=true;
    else if(arg==='--jobs')jobs=Number(args.shift());
    else throw Error('expected --jobs N or --write');
  }
  if(!Number.isInteger(jobs)||jobs<1||jobs>8)throw Error('use 1 to 8 workers');
  const tasks=variants();
  const key=(page,c)=>[page,...keys.map(k=>typeof c[k]==='boolean'?Number(c[k]):c[k])].join(',');
  const byKey=new Map(tasks.map(({page,config},index)=>[key(page,config),index]));
  assert.equal(byKey.size,tasks.length);
  assert.equal(tasks.length,670);
  const groups=await Promise.all(Array.from({length:jobs},(_,idx)=>worker(idx,jobs)));
  const results=groups.flat().sort((a,b)=>a.i-b.i);
  assert.equal(tasks.length,results.length);
  const table=[['experiment',...keys,'clocks','bank_read_B','bank_write_B','other_clocks'].join(',')];
  const gains=[];
  let clocks=0;
  for(const [index,{page,config:c}] of tasks.entries()){
    const r=results[index];
    assert.equal(index,r.i);
    assert(Number.isSafeInteger(r.clocks)&&r.clocks>0);
    clocks+=r.clocks;
    if(c.route==='flow'){
      const reverse=results[byKey.get(key(page,{...c,route:'ddr'}))];
      assert.equal(reverse.other,r.clocks);
      assert.equal(reverse.clocks,r.other);
      gains.push(reverse.clocks/r.clocks);
    }
    table.push([key(page,c),r.clocks,r.reads,r.writes,r.other||''].join(','));
  }
  assert.equal(gains.length,224);
  const data=table.join('\n')+'\n';
  if(write)fs.writeFileSync(path.join(root,file),data);
  else if(read(file,'utf8').replaceAll('\r\n','\n')!==data)throw Error('reconcile the new measurements with '+file);
  console.log('PASS M76 sweep,',tasks.length,'configurations,',clocks,'clocks, grant bytes and complete traces');
  console.log('PASS',gains.length,'paired jobs,',gains.filter(v=>v>1).length,'faster, min',
    Math.min(...gains).toFixed(4),'max',Math.max(...gains).toFixed(4));
}
if(isMainThread)main().catch(e=>{console.error(e);process.exitCode=1});
else parentPort.postMessage(measure(workerData));
