// The same source matrices are quantized independently for both formats.
// Only display, fixture packing and comparison use host arithmetic.
const MixedRuns=(()=>{
  const web=typeof module==='undefined';
  const Z=web?G7Runs:require('./g7-runs.js'),D=web?FPRuns:require('./fp-runs.js');
  const H=web?Half:require('./half.js');
  function fixture(bf){
    const n=128,at=65536,input=new Uint32Array(at/4);
    const original=new Float32Array(n*n*2),quantized=new Float32Array(original.length);
    let seed=826;
    for(let i=0;i<original.length;i++){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      // Keep exponents bounded. This makes the reference sums of two
      // short products with a binary32 accumulator exact in binary64.
      const x=H.value(((seed&0x807fffff)|((124+(seed>>>29&3))<<23))>>>0);
      const h=H.from(x,bf),row=i>>>7,k=i&127;
      const index=(row>>>7)*8192+(k>>>6)*4096+(row&127)*32+((k&63)>>>1);
      input[index]|=h<<(16*(k&1));original[i]=x;quantized[i]=H.to(h,bf);
    }
    const expected=new Uint32Array(n*n),reference=new Float64Array(n*n);
    for(let i=0;i<n;i++)for(let j=0;j<n;j++){
      let sum=0,wide=0;
      for(let k=0;k<n;k++){
        const a=i*n+k,b=(n+j)*n+k;
        sum=Math.fround(sum+quantized[a]*quantized[b]);
        wide+=original[a]*original[b];
      }
      expected[i*n+j]=H.bits(sum);reference[i*n+j]=wide;
    }
    return {input,at,expected,reference};
  }
  function run(g,k,bf,capture=3){
    const {input,at,expected,reference}=fixture(bf);
    const q=Z.run(g,k,{capture,budget:Math.min(k.budget,500000)},input,at,expected.length);
    q.stats.fp=D.counters(g);
    let errors=0,ss=0,denom=0,peak=0;
    q.raw.forEach((x,i)=>{
      if((x>>>0)!==expected[i])errors++;
      const diff=H.value(x)-reference[i];
      ss+=diff*diff;denom+=reference[i]**2;peak=Math.max(peak,Math.abs(diff));
    });
    return {...q,reference,errors,expected,relative:Math.sqrt(ss/denom),peak};
  }
  return {fixture,run};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=MixedRuns;
