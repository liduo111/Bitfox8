// Check every change of the resource limits, from below the cheapest
// design through the full 4P. Sweep the raw rows independently of the UI.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const Plan=require('../site/q8-plan.js');
const table=name=>Plan.parse(fs.readFileSync('reports/q8-'+name+'.csv','utf8'));
const rows=table('design'),area=table('area').filter(a=>a.design.startsWith('cluster-'));
assert.equal(rows.length,224);assert.equal(area.length,8);
const points=key=>[...new Set(area.flatMap(a=>[a[key]-1,a[key]]))];
const candidates=rows.map(row=>{
  const n=row.wide+row.narrow;
  const id=n===4?'cluster-'+row.wide+'p':'cluster-h'+n;
  return {row,cost:area.find(a=>a.design===id)};
});
let checks=0,empty=0;
for(const task of ['digits','matrix','fractal'])for(const metric of ['clocks','cold','source']){
  const key=metric==='source'?'clocks':metric;
  const ranked=candidates.filter(x=>x.row.task===task&&(metric!=='source'||x.row.common))
    .sort((x,y)=>x.row[key]-y.row[key]||x.cost.estimated_lc-y.cost.estimated_lc||x.cost.dsp48-y.cost.dsp48);
  for(const lc of points('estimated_lc'))for(const dsp of points('dsp48'))for(const bram of points('ramb36')){
    const pick=ranked.find(({cost:c})=>c.dsp48<=dsp&&c.ramb36<=bram&&c.estimated_lc<=lc);
    const {winner}=Plan.designs(rows,area,task,metric,{lc,bram,dsp});
    assert.equal(winner?.area.design,pick?.cost.design);
    assert.equal(winner?.tuned[key],pick?.row[key]);
    assert.equal(winner?.tuned.schedule,pick?.row.schedule);
    checks++;if(!pick)empty++;
  }
}
assert(checks>empty&&empty>0);
console.log('PASS',checks,'CPU resource boundaries including',empty,'empty budgets, 8 builds and 3 workloads');
