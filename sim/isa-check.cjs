// Exercise the browser's netlist through only the AXI host, fire pin and
// passive debug port. The expected values below are not a CPU emulator.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {assemble,classic,extended,disassemble}=require('../site/machine.js');
const P=require('../site/program.js');
const w=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports;
const d=P.attach(w);
const asm=s=>assemble(s,{wide:true});
const image=s=>P.image(asm(s).words);
const file=p=>P.unpack(P.pack(p));
const tests=[
  ['SET 2,10\nLDI 5\nADDTO 2\nHLT',15],
  ['LDI 255\nMULI 255\nSTF 2\nSXF 3\nHLT',1]
];
for(const [source,v] of tests){
  w.power();
  const pkg=image(source),data=file(pkg);
  assert.deepEqual(data,pkg);
  const log=d.load(data);assert.equal(log.generation,1);
  d.launch();
  const stop=d.run();assert.equal(stop.rc,2);assert.equal(d.ram[2],v);
  if(v===1)assert.equal(d.ram[3],254);
  assert.equal(stop.wait,0);assert.equal(stop.clocks,stop.instructions);
  for(const bit of [0,2,4,6,8,11]){
    const bad=P.pack(pkg);bad[bit]^=1;assert.throws(()=>P.unpack(bad));
  }
}
for(const bad of ['JMP 10','LDF KEY','SET 16,0','LSR 8','ADCX','CALL nowhere','STA','INC -1',
  'HLT\nHLT bad','NOP\n'.repeat(4097)])assert.throws(()=>asm(bad));
assert.throws(()=>assemble('CALL 0'));
assert.throws(()=>P.image([0],{target:3}));
assert.throws(()=>P.image([0],{entry:1}));
assert.throws(()=>P.image([]));
assert.throws(()=>P.image([65536]));
const forms=asm('JMP start\n'+'TRAP\n'.repeat(253)+
  'start: LDI 8\nCALL times\nSTF 2\nHLT\ntimes: MULI 5\nRET');
w.power();d.load(P.image(forms.words));d.launch();
let at=d.run({stop:258});
assert.deepEqual([at.rc,at.pc,at.depth,at.a,at.instructions],[4,258,1,8,3]);
for(let i=0;i<8;i++)assert.equal(d.cpu().pc,at.pc);
at=d.run({start:false,budget:1});
assert.deepEqual([at.rc,at.pc,at.a,at.x,at.depth,at.instructions],[3,259,40,0,1,4]);
at=d.run({start:false});
assert.deepEqual([at.rc,at.pc,at.depth,d.ram[2]],[2,257,0,40]);
assert.equal(d.read(32),6);
console.log('PASS BFX1, malformed headers and operands, AXI load, PC 0x102 breakpoint, single retirement and RET');

// Full-length stream with an independent nonzero entry and a program counter
// at the end of the 4K window. A failed replacement must preserve this slot.
const words=new Uint16Array(4096).fill(0x3300);
words.set([0x624c,0x5107,0x3100],4093);
const full=P.image(words,{target:2,entry:4093});
w.power();
assert.deepEqual(file(full),full);
const {clocks,reads,writes}=d.load(full);
assert.deepEqual([reads,writes,clocks],[6,4098,3*(4098+6)]);
const tx=(off,n,strb=15)=>w.access_word(P.BASE+off,n,strb,1);
assert.equal(tx(4,0xc001),0);assert.equal(tx(8,0x10000),2);
assert.equal(tx(8,0x3100),0);assert.equal(tx(12,0xb1650000|((d.read(12)+1)&65535)),2);
assert.equal(d.read(20),1);d.write(20,1);d.launch();at=d.run();
assert.deepEqual([at.cart,at.pc,at.halted,d.ram[2]],[2,4095,1,76]);
console.log('PASS 4096 words,',clocks,'HOST clocks including metadata and CRC reads, rejected update kept prior image');
for(const [code,reason] of [['TRAP',6],['RET',5],['LIX 255\nLDFX 1',3],['NOP',1],['spin: CALL spin',4]]){
  w.power();d.load(image(code));d.launch();assert.throws(()=>d.run());assert.equal(d.cpu().fault,reason);
  assert.equal(d.read(24)>>>28,reason);
}
console.log('PASS fault codes, stack overflow, bounds and exact loader diagnostics');

// Compare full register files and modified memory after each instruction.
// Independent initial A, X, RAM and carry force corner cases in the RTL.
let seed=0x6508;
const byte=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>16)&255;
const lines=[],expected=[],coverage=new Set();
function vector(op,arg,aa,xx,b,carry){
  const addr=op==='SET'||op==='BUMP'?5:op==='LDFX'||op==='STFX'?xx+arg:42;
  const local=extended[op]>=64&&extended[op]<=88&&op!=='LDFX'&&op!=='STFX';
  if(local)arg=addr;
  // Set A last so its Z and the selected carry are known.
  lines.push('LDI '+b,'STF '+addr,'LIX '+xx,carry?'SEC':'CLC','LDI '+aa);
  lines.push(op+(arg===null?'':op==='SET'||op==='BUMP'?' 5,'+arg:' '+arg));
  let a=aa,x=xx,c=carry,z=+(aa===0),m=b;
  const acc=v=>{a=v&255;z=+(a===0)};
  const index=v=>{x=v&255;z=+(x===0)};
  function ar(v){acc(v);c=+(v>255)}
  function sub(v){acc(v);c=+(v>=0)}
  function cmp(v){c=+(v>=0);z=+(v===0)}
  function mul(v){acc(v);x=v>>8;c=+(x!==0)}
  switch(op){
    case 'LIX':index(arg);break;
    case 'XCHG':x=aa;acc(xx);break;
    case 'ADDX':ar(a+x);break;
    case 'SUBX':sub(a-x);break;
    case 'CMPX':cmp(a-x);break;
    case 'MULX':mul(a*x);break;
    case 'MULF':mul(a*b);break;
    case 'MULI':mul(a*arg);break;
    case 'NEG':sub(-a);break;
    case 'ADCI':ar(a+arg+c);break;
    case 'SBCI':sub(a-arg-1+c);break;
    case 'LSL':if(arg)c=(a>>(8-arg))&1;acc(a<<arg);break;
    case 'LSR':case 'ASR':
      if(arg)c=(a>>(arg-1))&1;
      acc((op==='ASR'&&a>127?a-256:a)>>arg);break;
    case 'ROLC':ar(a*2+c);break;
    case 'RORC':acc(a>>1|c<<7);c=aa&1;break;
    case 'NOT':acc(~a);break;
    case 'MINI':acc(Math.min(a,arg));break;
    case 'MAXI':acc(Math.max(a,arg));break;
    case 'MINF':acc(Math.min(a,b));break;
    case 'MAXF':acc(Math.max(a,b));break;
    case 'CLC':c=0;break;case 'SEC':c=1;break;
    case 'BITF':z=+!(a&b);break;case 'BITI':z=+!(a&arg);break;
    case 'LDF':case 'LDFX':acc(b);break;
    case 'STF':case 'STFX':m=a;break;
    case 'LXF':index(b);break;case 'SXF':m=x;break;
    case 'STZ':m=0;break;case 'SET':m=arg;break;
    case 'ADDF':ar(a+b);break;case 'ADCF':ar(a+b+c);break;
    case 'SUBF':sub(a-b);break;case 'SBCF':sub(a-b-1+c);break;
    case 'CMPF':cmp(a-b);break;
    case 'ANDF':acc(a&b);break;case 'ORF':acc(a|b);break;case 'XORF':acc(a^b);break;
    case 'RSUBF':sub(b-a);break;
    case 'INC':ar(b+1);m=a;break;case 'DEC':sub(b-1);m=a;break;
    case 'ADDTO':ar(a+b);m=a;break;case 'ADCTO':ar(a+b+c);m=a;break;
    case 'SUBFROM':sub(b-a);m=a;break;
    case 'BUMP':ar(b+arg);m=a;break;
    case 'CHECK':break;
    default:throw Error(op);
  }
  expected.push({op,addr,values:[a,x,z|c<<1,m]});coverage.add(op);
}
let pairs=0;
for(let pass=0;pass<4;pass++){
  lines.length=0;expected.length=0;
  for(let test=0;test<12;test++){
    for(const [op,code] of Object.entries(extended)){
      if(Object.hasOwn(classic,op)||code>=128||op==='TRAP'||op==='RET')continue;
      const aa=test===0?0:test===1?254:byte()%255,b=test===0?255:test===1?0:byte(),xx=byte();
      const none='XCHG ADDX SUBX CMPX MULX NEG NOT CLC SEC ROLC RORC'.split(' ').includes(op);
      let arg=none?null:op==='CHECK'?aa+1:code>=37&&code<=39?byte()%8:
        code>=64&&code<=88?byte()%80:byte()%240;
      vector(op,arg,aa,op.endsWith('FX')?xx%150:xx,b,byte()&1);
    }
  }
  lines.push('HLT');
  const compiled=asm(lines.join('\n'));
  assert.deepEqual(asm(Array.from(compiled.words,disassemble).join('\n')).words,compiled.words);
  w.power();d.load(P.image(compiled.words));d.launch();
  for(let i=0;i<expected.length;i++){
    const {op,addr,values}=expected[i];
    const s=d.run({start:i===0,budget:6});
    assert.deepEqual([s.a,s.x,s.flags,d.ram[addr]],values,op+' word '+(i*6+5));pairs++;
  }
}
console.log('PASS',coverage.size,'data operations,',pairs,'independent register/flag and memory vectors, assembler round trip');
