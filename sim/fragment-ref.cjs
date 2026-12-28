// Executable scalar specification. This is a test oracle, never bundled
// into the browser. It uses integers in channel arrays, not shader RTL.
function expand(word){
  const r=word>>11&31,g=word>>5&63,b=word&31;
  return [r*8+(r>>2),g*4+(g>>4),b*8+(b>>2)];
}
const splat=n=>[n,n,n],rgb=q=>q[0]*65536+q[1]*256+q[2];
function alu(op,a,b,previous,weight){
  switch(op){
    case 1:return a;
    case 2:return Math.min(255,a+b);
    case 3:return Math.max(0,a-b);
    case 4:return Math.round(a*b/255);
    case 5:return Math.min(255,previous+Math.round(a*b/255));
    case 6:return Math.round((a*(255-weight)+b*weight)/255);
    case 7:return Math.min(255,Math.floor(a*b/128));
    case 8:return Math.min(a,b);
    case 9:return Math.max(a,b);
    case 10:return Math.abs(a-b);
    case 11:return a^b;
    case 12:return a&b;
    case 13:return 255-a;
    case 15:return a>=b?255:0;
    default:return previous;
  }
}
function pixel(input,x,y,t,fg,program,trace){
  const orig=expand(input),luma=Math.round((orig[0]+2*orig[1]+orig[2])/4);
  const u=Math.floor(x*205/256),v=Math.floor(y*171/128);
  const w=(x+2*y+4*t)%256,wave=w<128?2*w:511-2*w;
  const light=255-Math.floor(Math.abs(u-127.5))-Math.floor(Math.abs(v-127.5));
  const seed=(x&255)^((y*32&255)+(y>>3))^t^(x>=256?255:0);
  const grain=(seed*73&255)^((seed*8&255)+(seed>>5));
  const src=[orig,splat(0),orig,null,...[u,v,t,wave,luma,light,grain,255,0,...orig].map(splat)];
  const flags=[true,fg,!fg,y%2,!(y%2),luma>=128,luma<128,(x^y)&4];
  if(trace)trace.push(rgb(orig),0);
  for(const code of program){
    const op=code>>>28,d=(code>>>27)&1;
    if(flags[code>>>16&7]){
      src[3]=expand(code);
      const a=src[code>>>23&15],b=src[code>>>19&15];
      src[d]=op===14?[a[2],a[1],a[0]]:a.map((v,i)=>alu(op,v,b[i],src[d][i],code&255));
    }
    if(trace)trace.push(rgb(src[0]),rgb(src[1]));
  }
  return ((src[0][0]>>3)<<11)|((src[0][1]>>2)<<5)|(src[0][2]>>3);
}
module.exports={pixel};
if(require.main===module){
  const fs=require('node:fs'),isa=require('../site/shader.js');
  let seed=0xb1750600;
  const random=()=>seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  const hex=n=>n.toString(16).padStart(4,'0');
  const sets=isa.presets.map(p=>isa.compile(p[2]).words);
  for(let j=0;j<96;j++){
    const program=Array.from({length:1+(j%8)},()=>random());
    // Force each operation into an unconditional final write to A.
    program[program.length-1]=(((j%16)<<28)|(random()&0x07f8ffff))>>>0;
    sets.push(program);
  }
  const lines=[];
  for(const words of sets){
    const stamp=random()>>>24;
    lines.push([words.length,stamp,...words,...Array(8-words.length).fill(0)].map(hex).join(' '));
    for(let group=0;group<12;group++){
      const x=(random()%40)*8,y=random()%192,fg=random()>>>24;
      const src=Array.from({length:8},()=>random()>>>16);
      const out=src.map((v,i)=>pixel(v,x+i,y,stamp,(fg>>i)&1,words));
      lines.push([hex(x),hex(y),hex(fg),src.map(hex).reverse().join(''),out.map(hex).reverse().join('')].join(' '));
    }
  }
  fs.writeFileSync('generated/shader-vectors.txt',sets.length+'\n'+lines.join('\n')+'\n');
}
