// Deterministic, independently evaluated programs. Every leaf is loaded
// from SRAM. BigInt keeps high products and signed division exact.
const {run,host,assert}=require('./fox2-helper.cjs');
const stress=process.argv.includes('--stress'),d=host();
let seed=0x62326678,checked=0;
const random=()=>seed=(Math.imul(seed,1664525)+1013904223)>>>0;
const pick=a=>a[(random()>>>9)%a.length];
const edges=[0,1,0xffffffff,0x80000000,0x7fffffff,0xff00ff00,0x8000,0x7fff,255,128,127,31];
const u=x=>BigInt.asUintN(32,x),s=x=>BigInt.asIntN(32,x);
const ops=['+','-','*','/','%','&','|','^','>>','<<','<','>=','==','!=',
           'min','max','mulhi','ror','dot8','mac','?:','&&','||','i16','u8','i8','u16'];
function expr(depth,sign){
  const convert=sign?s:u,ty=sign?'i32':'u32';
  if(!depth){
    const i=random()>>>30;
    return {src:'abcd'[i],ref:xs=>convert(xs[i])};
  }
  const op=pick(ops);
  const A=expr(depth-1,sign),B=expr(depth-1,sign);
  const a=A.src,b=B.src;
  const call=['min','max','mulhi','ror'].includes(op);
  const short=['i8','u8','i16','u16'].includes(op);
  const div=op==='/'||op==='%';
  const rhs=div?'('+b+'|1)':op==='>>'||op==='<<'?'('+b+'&31)':b;
  const text=call?op+'('+a+','+b+')':short?op+'('+a+')':
    ['mac','dot8'].includes(op)?op+'(c,'+a+','+b+')':
    op==='?:'?a+'?'+b+':d':a+' '+op+' '+rhs;
  function calc(x,y,c,z){
    if(div)y=convert(y|1n);
    const shift=y&31n;
    switch(op){
      case '+':return x+y;
      case '-':return x-y;
      case '*':return x*y;
      case '/':return x/y;
      case '%':return x%y;
      case '&':return x&y;
      case '|':return x|y;
      case '^':return x^y;
      case '>>':return x>>shift;
      case '<<':return x<<shift;
      case '<':return BigInt(x<y);
      case '>=':return BigInt(x>=y);
      case '==':return BigInt(x===y);
      case '!=':return BigInt(x!==y);
      case '&&':return BigInt(!!x&&!!y);
      case '||':return BigInt(!!x||!!y);
      case 'max':return x>y?x:y;
      case 'min':return x<y?x:y;
      case 'mulhi':return x*y>>32n;
      case 'ror':return (u(x)>>shift)|(u(x)<<(32n-shift));
      case 'mac':return c+x*y;
      case 'dot8':{
        let r=c;
        for(let i=0n;i<32n;i+=8n)r+=BigInt.asIntN(8,x>>i)*BigInt.asIntN(8,y>>i);
        return r;
      }
      case '?:':return x?y:z;
      default:return (op[0]==='i'?BigInt.asIntN:BigInt.asUintN)(+op.slice(1),x);
    }
  }
  return {src:ty+'('+text+')',ref:xs=>convert(calc(A.ref(xs),B.ref(xs),xs[2],xs[3]))};
}
for(let batch=0;batch<(stress?18:3);batch++)for(const sign of [true,false]){
  const ty=sign?'i32':'u32',size=32,count=24;
  const input=Array.from({length:size*4},(_,i)=>BigInt(i<edges.length?edges[i]:random()));
  const formulas=Array.from({length:count},()=>expr(pick([2,3,3,4]),sign));
  const src=[
    ty+' input['+input.length+']={'+input.join(',')+'};',
    'u32 result['+(size*count)+'];','void main(){',
    'for(i32 i=0;i<'+size+';i++){',
    ...Array.from('abcd',(x,i)=>ty+' '+x+'=input[4*i+'+i+'];'),
    ...formulas.map((e,k)=>'result[i*'+count+'+'+k+']='+e.src+';'),
    '}}'
  ].join('\n');
  for(const mode of [{},{optimize:false}]){
    const {mem}=run(d,src,mode),out=mem('result');
    for(let i=0;i<size;i++){
      const v=input.slice(i*4,i*4+4);
      formulas.forEach((f,k)=>{
        const expected=Number(u(f.ref(v)));
        assert.equal(out[i*count+k],expected,ty+' '+f.src+' inputs '+v+' opt '+(mode.optimize!==false));
        checked++;
      });
    }
  }
}
console.log('PASS',checked,'Fox 2 nested integer expressions against BigInt, signed and unsigned, optimized and plain, seed 0x62326678');
