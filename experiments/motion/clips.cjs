// Emit a compact training or evaluation split for the NumPy tools.
// Each record is four target bytes followed by 1,024 unsigned samples.
'use strict';
const M=require('../../site/motion.js');
const [seed,count,scene,first='0']=process.argv.slice(2);
const data=M.batch(Number(count),{seed:Number(seed),first:Number(first),scene});
const out=Buffer.allocUnsafe(data.count*1028);
for(let i=0;i<data.count;i++){
  out.set(data.labels.subarray(4*i,4*i+4),i*1028);
  out.set(data.pixels.subarray(1024*i,1024*i+1024),i*1028+4);
}
process.stdout.write(out);
