const fs=require('node:fs'),assert=require('node:assert/strict');
const code=['core.js','machine.js'].map(f=>fs.readFileSync(f,'utf8')).join('\n');
const {BFCore,Console8,ISA}=new Function(code+'\nreturn {BFCore,Console8,ISA}')();
let seed=59967;
function rnd(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed>>>24}
let pc=0,a=0,x=0,c=0,z=1;
const cpu=new BFCore(),instructions=Object.keys(ISA);
for(let i=0;i<60000;i++){
  const op=instructions[rnd()%instructions.length],k=rnd(),din=rnd();
  const addr=['LDX','STX'].includes(op)?(k+x)&255:k;
  cpu.clock(ISA[op]*256+k,()=>din);
  assert.equal(cpu.addr,addr);assert.equal(cpu.dout,a);
  assert.equal(cpu.show,+(op==='SHOW'));assert.equal(cpu.halt,+(op==='HLT'));
  assert.equal(cpu.we,+(op==='STA'||op==='STX'));
  const value=op.endsWith('I')?k:din;
  pc=(pc+1)&255;
  switch(op){
    case 'LDI':case 'LDX':case 'LDA':a=value;break;
    case 'TAX':x=a;break;case 'TXA':a=x;break;
    case 'INX':x=(x+1)&255;break;case 'DEX':x=(x-1)&255;break;
    case 'ADDI':case 'ADD':a+=value;c=+(a>255);a&=255;break;
    case 'SUBI':case 'SUB':c=+(a>=value);a=(a-value)&255;break;
    case 'ANDI':a&=k;break;case 'ORI':a|=k;break;
    case 'XOR':case 'XORI':a^=value;break;
    case 'SHL':c=a>>7;a=(a<<1)&255;break;case 'SHR':c=a&1;a>>=1;break;
    case 'CMPI':case 'CMP':c=+(a>=value);z=+(a===value);break;
    case 'JZ':if(z)pc=k;break;case 'JNZ':if(!z)pc=k;break;
    case 'JC':if(c)pc=k;break;case 'JNC':if(!c)pc=k;break;
    case 'JMP':pc=k;break;case 'HLT':pc=(pc-1)&255;break;
  }
  if('LDI LDA LDX TXA ADDI ADD SUBI SUB ANDI ORI XORI XOR SHL SHR'.split(' ').includes(op))z=+(a===0);
  if(['TAX','INX','DEX'].includes(op))z=+(x===0);
  assert.deepEqual([cpu.pc,cpu.a,cpu.x,cpu.c,cpu.z],[pc,a,x,c,z],op+' cycle '+i);
}
console.log('Verified 60000 cycles against independent ISA model');
for(const name of ['road','orbit','bloom']){
  const m=new Console8(fs.readFileSync(name+'.asm','utf8')),start=performance.now();
  const frames=name==='bloom'?270:1800;
  for(let i=0;i<frames;i++){
    while(!m.tick()) assert(m.wait<3600);
    if(name==='road'){ assert(m.ram[2]>=20&&m.ram[2]<=236); }
    if(name==='orbit') {assert(m.ram[1]>=14&&m.ram[1]<179);}
  }
  const t=performance.now()-start;
  console.log(name,m.list.length,'words',frames,'frames',m.cpu.ticks/frames,'clocks per frame',Math.round(m.cpu.ticks/t),'kHz',m.ram.slice(0,10));
  if(name==='road')assert(m.ram[5]>17);
  if(name==='orbit')assert(m.ram[6]+m.ram[7]>0);
  if(name==='bloom')assert(m.ram[1]===16);
}
