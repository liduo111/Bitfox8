// Read only measured buffers from a freshly unpacked M76 kit.
// The independent reference math lives in numpy-check.py.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const load=name=>require(path.resolve('site',name+'.js'));
const H=load('m76-host'),M=load('m76-runs'),R=load('n75-runs'),F=load('m76-fields');
const model=JSON.parse(fs.readFileSync('experiments/digits/model.json'));
const test=fs.readFileSync('experiments/digits/test.bin');
const save=(name,data)=>fs.writeFileSync(path.join('generated',name),data,{flag:'wx'});
const records=[];
for(const rows of [16,32]){
  const dev=H.attach(fs.readFileSync(rows===16?'generated/m76.wasm':'generated/m76-r32.wasm'));
  for(const task of ['matrix','2000']){
    const fixture=R.fixture(task,model,test);
    for(const route of ['axi','tile','ddr','flow','duplex','slow']){
      const opts=route==='duplex'?{duplex:true}:route==='slow'?{latency:128,stalls:25}:{};
      const run=M.neural(dev,fixture,['duplex','slow'].includes(route)?'flow':route,opts);
      const file=[rows,task,route].join('-');
      save(file+'.int32',run.raw);
      if(task==='2000')save(file+'.hidden',run.hidden);
      records.push({rows,task,route,core:run.n.cycles,window:run.clocks,cold:run.cold});
    }
  }
  if(rows===16){
    const program=fs.readFileSync('site/fields.fox2','utf8');
    for(const [latency,stalls] of [[24,0],[768,40]]){
      const result=F.run(dev,program,{latency,stalls});
      save('fields-'+latency+'.rgb',result.fields);
      save('frame-'+latency+'.rgb',result.output);
    }
  }
}
save('captures.json',JSON.stringify(records));
