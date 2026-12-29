// Independent arithmetic oracle against the synthesized B32, plus packaging,
// CPU pipeline, traps, SRAM byte lanes, host publication and interrupt tests.
const assert=require('node:assert/strict'),fs=require('node:fs');
const B=require('../site/b32.js'),H=require('../site/b32-host.js');
const model=new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'));
const w=new WebAssembly.Instance(model).exports,d=H.attach(w);
const rtl=fs.readFileSync('rtl/b32_isa.vh','utf8');
const enc=[...rtl.matchAll(/B_(\w+)\s*=\s*8'h([\da-f]+)/gi)];
assert.equal(enc.length,67);
assert.deepEqual(Object.fromEntries(enc.map(m=>[m[1],parseInt(m[2],16)])),{...B.ops});
assert.equal(new Set(Object.values(B.ops)).size,enc.length);
const assembled=new Set(),executed=new Set();
function boot(text){
  const code=B.assemble(text),pkg=B.unpack(B.pack(code));
  const again=B.assemble(B.listing(pkg));
  assert.equal(again.entry,code.entry);
  assert.deepEqual(again.words,code.words);
  for(const i of code.words)assembled.add(B.names[i>>>24]);
  d.power();d.load(pkg);d.launch();
  return code;
}
function run(opts){
  const s=d.run(opts);
  for(const t of d.trace())executed.add(B.names[t.word>>>24]);
  return s;
}
function halted(text){
  boot(text);const s=run();
  assert.equal(s.rc,2,text.slice(0,160)+' @'+s.pc+' '+s.reason);return s;
}
for(const source of ['', 'ADD r16,r1,r2','addi r1,r2,32768','ANDI r2,r3,-1',
     'movi r0,524288','li r1,0x100000000','shli r1,r2,32','J 3','J 4','J -4','bad',
     'x: X:','f: nop\nf: HLT','csrw r1,pc','csrw r2,status','csrr r4,12',
     'IN r1,4','out r5,256','.entry 1\nhlt','.entry 0\n.entry 0\nhlt',
     'add r1,,r2,r3','hlt 7','nop\n'.repeat(16385)])assert.throws(()=>B.assemble(source),Error,source);
assert.throws(()=>B.unpack(fs.readFileSync('generated/ridge65.bfx')));
const file=B.pack(B.assemble('LI r1,100\n HLT'));
for(const pos of [0,4,6,8,10,12,file.length-1]){
  const broken=file.slice();broken[pos]^=1;assert.throws(()=>B.unpack(broken));
}
assert.throws(()=>B.unpack(file.slice(0,-1)));
assert.throws(()=>B.image({words:[-1]}));
assert.throws(()=>B.image({words:[0],entry:4}));
let seed=0x660;
const random=()=>seed=(Math.imul(seed,1664525)+1013904223)>>>0;
const raw=Uint32Array.from({length:16384},random);
assert.deepEqual(B.assemble(B.listing({words:raw})).words,raw);
console.log('PASS B32 encodings, assembler errors, BFX1 isolation, integrity checks and 16,384 arbitrary disassembled words');
const asWord=n=>Number(BigInt.asUintN(32,n));
const tests={
  ADD:(a,b)=>a+b,SUB:(a,b)=>a-b,AND:(a,b)=>a&b,OR:(a,b)=>a|b,XOR:(a,b)=>a^b,
  SHL:(a,b)=>a<<b,SHR:(a,b)=>a>>>b,SAR:(a,b)=>a>>b,ROR:(a,b)=>(a>>>b)|(a<<(32-b)),
  SLT:(a,b)=>+((a|0)<(b|0)),SLTU:(a,b)=>+(a<b),
  MIN:(a,b)=>Math.min(a|0,b|0),MAX:(a,b)=>Math.max(a|0,b|0),
  MINU:(a,b)=>Math.min(a,b),MAXU:(a,b)=>Math.max(a,b),
  MUL:(a,b)=>asWord(BigInt(a)*BigInt(b)),MULH:(a,b)=>asWord(BigInt(a|0)*BigInt(b|0)>>32n),
  MULHU:(a,b)=>asWord(BigInt(a)*BigInt(b)>>32n),
  MAC:(a,b,x)=>asWord(BigInt(a)*BigInt(b)+BigInt(x)),
  DOT8:(a,b,x)=>{
    let sum=x;
    for(let i=0;i<32;i+=8)sum+=(a<<(24-i)>>24)*(b<<(24-i)>>24);
    return sum;
  },
  DIV:(a,b)=>asWord(BigInt(a|0)/BigInt(b|0)),DIVU:(a,b)=>Number(BigInt(a)/BigInt(b)),
  REM:(a,b)=>Number(BigInt(a|0)%BigInt(b|0)),REMU:(a,b)=>Number(BigInt(a)%BigInt(b)),
};
const edge=[0,1,31,32,0x80000000,0x7fffffff,0xffffffff,0x80808080,0x7f80ff00,0x80008000];
const inputs=edge.flatMap(a=>edge.map(b=>[a,b,random()]));
for(let j=0;j<(process.argv.includes('--stress')?1900:156);j++)inputs.push([random(),random(),random()]);
let total=0;
const ops=Object.keys(tests);
for(let base=0;base<ops.length;base+=10){
  const batch=ops.slice(base,base+10),asm=[];
  for(const [a,b,c] of inputs){
    asm.push('LI r1,'+a,'LI r2,'+(b||1));
    batch.forEach((op,i)=>{
      if(op==='MAC'||op==='DOT8')asm.push('LI r'+(i+3)+','+c);
      asm.push(op+' r'+(i+3)+',r1,'+(!b&&!/^(DIV|REM)/.test(op)?'r0':'r2'));
    });
    asm.push('SHOW');
  }
  for(let page=0;page<inputs.length;page+=500){
    // Keep even the stress batches below one 64 KiB image.
    const chunk=inputs.slice(page,page+500);
    const lines=batch.length+batch.filter(n=>['MAC','DOT8'].includes(n)).length+3;
    boot(asm.slice(page*lines,(page+500)*lines).join('\n')+'\nHLT');
    for(const [a,b,c] of chunk){
      const s=run();assert.equal(s.rc,1);
      batch.forEach((op,i)=>{
        const y=(!b&&/^(DIV|REM)/.test(op))?1:b;
        const expected=tests[op](a,y,c)>>>0;
        assert.equal(d.regs[3+i],expected,[op,a,b,c].join(' '));total++;
      });
      assert.equal(d.regs[0],0);
    }
    assert.equal(run().rc,2);
  }
}
console.log('PASS',total,'register ALU, full products, division, remainder and packed signed DOT8 oracle results');
const immCases=inputs.slice(0,128);
boot(immCases.map(([a,b])=>[
  'li r1,'+a,'clz r2,r1','sextb r3,r1','sexth r4,r1','shli r5,r1,'+(b&31),
  'shri r6,r1,'+(b&31),'sari r7,r1,'+(b&31),'rori r8,r1,'+(b&31),
  'andi r9,r1,'+(b&65535),'ori r10,r1,'+(b&65535),'xori r11,r1,'+(b&65535),
  'slti r12,r1,'+(b<<16>>16),'sltiu r14,r1,'+(b<<16>>16),'addi r15,r1,'+(b<<16>>16),'show'
].join('\n')).join('\n')+'\nhlt');
for(const [a,b] of immCases){
  assert.equal(run().rc,1);const t=b<<16>>16;
  assert.deepEqual([...d.regs],[0,a,Math.clz32(a),a<<24>>24,a<<16>>16,a<<b,a>>>b,a>>b,
    tests.ROR(a,b),a&b&65535,a|(b&65535),a^(b&65535),+((a|0)<t),16384,+(a<(t>>>0)),a+t].map(n=>n>>>0));
}
console.log('PASS',immCases.length*13,'immediate, variable shift, sign extension and CLZ cases');
// Compare unsigned and signed branches, including a taken skip over an
// illegal instruction. Immediate use of each result exercises RAW hazards.
for(const [op,compare] of Object.entries({
  BEQ:(a,b)=>a===b,BNE:(a,b)=>a!==b,BLT:(a,b)=>(a|0)<(b|0),
  BGE:(a,b)=>(a|0)>=(b|0),BLTU:(a,b)=>a<b,BGEU:(a,b)=>a>=b
})){
  const cases=inputs.slice(0,100);
  boot(cases.map(([a,b],i)=>['LI r1,'+a,'LI r2,'+b,'LI r3,1',op+' r1,r2,T'+i,
    'LI r3,0','T'+i+': SHOW'].join('\n')).join('\n')+'\nHLT');
  for(const [a,b] of cases){assert.equal(run().rc,1);assert.equal(d.regs[3],+compare(a,b),[op,a,b].join(' '))}
}
const flow=boot('.entry Begin\ntrap\nBegin: LI r0,42\nNOP\nCALL F\nJ OK\nTRAP\nF: ADDI r1,r1,9\nRET\nOK: HLT');
assert.equal(run({clocks:1}).cycles,1);assert.equal(d.status().valid,1);
assert.equal(run({budget:1}).pc,8);assert.equal(d.regs[0],0);
const brk=run({stop:flow.symbols.get('F')});assert.equal(brk.rc,4);
assert.equal(d.regs[1],0);assert.equal(d.regs[15],16);
const complete=run();assert.equal(complete.rc,2);assert.equal(d.regs[1],9);
assert.equal(complete.redirects,3);assert.equal(complete.cycles,complete.retired+4);
assert.deepEqual(d.trace().map(t=>t.pc),[4,8,12,24,28,16,32]);
console.log('PASS 600 branch decisions, PC flush, call/return, r0, entry, cycle stepping, retirement and breakpoint');
for(const base of [0,0x10000000]){
  const s=halted([
    'li r1,'+base,'li r2,0x8000807f','sw r2,r1,4','lb r3,r1,5','lbu r4,r1,5',
    'lh r5,r1,6','lhu r6,r1,6','addi r7,r4,-1','sb r7,r1,7','sh r2,r1,4',
    'sb r6,r1,6','lw r8,r1,4','lb r9,r1,4','hlt'].join('\n'));
  assert.deepEqual([...d.regs.slice(3,10)],[0xffffff80,128,0xffff8000,32768,127,0x7f00807f,127]);
  if(base){assert.equal(s.stalls,20);assert.equal(d.tx(base+4),0x7f00807f);assert.equal(s.reads,6);assert.equal(s.writes,4)}
  else {assert.equal(d.peek(4),0x7f00807f);assert.equal(s.stalls,6)}
}
halted('LI r1,48\nSW r1,SP,-4\nLW r2,SP,-4\nHLT');
assert.equal(d.peek(16380),48);assert.equal(d.regs[2],48);
d.launch();assert.equal(d.peek(16380),0);assert.equal(d.regs[2],0);
assert.equal(run().rc,2);
for(const [source,fault] of [
 ['nop',1],['.word 0xffffffff',2],['.word 0x10000001',2],['.word 0x24000020',2],
 ['.word 0x56000002',3],['jalr lr,r0,2',3],['lw r2,r0,3',4],['sh r4,r0,1',4],
 ['div r1,r1,r0',5],['remu r1,r1,r0',5],['trap',6],['iret',7],['.word 0x0c000005',7],
 ['lw r1,r0,16384',8],['li r2,0x40005000\nsw r1,r2,0',8],['li r2,0x40000020\nsw r1,r2,0',8]
]){
  const c=boot('li r1,99\n'+source);
  const s=run();assert.equal(s.rc,6,source);assert.equal(s.fault,fault,source);
  assert.equal(s.pc,(c.words.length-(fault===1?0:1))*4);
  assert.equal(d.regs[1],99);assert.equal(d.regs[15],0);
  assert.equal(s.pc,run().pc);assert.equal(d.peek(0),0);
}
boot('in r1,key\nin r2,event\nin r3,held\nsin r4,r1\nout r4,20\nshow\nin r5,frame\nhlt');
assert.equal(run({held:32,edges:32}).rc,1);
assert.equal(d.scene[20],parseInt(fs.readFileSync('rtl/sin.mem','utf8').trim().split(/\s+/)[32],16));
assert.deepEqual([...d.regs.slice(1,4)],[32,32,32]);
assert.equal(run().rc,2);assert.equal(d.regs[5],1);
console.log('PASS precise traps 1..8, local and AXI byte/half/word data, SRAM reset, inputs, sine and ordered SHOW');
// Expiration during an in-flight divide must not cause a second issue.
const timerCode=[
  'LI r1,handler','CSRW r1,vector','LI r1,9','LI r2,2','LI r3,4',
  'CSRW r3,timer','EI','DIV r4,r1,r2','resume: ADDI r5,r4,1','DI','HLT',
  'handler: CSRR r6,epc','CSRR r7,cause','ADDI r8,r8,1','IRET'
].join('\n');
const t=halted(timerCode);assert.equal(t.cause,1);assert.equal(t.irq,0);
assert.deepEqual([...d.regs.slice(4,9)],[4,5,B.assemble(timerCode).symbols.get('RESUME'),1,1]);
const dma=[
  'li r1,0x10000000','li r2,0x80000009','sw r2,r1,0','li r3,0x40001000',
  'li r9,handler','csrw r9,vector','sw r1,r3,0','addi r4,r1,16','sw r4,r3,4',
  'li r5,1','sw r5,r3,8','ei','sw r5,r3,12','poll: beq r7,r0,poll','lw r8,r4,0','hlt',
  'handler: csrr r7,cause','li r6,2','sw r6,r3,12','iret'
];
const copy=halted(dma.join('\n'));assert.equal(copy.cause,2);assert.equal(copy.dma,0);
assert.equal(d.regs[8],0x80000009);
console.log('PASS interrupt entry, precise divide, return to EPC, DMA completion and shared scratchpad');
const full=B.image({words:new Uint32Array(16384),entry:65532});
full.words[16383]=0x01000000;
delete full.crc;
d.power();assert.equal(d.load(full).generation,1);d.launch();assert.equal(run().pc,65532);
assert.equal(d.status().halted,1);
const h=B.image(B.assemble('LI r1,8\nSHOW\nHLT'));
const reject=(off,value,mask=15)=>assert.equal(w.b32_access(B.BASE+off,value,mask,1),2);
reject(4,0);reject(4,16385);reject(4,0x10001);reject(4,0x40001);reject(4,1,7);
reject(8,4);reject(12,0);reject(16,6);reject(20,1);
d.write(4,h.header);reject(4,h.header);
d.write(8,h.words[0]);reject(12,0xb1660000|h.crc);
for(const v of h.words.slice(1))d.write(8,v);
reject(8,5);reject(12,0xb1660000|(h.crc^1));
assert.equal(d.read(20),1);d.launch();assert.equal(run().pc,65532);
d.write(12,0xb1660000|h.crc);
d.launch();assert.equal(run().rc,1);assert.equal(d.regs[1],8);
d.write(4,1);d.write(8,0x01000000);reject(12,0xb1660000|d.read(12));
assert.equal(d.read(20),2);
assert.equal(run().rc,2);d.write(16,2);assert.equal(d.read(0)&1,0);
assert.equal(d.tx(0x40002004),0x60600);
assert.equal(w.b32_access(0x40004000,0,15,0),3);
for(const name of Object.keys(B.ops)){
  assert(assembled.has(name),'missing assembly coverage '+name);
  if(name!=='TRAP')assert(executed.has(name),'missing retirement coverage '+name);
}
console.log('PASS 64 KiB last instruction, staged partial / corrupt / excess images, live commit rejection and all 67 mnemonics');
