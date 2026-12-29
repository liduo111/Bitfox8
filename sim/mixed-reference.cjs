// Reference for two 16-bit storage formats. Convert exact binary32 values
// using the neighboring representable grid and unbiased tie breaking.
const {encode,decode,NAN}=require('./fp-reference.cjs');
function expand(h,bf){
  const mant=bf?7:10,bias=bf?127:15,exp=(h&32767)>>>mant;
  const frac=h&((1<<mant)-1),s=(h&32768)?-1:1;
  if(exp===2*bias+1)return frac?NAN:encode(s*Infinity);
  return encode(s*((exp?1:0)+frac/(1<<mant))*2**((exp||1)-bias));
}
function narrow(w,bf){
  const mant=bf?7:10,bias=bf?127:15;
  const x=Math.abs(decode(w)),sign=w>>>31<<15;
  if(Number.isNaN(x))return bf?0x7fc0:0x7e00;
  if(x===Infinity)return sign|(bf?0x7f80:0x7c00);
  if(x===0)return sign;
  const e=Math.max(1-bias,Math.floor(Math.log2(x)));
  if(e>bias)return sign|(bf?0x7f80:0x7c00);
  const q=x/(2**(e-mant));
  const low=Math.floor(q),up=q-low>.5||(q-low===.5&&(low&1));
  return sign|((e+bias-1)*(1<<mant)+low+Number(up));
}
module.exports={expand,narrow};
