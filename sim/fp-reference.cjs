// Integer oracle for binary32. Exact finite values share the unit 2^-149.
// Products and sums use arbitrary precision, independent of the RTL shifter.
const bits=new DataView(new ArrayBuffer(4));
function encode(v){bits.setFloat32(0,v);return bits.getUint32(0)}
function decode(v){bits.setUint32(0,v);return bits.getFloat32(0)}
const NAN=0x7fc00000,INF=0x7f800000;
const sign=b=>b>>>31;
function finite(b){
  const e=b>>>23&255;
  const i=BigInt((b&0x7fffff)+(e?0x800000:0))<<BigInt(Math.max(e-1,0));
  return sign(b)?-i:i;
}
function rounded(v,binaryScale,negativeZero=false){
  const negative=v<0n||(!v&&negativeZero),s=negative?0x80000000:0;
  const m=v<0n?-v:v;
  if(!m)return s;
  let e=Math.max(1,m.toString(2).length-1-binaryScale+127);
  const shift=BigInt(e+binaryScale-150);
  let n=m>>shift;
  if(shift>0n){
    const half=1n<<(shift-1n),rem=m-(n<<shift);
    if(rem>half||(rem===half&&(n&1n)))n++;
  }
  if(n===16777216n){n>>=1n;e++}
  if(e>=255)return s+INF;
  return s+(e-1)*8388608+Number(n);
}
function fused(a,b,c){
  const x=a&0x7fffffff,y=b&0x7fffffff,z=c&0x7fffffff;
  if(x>INF||y>INF||z>INF)return NAN;
  const neg=sign(a)!==sign(b);
  if(x===INF||y===INF){
    if(!x||!y||(z===INF&&neg!==!!sign(c)))return NAN;
    return neg?0xff800000:INF;
  }
  if(z===INF)return c>>>0;
  return rounded(finite(a)*finite(b)+(finite(c)<<149n),298,neg&&!!sign(c));
}
function ref(op,x,y,z){
  x>>>=0;y>>>=0;z>>>=0;
  const a=decode(x),b=decode(y);
  switch(op){
    case 'VFADD':return fused(x,0x3f800000,y);
    case 'VFSUB':return fused(x,0x3f800000,y^0x80000000);
    case 'VFMUL':return fused(x,y,(x^y)&0x80000000);
    case 'VFMA':return fused(x,y,z);
    case 'VFMIN':case 'VFMAX':
      if(Number.isNaN(a))return Number.isNaN(b)?NAN:y;
      if(Number.isNaN(b))return x;
      return encode(op==='VFMIN'?Math.min(a,b):Math.max(a,b));
    case 'VFEQ':return +(a===b);
    case 'VFLT':return +(a<b);
    case 'VFLE':return +(a<=b);
    case 'VITOF':return rounded(BigInt(x|0),0);
    case 'VFTOI':return (Number.isNaN(a)?0:Math.max(-2147483648,Math.min(2147483647,Math.trunc(a))))>>>0;
    default:throw Error('Unknown floating operation '+op);
  }
}
const edges=[0,0x80000000,1,0x80000001,2,3,0x7fffff,0x807fffff,0x800000,0x800001,
  0x80800000,0x00800002,0x7f7fffff,0xff7fffff,INF,0xff800000,0x7f800001,0xffc12345,
  0x3f800000,0xbf800000,0x3f7fffff,0x3f800001,0x40000000,0x3f000000,0x33000000,0x33800000,
  0x4f000000,0xcf000000,0x4effffff,0xffffffff,0x7fffffff,0x01000001];
function generator(seed=151426){
  const random=()=>seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  return i=>{
    if(i<edges.length**2)return [edges[i%edges.length],edges[Math.floor(i/edges.length)],edges[random()%edges.length]];
    const a=random(),b=random();
    const c=i%4===0?(encode(-decode(a)*decode(b))+(random()%3)-1)>>>0:random();
    return [a,b,c];
  };
}
module.exports={ref,fused,finite,rounded,encode,decode,generator,edges,NAN,INF};
