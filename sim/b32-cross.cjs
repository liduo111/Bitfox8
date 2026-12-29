// Export observations from the shipping Yosys/WebAssembly model, then
// independently load and execute these exact programs in four-state RTL.
// The Icarus testbench drives real AXI requests. No register is injected.
const fs=require('node:fs'),assert=require('node:assert/strict');
const B=require('../site/b32.js'),H=require('../site/b32-host.js');
const model=new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'));
const read=name=>fs.readFileSync('site/'+name+'.b32','utf8');
const line=(...values)=>values.map(v=>(v>>>0).toString(16)).join(' ');
const rows=[],seen=new Set();
let clocks=0,updates=0;
function sample(name,text,race=false){
  const pkg=B.image(B.assemble(text)),d=H.attach(new WebAssembly.Instance(model).exports);
  d.power();d.load(pkg);d.launch();
  const start=rows.length;
  rows.push('',line(...pkg.words));
  let n=0;
  for(;;){
    const s=d.run(race?{}:{clocks:1});
    const ctl=s.valid | s.running<<1 | s.halted<<2 | s.waiting<<3 | s.req<<4 | s.taking<<5 |
              s.fault<<6 | s.irq<<10 | s.cause<<14 | s.frame<<16;
    const v=[s.cycles,s.pc,ctl,s.retired,s.stalls,s.redirects,s.timer,s.vector,s.epc,...d.regs];
    if(s.valid){v.push(s.insn);seen.add(B.names[s.insn>>>24])}
    if(s.req){
      v.push(s.address,s.wr,s.lanes,s.ack);
      if(s.wr)v.push(s.wdata);
      else if(s.ack)v.push(s.rdata);
    }
    if(race){
      assert.equal(s.rc,1);
      // All scene state, mode, action and cycle count. Then features,
      // hidden layer and the four complete signed 32-bit logits.
      for(let a=0;a<40;a+=4)v.push(d.peek(a));
      for(let a=528;a<=564;a+=4)v.push(d.peek(a));
      for(let a=0;a<19;a++)v.push(d.scene[a]);
      updates++;
    }else clocks++;
    rows.push(line(...v));n++;
    if(race?n===476:s.halted||s.fault){
      if(race){assert.equal(d.scene[14],1);assert.equal(d.scene[13],3)}
      else if(name==='trap')assert.equal(s.fault,6);
      else assert.equal(s.rc,2,name+' failed @'+s.pc);
      break;
    }
    assert(n<50000,name+' timeout');
  }
  rows[start]=line(+race,pkg.header,n);
  console.log(name,pkg.words.length,'words,',n,race?'updates':'cycles');
}
let seed=0x32f066;
const rnd=()=>seed=(Math.imul(seed,1664525)+1013904223)>>>0;
const regs=['ADD','SUB','AND','OR','XOR','SHL','SHR','SAR','ROR','SLT','SLTU',
  'MIN','MAX','MINU','MAXU','MUL','MULH','MULHU','MAC','DOT8','DIV','DIVU','REM','REMU'];
const branches=['BEQ','BNE','BLT','BGE','BLTU','BGEU'];
const program=['.entry begin','TRAP','begin: NOP','IN r5,KEY','IN r6,FRAME','SIN r6,r5',
               'MOVI r3,-53','MOVI r10,-17'];
for(let i=0;i<48;i++){
  const a=[0x80000000,1,0xffffffff,0,0x807fff01][i]??rnd(),b=[0xffffffff,32,1,7,0x008101ff][i]??(rnd()||1);
  program.push('LI r1,'+a,'LI r2,'+b);
  for(const op of regs)program.push(op+' r3,r1,r2','XOR r10,r10,r3');
  const sh=rnd()&31;
  for(const op of ['SHLI','SHRI','SARI','RORI'])program.push(op+' r4,r1,'+sh);
  for(const op of ['ANDI','XORI','ORI'])program.push(op+' r4,r4,'+(rnd()&65535));
  for(const op of ['ADDI','SLTI','SLTIU'])program.push(op+' r4,r1,'+(rnd()<<16>>16));
  program.push('CLZ r5,r1','SEXTB r6,r1','SEXTH r7,r1','SIN r6,r6',
    'SW r1,sp,-8','SB r2,sp,-7','SH r3,sp,-6','LB r8,sp,-8','LBU r8,sp,-7',
    'LH r8,sp,-6','LHU r8,sp,-8','LW r9,sp,-8',branches[i%6]+' r1,r2,t'+i,
    'ADD r9,r9,r10','t'+i+': ADD r10,r10,r9');
}
program.push('HLT');
const cases=[
  ['arithmetic',program.join('\n')],['trap','NOP\nTRAP'],['packed',read('packed')],
  ['stack',read('stack')],['interrupt',read('interrupt')],['copy',read('copy')],
  ['scene','MOVI r1,254\nOUT r1,7\nSHOW\nIN r2,FRAME\nHLT'],
  ['ridge',read('ridge'),true]
];
for(const args of cases)sample(...args);
assert.deepEqual(Object.keys(B.ops).filter(op=>!seen.has(op)),[]);
fs.writeFileSync('generated/b32-cross.txt',line(cases.length)+'\n'+rows.join('\n')+'\n');
console.log('PASS B32 observations prepared for',clocks,'cycles, all',seen.size,'opcodes and',updates,'race updates');
