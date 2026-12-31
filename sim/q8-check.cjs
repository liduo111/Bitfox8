// Exercise the actual flattened Q8 circuits. Arithmetic expected values
// use independent 32-bit / BigInt rules. No register or SRAM backdoors.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const F=require('../site/fox4.js'),B=F.isa,H=require('../site/q8-host.js'),R=require('../site/q8-runs.js');
const stress=process.argv.includes('--stress');
const open=name=>H.attach(fs.readFileSync('generated/'+name+'.wasm'));
function build(text){
  const p=B.unpack(B.pack(B.assemble(text)));
  const again=B.assemble(B.listing(p));
  assert.deepEqual(again.words,p.words);assert.equal(again.entry,p.entry);
  return p;
}
const slot=(i,n)=>'QSW r'+n+',r14,'+4*i;
const head='CSRR r14,HART\nSHLI r14,r14,16\n';
function boot(d,src){d.reset();return d.load(build(src))}
function expect(d,values,offset=0,cores=4){
  const n=Math.ceil(values.length/4)*4;
  for(let i=0;i<cores;i++){
    const {words}=d.read(offset+(i<<16),n);
    for(let j=0;j<values.length;j++)assert.equal(words[j],values[j]>>>0,'hart '+i+' result '+j);
  }
}
function loader(d){
  d.reset();
  const halt=build('HLT');
  for(const [op,data] of [[0,0],[2,0],[3,0],[4,4],[1,0],[1,16385],[1,0x10001],[1,0x40001],[6,0]])
    d.command(op,data,true);
  d.command(1,2);d.command(1,1,true);d.command(3,0,true);d.command(5,0);
  d.command(1,1);d.command(2,halt.words[0]);d.command(2,0,true);
  d.command(3,0xb1660000|(halt.crc^1),true);d.command(4,1,true);
  d.command(3,0xb1660000|halt.crc);
  for(let n of [0,5,256])d.command(4,n,true);
  d.command(4,2);d.command(4,1,true);d.command(1,1,true);d.command(6,0);
  d.step();assert.equal(d.p.error,3);
  d.command(1,1);d.command(4,2,true);d.command(5,0);d.command(4,1,true);
  d.load(build('.entry start\nTRAP\nstart: HLT'));
  assert.equal(d.run(4).clocks,2);
  d.load(build('again: J again'));assert.throws(()=>d.run(1,{limit:12}),/预算/);
  d.load(halt);assert.equal(d.run(4).clocks,2);
  // The final instruction address and the entire 64 KiB word count.
  const end=new Uint32Array(16384);end[16383]=0x01000000;
  d.load({entry:65532,words:end});assert.equal(d.run(3).rows[2].pc,65532);
}
function failures(d){
  for(const [src,code] of [
    ['.word 0x6e100001',2],['.word 0x58100000',2],['.word 0x00000001',2],
    ['VLX r0,0,8',4],['LI r2,65536\nVLX r2,0,0',8],['QLW r3,r0,1',4],
    ['QSW r3,r0,-4',8],['LI r1,262144\nQADD r1,r1,r0',8],['EI\nWAIT',7],
    ['DIV r1,r2,r0',5],['IRET',7],['TRAP',6],['NOP',1],['.word 0x5607ffff',3],
    ['LI r2,0x21000000\nSW r1,r2,0',8],['LI r2,0x21000000\nLB r1,r2,0',8],
    ['LI r1,0x40008000\nLW r2,r1,0',8],['LI r1,262144\nVST r1,63,0',8]
  ]){
    boot(d,src+'\n');const r=d.run(1,{allowError:true,limit:100});
    assert.equal(r.error,1,src);assert.equal(r.fault,code,src);
  }
  for(const end of ['HLT','BAR 9\nHLT']){
    boot(d,'CSRR r1,HART\nBEQ r1,r0,lead\nBAR 2\nHLT\nlead: '+end);
    assert.equal(d.run(4,{allowError:true,limit:128}).error,2);
  }
  boot(d,'CSRR r1,HART\nBNE r1,r0,bad\nBAR 2\nHLT\nbad: TRAP');
  const trapped=d.run(2,{allowError:true,limit:128});
  assert.equal(trapped.error,1);assert.equal(trapped.fault,0x60);
  for(const src of ['VLX r2,512,0','VLY r1,0,3','VDOT 64,0,0','VQ4 r5,3','VST r1,0,32768',
    'VST r2,0,2','SEND r18','CSRW r2,HART','BAR -1'])assert.throws(()=>B.assemble(src));
}
function messages(d){
  boot(d,head+`LI r1,handler
CSRW r1,VECTOR
CSRR r2,HART
BNE r2,r0,peer
LI r1,14
SEND r1
BAR 77
HLT
peer: EI
loop: BEQ r3,r0,loop
DI
QSW r3,r14,0
BAR 77
HLT
handler: CSRR r3,CAUSE
IRET`);
  const ipi=d.run(4,{limit:500});
  assert.deepEqual(ipi.rows.map(r=>r.interrupts),[0,1,1,1]);
  for(let i=1;i<4;i++)assert.equal(d.read(i<<16,4).words[0],3);
  boot(d,head+`LI r1,handler
CSRW r1,VECTOR
LI r2,0x70000001
LI r3,123
LI r4,5
CSRW r4,TIMER
EI
DIV r5,r2,r3
QSW r5,r14,0
QSW r6,r14,4
HLT
handler: CSRR r6,CAUSE
IRET`);
  const timed=d.run(4);assert(timed.rows.every(r=>r.interrupts===1));
  expect(d,[Math.trunc(0x70000001/123),1]);
  boot(d,head+`LI r1,handler
CSRW r1,VECTOR
EI
LI r2,1
QADD r3,zero,r2
QSW r4,r14,16
HLT
handler: CSRR r4,CAUSE
IRET`);
  d.upload(0,new Uint32Array(4));
  let seen=0;
  const irq=d.run(4,{sample(p){
    const arriving=p.access&~p.ready&~seen;
    seen|=arriving;p.external_irq=(p.external_irq|arriving)&~p.irq_take;
  }});
  assert.equal(seen,15);assert(irq.rows.every(r=>r.interrupts===1));expect(d,[2],16);
  assert.equal(d.read(0,4).words[0],4);
  // Sticky delivery: an event posted before WAIT must not disappear.
  boot(d,'LI r1,15\nSEND r1\nNOP\nCSRR r2,IPI\nWAIT\nCSRR r3,IPI\nBAR 7\nHLT');
  const sticky=d.run(4,{limit:40});
  assert(sticky.rows.every(r=>r.events===1));assert.equal(d.p.pending,0);
}
let seed=0x8cc877;
function random(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return seed>>>0}
const word=n=>Number(BigInt.asUintN(32,n));
function arithmetic(d,n){
  const corners=[0,1,2,255,256,65535,65536,16777215,16777216,0x7fffffff,0x80000000,0xffffffff,0x80808080];
  const cases=corners.flatMap(a=>corners.map(b=>[a,b||1,random()]));
  for(let i=0;i<n;i++)cases.push([random(),random()||1,random()]);
  for(let start=0;start<cases.length;start+=250){
    const code=[head],expected=[];
    for(const [a,b,c] of cases.slice(start,start+250)){
      const A=BigInt(a|0),B=BigInt(b|0);
      code.push('LI r1,'+a,'LI r2,'+b,'LI r3,'+c,
        'SW r1,zero,0','SW r2,zero,4','SW r3,zero,8',
        'LW r4,zero,0','LW r5,zero,4','MUL r6,r4,r5','LW r7,zero,8',
        'MAC r7,r6,r2','MUL r8,r7,r5','ADD r9,r8,r8','SW r9,zero,12','LW r9,zero,12');
      const m=Math.imul(a,b),u=(Math.imul(m,b)+c)|0,v=Math.imul(u,b);
      for(const [reg,num] of [[6,m],[7,u],[8,v],[9,2*v]]){
        code.push(slot(expected.length,reg));expected.push(num);
      }
      let dot=c;
      for(let j=0;j<32;j+=8)dot+=(a<<(24-j)>>24)*(b<<(24-j)>>24);
      for(const [op,result] of [['MULH',word(A*B>>32n)],['MULHU',word(BigInt(a)*BigInt(b)>>32n)],
        ['DIV',word(A/B)],['DIVU',Math.floor(a/b)],['REM',word(A%B)],['REMU',a%b],['DOT8',dot]]){
        code.push(op+' r3,r1,r2',slot(expected.length,3));expected.push(result);
      }
      // DOT8 accumulates; restore the old destination that REMU overwrote.
      code.splice(code.length-2,0,'LI r3,'+c);
    }
    boot(d,code.join('\n')+'\nHLT');d.run(4);expect(d,expected);
  }
  return cases.length*4;
}
function vector(d){
  const lines=Int8Array.from({length:1024},()=>random());
  lines.fill(-128,0,32);
  const code=[head,'LI r1,0x20000000','LI r2,1','LI r3,2','LI r4,0'];
  const sums=new Int32Array(64),bias=Int32Array.from({length:64},()=>random());
  for(let i=0;i<64;i++){
    code.push('LI r5,'+bias[i],'VBIAS r5,'+i,'LI r5,'+(i-10),'VSEED r5,'+i);
    sums[i]=i-10;
  }
  for(let j=0;j<32;j++)code.push('VLX r1,'+(511-j)+','+(32*j),'VLY r1,'+(511-j)+','+(32*j+16));
  const count=stress?3000:352;
  let borrowed=0,last=0;
  for(let k=0;k<count;k++){
    const dst=k<12?0:random()&63,i=k<12?0:random()&31,j=k<12?0:random()&31;
    const op=k<12?0:random()%3;last=dst;
    if(op)sums[dst]=op===1?0:bias[dst];
    for(let l=0;l<16;l++)sums[dst]+=lines[i*32+l]*lines[j*32+16+l];
    code.push(['VDOT','VFIRST','VBASE'][op]+' '+dst+','+(511-i)+','+(511-j));
    if(k%11===1){code.push('DOT8 r4,r2,r3');borrowed+=2}
    if(k%7===0)code.push('VREAD r7,'+dst);
  }
  code.push('VST r14,'+last+',1536','FENCE');
  for(let j=0;j<64;j++)code.push('VST r14,'+j+','+(1024+j*4));
  for(let j=0;j<64;j+=4)code.push('VQ4 r5,'+j,'QSW r5,r14,'+(1280+j));
  code.push('QSW r4,r14,1344','HLT');
  boot(d,code.join('\n'));d.upload(0,new Uint32Array(lines.buffer));
  const run=d.run(4);
  assert(run.rows.every(r=>r.dots===count));
  const packed=Uint8Array.from(sums,x=>Math.max(0,Math.min(127,Math.floor((x+256)/512))));
  expect(d,[...sums,...new Uint32Array(packed.buffer),borrowed],1024);
  expect(d,[sums[last]],1536);
  return 4*count;
}
function sharing(d){
  boot(d,head+`LI r1,0x20000000
LW r4,r1,0
BAR 1
CSRR r2,HART
BNE r2,r0,peer
LI r3,0xf0
SB r3,r1,1
LI r3,0x1234
SH r3,r1,2
peer: BAR 2
QLW r5,zero,0
QSW r5,r14,16
BAR 3
ADDI r2,r2,1
QSWAP r6,zero,r2
QSW r6,r14,20
BAR 4
QLW r7,zero,0
QSW r7,r14,24
HLT`);
  d.upload(0,Uint32Array.of(0x7e,0,0,0));d.run(4);
  const final=d.read(0,4).words[0],order=[final];
  for(let i=0;i<4;i++){
    const [first,prev,last]=d.read((i<<16)+16,4).words;
    assert.equal(first,0x1234f07e);assert.equal(last,final);order.push(prev);
  }
  assert.deepEqual(order.sort((a,b)=>a-b),[1,2,3,4,0x1234f07e]);
  boot(d,head+'LW r1,zero,0\nQSW r1,r14,0\nLI r1,1\nSW r1,zero,0\nHLT');
  for(let i=0;i<2;i++){d.run(4);expect(d,[0])}
}
function main(){
  for(const name of R.profiles){
    const d=open(name);
    loader(d);failures(d);messages(d);sharing(d);
    const n=arithmetic(d,stress?1024:28),dots=vector(d);
    console.log('PASS',name,n,'arithmetic sequences,',dots,'vector operations, loader, exceptions, IRQ, coherence, barriers');
  }
}
if(require.main===module)main();
