const fs=require('node:fs'),assert=require('node:assert/strict');
const {ref,encode,decode,generator,edges,NAN}=require('./fp-reference.cjs');
const G=require('../site/g7.js');
const ops=[...G.ops.keys()].filter(n=>['VFADD','VFSUB','VFMUL','VFMA','VFMIN','VFMAX','VITOF','VFTOI','VFLT','VFEQ','VFLE'].includes(n));
assert.equal(ops.length,11);
const hex=v=>(v>>>0).toString(16).padStart(8,'0');
const stream=fs.createWriteStream('generated/fp32.hex');
const random=generator();
let count=0;
function emit(op,a,b,c){
  const expected=ref(op,a,b,c);
  const x=decode(a),y=decode(b);
  if(['VFADD','VFSUB','VFMUL','VITOF'].includes(op)){
    const value=op==='VFADD'?x+y:op==='VFSUB'?x-y:op==='VFMUL'?x*y:a|0;
    assert.equal(expected,Number.isNaN(value)?NAN:encode(value));
  }
  stream.write(G.ops.get(op).opcode.toString(16)+' '+[a,b,c,expected].map(hex).join(' ')+'\n');
  count++;
}
for(let i=0;i<(process.argv.includes('--stress')?8192:1280);i++){
  const [a,b,c]=random(i);
  for(const op of ops)emit(op,a,b,c);
}
if(process.argv.includes('--stress')){
  for(const a of edges)for(const b of edges)for(const c of edges)emit('VFMA',a,b,c);
}
stream.end();console.log('Generated',count,'binary32 vectors');
