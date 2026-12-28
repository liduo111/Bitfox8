// Deterministic property test. Construct a source expression and its integer
// result together, independently of the Fox parser and its arithmetic code.
// The same source is then loaded into the RTL model with both optimizations.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {compile}=require('../site/fox.js'),P=require('../site/program.js');
const chip=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports;
const device=P.attach(chip);
let seed=0xc86417,count=0;
const rng=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>6)%n;
const pick=a=>a[rng(a.length)];
const item=(source,value,size=1)=>({source,value:value&(size===1?255:65535),size});
const operations='+ - * / % & | ^ > < >= <= != == && || ?: << >> u8 u16 asr8 mul16 min max ! ~ neg f'.split(' ');
function expression(level,vars){
  if(!level||rng(9)===0)return pick(vars);
  const op=pick(operations);
  const {source:a,value:x,size:p}=expression(level-1,vars);
  if(op==='~')return item('(~'+a+')',~x,p);
  if(op==='!')return item('(!'+a+')',+!x);
  if(op==='neg')return item('(- '+a+')',-x,p);
  if(op==='u8')return item('u8('+a+')',x);
  if(op==='u16')return item('u16('+a+')',x,2);
  if(op==='f')return item('f('+a+')',x*23+439,2);
  if(op==='asr8'){
    const k=rng(8);
    return item('asr8(u8('+a+'),'+k+')',(x<<24)>>(24+k));
  }
  if(op==='<<'||op==='>>'){
    const k=rng(8*p);
    return item('('+a+op+k+')',op==='<<'?x<<k:x>>>k,p);
  }
  let {source:b,value:y,size:q}=expression(level-1,vars);
  if(op==='?:'){
    const {source:c,value:t,size:u}=expression(level-1,vars);
    return item('('+a+'?'+b+':'+c+')',x?y:t,Math.max(q,u));
  }
  const width=Math.max(p,q);
  if(op==='min'||op==='max')return item(op+'('+a+','+b+')',Math[op](x,y),width);
  if(op==='mul16')return item('mul16(u8('+a+'),u8('+b+'))',(x&255)*(y&255),2);
  // Division traps are covered by the directed suite. Keep every generated
  // divisor odd so results can be compared through all subsequent SHOWs.
  if(op==='/'||op==='%'){b='('+b+'|1)';y|=1}
  const result={
    '+':x+y,'-':x-y,'*':x*y,'/':Math.trunc(x/y),'%':x%y,'|':x|y,'&':x&y,'^':x^y,
    '<':x<y,'>':x>y,'<=':x<=y,'>=':x>=y,'==':x===y,'!=':x!==y,'&&':!!(x&&y),'||':!!(x||y)
  }[op];
  return item('('+a+' '+op+' '+b+')',+result,typeof result==='boolean'?1:width);
}
const batches=process.argv.includes('--stress')?1000:60;
for(let i=0;i<batches;i++){
  const x=rng(256),y=rng(256),z=rng(65536),t=rng(65536);
  const vars=[
    item('x',x),item('y',y),item('z',z,2),item('t',t,2),item('255',255),item('0',0),
    item('1234',1234,2),item('1',1),item('m[x&3]',[x,y,17,0][x&3]),item('v[u8(t&1)]',[z,t][t&1],2)
  ];
  const items=Array.from({length:15},()=>expression(4,vars));
  const src=[
    'u16 out;u8 x='+x+';u8 y='+y+';u16 z='+z+';u16 t='+t+';',
    'u8 m[4]={'+[x,y,17,0].join()+'};u16 v[2]={'+[z,t]+'};',
    'u16 f(u16 a){return a*23+439;}',
    'void main(){',...items.map(e=>'out='+e.source+';show();'),'}'
  ].join('\n');
  for(const optimize of [false,true]){
    const b=compile(src,{optimize});
    const addr=b.layout.find(v=>v.name==='out').addr;
    chip.power();device.load(P.image(b.words));device.launch();
    for(const [index,e] of items.entries()){
      const cpu=device.run();
      assert.equal(cpu.rc,1);
      const actual=device.ram[addr]+256*device.ram[addr+1];
      if(actual!==e.value){
        const line=index+5;
        console.error(src,'\n',b.listing.filter(l=>l.line===line).map(t=>t.text).join('\n'));
        assert.equal(actual,e.value,'batch '+i+' line '+line+' optimized='+optimize+' '+e.source);
      }
      count++;
    }
  }
}
console.log('PASS',count,'generated nested expression checks with both optimization settings, seed 0xc86417');
