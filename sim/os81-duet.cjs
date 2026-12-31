// Two independent streams. Every point uses the identical linked
// program at a given quantum, identical measurements and port profile.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const {create,resources,model,OS,stress,write,report}=require('./os81-fixture.cjs');
const D=require('../site/duet.js'),rt=create();
const source=D.link(resources.source,fs.readFileSync('site/duet.fox4','utf8'));
const rows=['samples,quantum,seed,placement,bfx2_words,video_end,sensor_start,sensor_end,execution,total,core0,core1,core2,core3,kernel_clocks,both_mac,six_mac'];
function compare(samples,quantum,seed){
  let answers,image;
  for(const placement of D.placements){
    const options={placement,samples,quantum,seed,source,model};
    const input=D.prepare(model,rt.gpu,options).input;
    input[10]=0;
    if(image)assert.deepEqual(input,image);
    image=input;
    const r=D.run(rt,options),{trace:{counts:c},clocks:t}=r;
    const values=Array.from(r.raw.slice(0,2880)).filter((_,i)=>i%20<17).concat([...r.filtered]);
    if(answers)assert.deepEqual(values,answers);
    answers=values;
    const kernel=r.trace.rows.reduce((s,h)=>s+h.kernel,0);
    assert(!r.trace.cut&&Number.isFinite(kernel));
    assert.equal(r.words,OS.compile(source,{quantum}).words.length);
    rows.push([samples,quantum,seed,placement,r.words,r.videoEnd,r.sensorStart,r.sensorEnd,t.execution,t.total,
      ...r.jobs,kernel,c.dualMAC,c.sixMAC].join(','));
  }
  console.log('Compared four placements',samples,quantum,seed);
}
if(stress||write){
  for(const n of [16,64,128,192,256,320,384,432])compare(n,2048,813);
  for(const q of [64,128,256,512,1024,4096,8192])compare(320,q,813);
  for(const seed of [0,4095])compare(208,133,seed);
  report('duet',rows);
}else compare(320,2048,813);
for(const o of [{samples:0},{samples:20},{samples:448},{cores:3},{placement:'invalid'},{seed:4096}])
  assert.throws(()=>D.run(rt,{...o,source,model}),/Duet/);
assert.throws(()=>D.link('','main'),/Motion entry/);
console.log('PASS Duet',rows.length-1,'schedules, paired video logits, classifications, sensor outputs and disjoint windows');
