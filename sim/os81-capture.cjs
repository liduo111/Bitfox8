// Public-port capture only. NumPy independently recomputes the tensors
// from the source pixels and frozen weights, never from a JS prediction.
'use strict';
const fs=require('node:fs'),path=require('node:path');
const {Motion:M,create}=require('./os81-fixture.cjs');
const root='generated/os81-capture';
fs.mkdirSync(root,{recursive:true});
const rt=create(),orders=['normal','reversed','repeat-first'];
const data=x=>Buffer.from(x.buffer,x.byteOffset,x.byteLength);
for(const scene of M.scenes)for(const order of orders){
  const out=[];
  let clocks=0,joint=0;
  for(let first=0;first<1152;first+=144){
    const a=rt.motion({seed:M.testSeed,scene,order,first,guard:false,resident:first!==0,record:false,
      capture:true,verify:false});
    const y=a.layers;
    out.push(...[a.pixels,a.labels,y.h1,y.feature,y.packed,y.h3,y.h4,a.scores,a.predictions].map(data));
    clocks+=a.clocks.execution;joint+=a.accuracy.joint;
  }
  fs.writeFileSync(path.join(root,scene+'-'+order+'.bin'),Buffer.concat(out));
  console.log('capture',scene,order,joint,'of 1152,',clocks,'execution clocks');
}
// One non-padded comparison per CPU path exercises a different data
// layout, with exactly the same integer reference as the accelerator path.
for(const mode of ['cpu','serial','pipeline']){
  const a=rt.motion({mode,scene:'shade',first:139,count:19,verify:false,record:false});
  fs.writeFileSync(path.join(root,mode+'.bin'),Buffer.concat([data(a.scores),data(a.predictions)]));
}
