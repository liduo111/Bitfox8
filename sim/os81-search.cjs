// Tune on a development seed only. The benchmark later replays the
// winners on the held-out seed. Every timing row has an exact score check.
'use strict';
const assert=require('node:assert/strict');
const {create,Motion:M,report}=require('./os81-fixture.cjs');
const rt=create();
const table=['mode,seed,scene,cores,count,batch,waves,execution,first_timestamp,gpu,npu,both,gpu_mac,npu_issue,both_mac,wait_rows,posts'];
for(const mode of ['stream','pipeline','serial']){
  let best=Infinity;
  const start=table.length;
  for(let waves=1;waves<=4;waves++){
    for(let batch=8;batch<=144;batch+=8){
      const seed=M.devSeed,scene='street',cores=4,count=144;
      const a=rt.motion({mode,seed,scene,cores,count,batch,waves,guard:false,record:false});
      const c=a.trace.counts;
      assert(a.verified);
      table.push([mode,seed,scene,cores,count,batch,waves,a.clocks.execution,Math.min(...a.times),
        c.gpu,c.npu,c.both,c.gpuMAC,c.npuIssue,c.dualMAC,c.waitRows,c.posts].join(','));
      best=Math.min(a.clocks.execution,best);
    }
    console.log(mode,waves,'waves, fastest so far',best);
  }
  assert.equal(table.length-start,72);
  console.log('PASS development sweep',table.slice(start).find(r=>+r.split(',')[7]===best));
}
report('search',table);
