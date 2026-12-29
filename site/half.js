// Host storage codec for SDK arguments and file import. The device has
// separate conversion circuits and never calls this implementation.
const Half=(()=>{
  const f=new Float32Array(1),u=new Uint32Array(f.buffer);
  function bits(x){f[0]=x;return u[0]}
  function value(x){u[0]=x;return f[0]}
  function narrow(x,bf=false){
    const s=x>>>16&32768,e=x>>>23&255,m=x&0x7fffff;
    if(e===255)return m?(bf?0x7fc0:0x7e00):s|(bf?0x7f80:0x7c00);
    if(bf)return (x+0x7fff+(x>>>16&1))>>>16;
    if(e>142)return s|0x7c00;
    if(e<102)return s;
    // Subnormals need their leading one shifted in before rounding.
    const normal=e>=113,shift=normal?13:126-e;
    const mant=normal?m:m|0x800000;
    const half=1<<(shift-1);
    const rounded=(mant+half-1+(mant>>>shift&1))>>>shift;
    return s|((normal?(e-112)<<10:0)+rounded);
  }
  function expand(h,bf=false){
    h&=65535;
    if(bf)return (h&32767)>0x7f80?0x7fc00000:(h<<16)>>>0;
    const s=(h&32768)<<16,mag=h&32767;
    if(mag>0x7c00)return 0x7fc00000;
    if(mag===0x7c00)return (s|0x7f800000)>>>0;
    if(mag>=1024)return (s|((mag<<13)+0x38000000))>>>0;
    return (s|bits(mag*2**-24))>>>0;
  }
  const from=(x,bf=false)=>narrow(bits(x),bf),to=(h,bf=false)=>value(expand(h,bf));
  function pair(a,b,bf=false){return (from(a,bf)|(from(b,bf)<<16))>>>0}
  return {bits,value,narrow,expand,from,to,pair};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Half;
