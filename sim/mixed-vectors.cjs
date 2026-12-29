const fs=require('node:fs'),assert=require('node:assert/strict');
const {expand,narrow}=require('./mixed-reference.cjs');
const {generator,encode,decode,NAN}=require('./fp-reference.cjs');
const pick=generator(3723842);
const out=fs.createWriteStream('generated/convert.hex');
const hex=n=>(n>>>0).toString(16);
let count=0;
for(const bf of [false,true])for(let h=0;h<65536;h++){
  const y=expand(h,bf),nan=y===NAN;
  assert.equal(narrow(y,bf),nan?(bf?0x7fc0:0x7e00):h);
  const mid=encode((decode(y)+decode(expand((h+1)&65535,bf)))/2);
  const values=[y,mid,(mid+1)>>>0,(mid-1)>>>0,pick(h)[0]];
  for(const w of values){
    out.write([+bf,h,w,y,narrow(w,bf)].map(hex).join(' ')+'\n');count++;
  }
}
out.end();console.log('Generated',count,'mixed precision conversion pairs');
