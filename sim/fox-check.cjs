// Compile Fox, transfer through the public loader, then observe the real
// synthesized CPU. No instruction interpreter or initialized RAM fixture.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {compile}=require('../site/fox.js');
const {assemble,disassemble}=require('../site/machine.js');
const P=require('../site/program.js');
const chip=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports;
const dev=P.attach(chip);
function test(source,optimize=true){
  const build=compile(source,{optimize});
  assert.deepEqual(assemble(build.asm,{wide:true}).words,build.words);
  build.listing.forEach((row,i)=>{
    assert.equal(row.pc,i);
    assert.equal(disassemble(row.word),row.text);
    assert(row.column>0&&row.line>0);
  });
  chip.power();dev.load(P.image(build.words));dev.launch();
  return build;
}
const bad=[
  ['u8 a;',/入口/],['void main(){u8 x=256;}',/窄化/],
  ['void main(){ char a; }',/赋值/],['void main(){u8 i=3;i<<=8;}',/位宽/],
  ['void main(){if(KEY)break;}',/循环/],['void main(){return 2;}',/返回值/],
  ['void main(){u8 a; a=7/0;}',/除数/],['void main(){KEY=10;}',/写入/],
  ['void main(){u8 a[2];a[1+1]=0;}',/越界/],['void main(){u8 a=3;u8 a;}',/重复/],
  ['void main(){u8 a[240];}',/不足/],['void main(){u8 a=b;}',/找不到/],
  ['void main(){u8 a=show();}',/void/],['void main(){void f();}',/名称/],
  ['u8 a @ 240;void main(){}',/超出/],['u8 b @ 2;u16 a @ 1;void main(){}',/重叠/],
  ['void main(){f();}void f(){g();}void g(){f();}',/递归/],
  ['void main(){main();}',/不能调用/],['void main(){u8 a=12; /*',/未结束/],
  ['void main(){u8 a=65536;}',/65535/],['u16 x(){if(KEY)return 1;}void main(){}',/返回值/],
  ['void main(){u8 a=2;for(u8 i=0;i<4;i++)a++;i++;}',/找不到/],
  ['void main(){const u8 a=8;a++;}',/写入/],
  ['void main(){u8 x;'+ 'x++;'.repeat(4096)+'}',/容量/],
  ['void main(){'+ '('.repeat(110)+'1'+')'.repeat(110)+';}',/嵌套/]
];
const chain=n=>'void main(){u8 value=f1();}'+Array.from({length:n},(_,i)=>
  'u8 f'+(i+1)+'(){return '+(i+1===n?'40':'f'+(i+2)+'()+1')+';}').join('\n');
bad.push([chain(17),/16 层/]);
for(const [source,match] of bad)assert.throws(()=>compile(source),e=>
  e instanceof SyntaxError&&e.line>0&&e.column>0&&match.test(e.detail),source.slice(0,64));
assert.throws(()=>compile('void main(){\r\n  speed=3;\n}'),e=>e.line===2&&e.column===3);
for(const optimize of [true,false]){
  assert.equal(test(chain(16),optimize).depth,16);
  assert.equal(dev.run().rc,2);assert.equal(dev.ram[32],55);
  for(const src of ['u8 a[3];u8 i=5;a[i]=1;','u16 b[3];u8 i=4;u16 x=b[i];',
                    'u16 a=0;u16 b=23/a;','u8 a=0;u8 b=17%a;']){
    const build=test('void main(){\n'+src+'\n}',optimize);
    assert.throws(()=>dev.run());assert.equal(dev.cpu().fault,6);
    assert.equal(build.listing[dev.cpu().pc].line,2);
  }
}
console.log('PASS',bad.length+1,'source diagnostics, legal depth 16, runtime bounds and division traps');

// Both widths, all shifts, mixed operands, comparisons, zero extension,
// overflow, high products and both compile-time and runtime divisors.
function math(size,x,y,optimize){
  const wide=size===2,bits=size*8,type='u'+bits,mask=wide?65535:255;
  const k=wide?256:16;
  const checks=[
    ['a+b',x+y],['a-b',x-y],['a*b',x*y],['a/b',Math.floor(x/y)],['a%b',x%y],
    ['a&b',x&y],['a|b',x|y],['a^b',x^y],['~a',~x],['-a',-x],
    ['a/'+k,Math.floor(x/k)],['a%'+k,x%k],['a/4',x>>2],['a%4',x%4],
    ['min(a,b)',Math.min(x,y)],['max(a,b)',Math.max(x,y)],
    ['(a+b)*b',(x+y)*y],['a>b',x>y],['a<b',x<y],['a==b',x===y],
    ['a!=b',x!==y],['a<=b',x<=y],['a>=b',x>=y],
    ['0<a',0<x],['a>0',x>0],['a<=0',x<=0],['a>=0',1],['a<0',0],
    ['a&&b',!!(x&&y)],['a||b',!!(x||y)],['!a',!x],
    ['u8(a)+u8(b)',(x+y)&255],['u8(a)-b',(x&255)-y],
    ['asr8(u8(a),3)',((x<<24)>>27)&255]
  ];
  if(wide)checks.push(['mul16(u8(a),u8(b))',(x&255)*(y&255)],
    ['u8(a)%256',x&255],['u8(a)/256',0],['a%512',x&511],['a/512',x>>9],
    ['a+u8(b)',x+(y&255)],['u8(a)*b',(x&255)*y]);
  for(let i=0;i<bits;i++){
    checks.push(['a<<'+i,x<<i],['a>>'+i,x>>>i]);
    if(wide)checks.push(['u8(a>>'+i+')',(x>>>i)&255],['u8(a<<'+i+')',(x<<i)&255]);
  }
  const src=type+' a='+x+';'+type+' b='+y+';'+type+' out;\nvoid main(){\n'+
    checks.map(([exp])=>'out='+exp+';show();').join('\n')+'\n}';
  test(src,optimize);
  for(const [exp,expected] of checks){
    const state=dev.run();
    assert.equal(state.rc,1);
    const addr=32+size*2,value=dev.ram[addr]+(wide?256*dev.ram[addr+1]:0);
    assert.equal(value,expected&mask,exp+' '+[type,x,y,optimize]);
  }
  return checks.length;
}
let seed=0x6185,total=0;
const next=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>8)&65535;
const small=[[0,1],[255,1],[1,255],[255,255],[128,128],[0,255],[254,3],[7,30],[127,128]];
const large=[...small,[256,255],[257,256],[65535,65535],[65535,32768],[0,65535],[32768,32768]];
for(let i=0;i<24;i++){small.push([next()&255,next()%255+1]);large.push([next(),next()||1])}
for(const optimize of [true,false])for(const size of [1,2])
  for(const [x,y] of size===1?small:large)total+=math(size,x,y,optimize);
console.log('PASS',total,'typed arithmetic and condition checks on the netlist with optimizations on and off');

const sample=[
  'u16 v[5]={1,257,10,3,30};',
  'u16 acc;u8 seen;u8 out[10];u8 i=1;',
  'u16 plus(u16 a,u16 b){return a+b;}',
  'u8 side(){seen++; i++;return 2;}',
  'void update(){if(!seen)return;acc+=3;}',
  'void main(){',
  '  for(u8 j=0;j<5;j++){',
  '    if(j==3)continue;',
  '    v[j]+=257;acc+=v[j];',
  '  }',
  '  out[0]=0&&side();out[1]=1||side();out[2]=seen;',
  '  acc=plus(acc,plus(1,3));',
  '  const u8 n=1+2;u8 k=n;while(true){if(!k)break;k--;acc-=2;}',
  '  out[3]=i+side();out[4]=i-side();',
  '  v[i]+=side();v[side()]=v[1]+v[0];',
  '  out[5]=seen;out[6]=i;out[7]=u8(plus(i,side()));',
  '  out[8]=u8(v[3]);out[9]=sin8(64);update();',
  '  show();',
  '}'
].join('\n');
for(const optimize of [true,false]){
  const b=test(sample,optimize);
  assert.equal(dev.run().rc,1);
  const at=n=>b.layout.find(v=>v.name===n).addr;
  const read=n=>dev.ram[n]+dev.ram[n+1]*256;
  assert.equal(read(at('acc')),1+257+10+30+4*257+4-6+3);
  assert.deepEqual([...dev.ram.slice(at('out'),at('out')+10)],[0,1,0,3,0,4,5,7,5,255]);
  assert.deepEqual(Array.from({length:5},(_,i)=>read(at('v')+2*i)),[258,514,772,5,287]);
  assert.equal(dev.cpu().depth,0);
}
console.log('PASS indexed arrays, side effects, short circuit, loops, nested calls, early return and sine MMIO');

// These adjacent tests exercise carry reuse, the unique-predecessor merge,
// conditional expression promotion and short-circuited calls.
for(const optimize of [true,false]){
  const c=test([
    'u8 a=248;u8 b=11;u8 seen;u8 pass;u16 choice;',
    'u8 touch(){seen++;return 42;}',
    'void main(){',
    '   for(u8 i=0;i<255;i++){',
    '     a+=b;if(a<b)pass++;',
    '     if(a<45)b=11;else if(a<128)b=2;else b=9;',
    '     choice = a>=128 ? 511 : a<32 ? 0 : a;',
    '     if ((a<128 ? a<32 : a<240) && (a ? 1 : touch())) seen++;',
    '     show();',
    '   }',
    '}'
  ].join('\n'),optimize);
  let a=248,b=11,seen=0,pass=0;
  for(let i=0;i<255;i++){
    a=(a+b)&255;if(a<b)pass++;
    b=a<45?11:a<128?2:9;
    const choice=a>=128?511:a<32?0:a;
    if(a<128?a<32:a<240)seen+=a?1:2;
    assert.equal(dev.run().rc,1);
    assert.deepEqual([...dev.ram.slice(32,38)],[a,b,seen&255,pass,choice&255,choice>>8]);
  }
  assert(c.words.length<4096);
}
// Wide carry chains and reused indices must still honor the tighter
// bound and any intervening change to the variable holding the index.
for(const optimize of [true,false]){
  test('u8 a[3];u8 b[2];u8 i=2;u16 c;void main(){c+=mul16(a[i],b[i]);}',optimize);
  assert.throws(()=>dev.run());assert.equal(dev.cpu().fault,6);
  test('u16 a=65532;u16 b=516;void main(){a+=b;a+=a;a+=mul16(255,255);}',optimize);
  assert.equal(dev.run().rc,2);
  assert.equal(dev.ram[32]+256*dev.ram[33],513);
}
const full=test('u8 count @ 2;void main(){'+'count++;'.repeat(4095)+'}');
assert.equal(full.words.length,4096);
const tail=dev.run();
assert.deepEqual([tail.pc,tail.rc,tail.instructions,dev.ram[2]],[4095,2,4095,255]);
console.log('PASS Fox source fills 4096 words and halts at $FFF, including all 16 pages');
const example=fs.readFileSync('site/dot.fox','utf8');
test(example,false);
const without=dev.run();
const dot=test(example);
const end=dev.run();
assert.equal(end.rc,2);assert.equal(end.running,0);assert.equal(end.depth,0);
const address=dot.layout.find(row=>row.name==='result').addr;
assert.equal(dev.ram[address]+dev.ram[address+1]*256,1756);
assert.equal(end.wait,0);assert(end.instructions<without.instructions);
assert(end.instructions<=170);
console.log('PASS 510 iterative carry and ternary checks, plus Fox dot product 1756,',end.instructions,'retirements vs',without.instructions,'without optimization');
