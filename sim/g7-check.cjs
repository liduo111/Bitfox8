// Conformance tests drive MMIO, SRAM and pins of the synthesized SoC.
const fs=require('node:fs'),a=require('node:assert/strict');
const G=require('../site/g7.js'),H=require('../site/g7-host.js'),Z=require('../site/g7-runs.js');
const X=require('../site/xmem.js'),R=require('../site/fabric-runs.js'),B=require('../site/b32.js');
const stress=process.argv.includes('--stress');
const w=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports;
const g=H.attach(w),x=g.x,d=x.d,M=X.BASE;
const text=f=>fs.readFileSync(f,'utf8');
const header=[...text('rtl/g7_isa.vh').matchAll(/`define G7_([A-Z0-9]+)\s+8'h([a-f0-9]{2})/gi)];
a.equal(header.length,89);a.equal(G.ops.size,header.length);a.equal(G.codes.size,header.length);
for(const [,name,n] of header)a.equal(G.ops.get(name).opcode,parseInt(n,16));
for(const name of ['matmul','panels','stream','digits','vector','fractal']){
  const p=G.assemble(text('site/'+name+'.g7'));
  const bytes=fs.readFileSync('generated/g7-'+name+'.bfg7');
  a.deepEqual(G.unpack(bytes).words,p.words);
  a.deepEqual(G.pack(G.assemble(G.listing(p))),G.pack(p));
  for(const i of [0,4,6,7,8,12,bytes.length-4,bytes.length-1]){
    const bad=bytes.slice().map((v,j)=>v^(i===j?4:0));a.throws(()=>G.unpack(bad));
  }
  a.throws(()=>G.unpack(bytes.subarray(0,-1)));
}
for(const bad of ['','NOP\n'.repeat(257),'x: END\nx: END','s9: NOP','JMP 1','jmp nope','MUL v1,s1,s2',
  'LI s0,1','LD s16,s1','VID v0','SHL s2,s2,32','VSHX v2,v2,3','VSHX v2,v2,0',
  'ADDI s1,s1,-2049','ADDI s1,s1,2048','LD s1','VADD v1, v1,','LI s1,0x100000',
  'VANDI v2,v2,4096','ARG s1,8','.budget 0\nEND','.budget 16777216\nEND',
  '.waves 2\n.waves 3\nEND','.waves 5\nEND','LDA s1,s2,s3,20','MM v1,s2,s3,10',
  'RDB v1,s3,16','PACKA v4,s3,-1','.const ONE,2\nONE: END','WHAT'])a.throws(()=>G.assemble(bad),bad);
for(const word of [1,0xff000000,0x04100000,0x10000000,0x1b100008])
  a.throws(()=>G.unpack(G.pack({words:[word]})));
a.equal(G.assemble('.const K, -0x800\nADD: ADDI s2,s3,K // ok\njmp ADD').words[0],0x11230800);
console.log('PASS 89 opcodes match RTL, six binary and source round trips, symbols, bounds and CRC');
const seen=new Set();
function inspect(q){
  Z.verifyTrace(q);
  for(let i=0;i<q.record.length;i++){
    const e=q.record.at(i);
    if(e.issue)seen.add(G.codes.get(e.op).name);
    if(e.exception===7)seen.add('TRAP');
  }
  return q;
}
function execute(code,options={}){
  const p=g.program(Array.isArray(code)?code.join('\n'):code,options);
  return inspect({program:p.image,...g.execute(options)});
}
const fail=(i,v=0,mask=15,write=true)=>a.equal(w.b32_access(G.BASE+4*i,v,mask,+write),2);
const put=(i,v)=>g.write(i,v);
g.power();
a.deepEqual([2,9,10,11].map(g.read),[0x04401010,32768,256,256]);
for(const op of [0,1,2,3,4,16])fail(3,op);
fail(6,0);fail(256,0,15,false);fail(3,8,3);
g.command(8);fail(3,1);fail(7,5);fail(7,9);fail(7,256);fail(8,0);fail(8,16777216);
fail(10);fail(30,0,15,false);fail(40,0);put(39,41);a.equal(g.read(39),41);
const overflow=execute('NOP\n'.repeat(256),{allowFault:true});
a.equal(overflow.stats.faultPC,256);a.equal(overflow.stats.fault,1);a.equal(g.read(39),0);
g.command(2);fail(6);g.command(16);
for(const [program,reason,at] of [
  ['NOP',1,1],[{words:[0xee000000],waves:1,budget:8},2,0],
  [{words:[0x18110020],waves:1,budget:8},3,0],['LI s1,2\nLD s2,s1',4,1],
  ['LI s1,4\nVLD v2,s1',4,1],['LI s1,262144\nST s1,s1',5,1],
  ['LI s1,262128\nVLD8 v2,s1',5,1],['LI s1,262128\nSTP v0,s1,s0',5,1],
  ['LI s1,16\nSTV v0,s0,s1',5,1],['LI s1,48\nLI s2,261792\nSTV v0,s2,s1',5,2],
  ['LI s1,3\nLDA s0,s1,s0,24',6,1],['LDB s0,s0,s0,24',6,0],
  ['LI s1,10\nLI s2,15\nLDA s0,s1,s2,64',6,2],['PACKB v1,s0,1',6,0],
  ['RDA v1,s0,0',6,0],['MM v1,s0,s0,4',6,0],['NOP\nTRAP',7,1],
  ['.budget 7\nJMP 0',8,0],['.budget 1\nEND',8,null]]){
  const q=execute(program,{allowFault:true,irq:true}),s=q.stats;
  a.equal(s.fault,reason,JSON.stringify(program));if(at!==null)a.equal(s.faultPC,at);
  a(s.done&&s.irq&&!s.busy);a.equal(d.status().dma,0);a.equal(s.writes,0);a.equal(s.reads,0);
  if(reason===8)a.equal(s.cycles,q.program.budget);
  fail(3,1);fail(6);g.command(2);a.equal(g.read(4)&7,0);
}
a.equal(execute('.budget 2\nEND').stats.cycles,2);
g.program('LI s1,128\nLDA s0,s1,s0,128\nJMP 0');
g.command(1);a(g.read(4)&1);
for(const i of [1,2,8,16])fail(3,i);
fail(6,0);fail(32,0);g.command(4);
a.equal(g.counters().fault,9);g.command(16);a.equal(g.read(4),0);
a.equal(execute('RDA v2,s0,0',{allowFault:true}).stats.fault,6);
g.program('END');a.equal(g.execute({capture:0}).record.length,0);
console.log('PASS append-only 256-word loader, nine faults, zero stray beats, exact deadline, abort, ACK and release');

function asByte(x,i){return x<<(24-i*8)>>24}
function dp4(x,y){return [0,1,2,3].reduce((s,j)=>s+asByte(x,j)*asByte(y,j),0)}
{
  const q=execute(['.waves 4','WID s1','SPLAT v1,s1','VDOT v2,v1,v1','VDOT v2,v1,v1','END']);
  const seen=[0,0,0,0];
  for(let i=0;i<q.record.length;i++){
    const e=q.record.at(i);
    if(!e.mac)continue;
    const result=q.record.at(i+2),wave=e.wave;
    a.equal(e.mathWave,wave);a(result.write);a.equal(result.writeWave,wave);
    a.equal(result.vd,2);
    const val=++seen[wave]*wave*wave;
    a(result.lanes.every(x=>x===val));
  }
  a.deepEqual(seen,[2,2,2,2]);
  console.log('PASS VDOT immediate wave tags and delayed 64-lane writebacks across four waves');
}
// Random vectors including positive and negative overflow at lane width.
for(let round=0;round<(stress?48:3);round++){
  const data=R.pattern(128,round+517);
  data.set([0x80808080,0x7fffffff,0x80000000,0xffff,0xffffffff,0,1,127]);
  data.set([0x80808080,2,0x80000000,0xffff,0x8000,0,0xffffffff,126],64);
  x.upload(M,data);
  const n=round%32,h=1<<(round%6);
  const code=['VLD v1,s0','LI s1,256','VLD v2,s1','VID v3','ARG s2,7','SPLAT v4,s2'];
  const expected=[];
  function add(op,fn){
    code.push(op,'LI s3,'+(1024+expected.length*256),'STV v5,s3,s0');
    expected.push(Int32Array.from({length:64},(_,i)=>fn(data[i]|0,data[i+64]|0,i)));
  }
  add('VADD v5,v1,v2',(u,v)=>u+v);
  add('VSUB v5,v1,v2',(u,v)=>u-v);
  add('VMUL v5,v1,v2',(u,v)=>(u<<16>>16)*(v<<16>>16));
  add('VMAX v5,v1,v2',(u,v)=>Math.max(u,v));
  add('VMIN v5,v1,v2',(u,v)=>Math.min(u,v));
  add('VAND v5,v1,v2',(u,v)=>u&v);add('VOR v5,v1,v2',(u,v)=>u|v);
  add('VXOR v5,v1,v2',(u,v)=>u^v);add('VADDI v5,v3,-2048',(u,v,i)=>i-2048);
  add('VSHL v5,v1,'+n,u=>u<<n);add('VSHR v5,v1,'+n,u=>u>>>n);add('VSAR v5,v1,'+n,u=>u>>n);
  add('VSHX v5,v1,'+h,(u,v,i)=>data[i^h]);add('VANDI v5,v1,4095',u=>u&4095);
  add('VXORI v5,v1,1903',u=>u^1903);add('VRELU v5,v1',u=>Math.max(0,Math.min(127,u)));
  code.push('VADD v5,v4,v0');
  add('VDOT v5,v1,v2',(u,v)=>0x7ffffffc+dp4(u,v));
  add('VDOT v5,v1,v2',(u,v)=>0x7ffffffc+2*dp4(u,v));
  for(const [name,cmp] of [['PEQ',(u,v)=>u===v],['PLT',(u,v)=>u<v],['PLE',(u,v)=>u<=v],['PNE',(u,v)=>u!==v]]){
    code.push(name+' v1,v2');
    add('VSEL v5,v3,v4',(u,v,i)=>cmp(u,v)?i:0x7ffffffc);
  }
  code.push('END');
  const q=execute(code,{args:[0,0,0,0,0,0,0,0x7ffffffc]});
  a.equal(q.stats.beats,2);a.equal(q.stats.writes,16*expected.length);
  const out=new Int32Array(x.download(M+1024,expected.length*64).words.buffer);
  for(const [i,v] of expected.entries())a.deepEqual(out.slice(64*i,64*i+64),v,'round '+round+' block '+i);
}
console.log('PASS SIMD ALU, predicate selection, wrapping INT32, signed INT16, 4xINT8 dot, shifts and lane exchange');

for(let i=0;i<(stress?32:2);i++){
  const [u,v]=R.pattern(2,i+872),n=i%32;
  const code=['ARG s1,0','ARG s2,1','LI s3,262140'];
  const tests=[
    ['ADD s4,s1,s2',u+v],['SUB s4,s1,s2',u-v],['MUL s4,s1,s2',Math.imul(u,v)],
    ['AND s4,s1,s2',u&v],['OR s4,s1,s2',u|v],['XOR s4,s1,s2',u^v],
    ['SHL s4,s1,'+n,u<<n],['SHR s4,s1,'+n,u>>>n],['SAR s4,s1,'+n,u>>n],
    ['ADDI s4,s1,-2048',u-2048],['ADDI s4,s2,2047',v+2047]
  ];
  for(const [op] of tests)code.push(op,'ST s4,s3','ADDI s3,s3,-4');
  code.push('FENCE','LD s5,s3','END');execute(code,{args:[u,v]});
  for(const [j,[op,out]] of tests.entries())a.equal(x.read(X.END-4*(j+1)),out>>>0,op);
}
execute(['LI s1,1','ADDI s2,s0,-1','BZ s0,a','TRAP','a: BNZ s1,b','TRAP',
         'b: BLT s2,s1,c','TRAP','c: BGE s1,s2,d','TRAP','d: JMP e','TRAP',
         'e: BZ s1,bad','BNZ s0,bad','BGE s2,s1,bad','BLT s1,s2,bad',
         'ANY s4','BNZ s4,bad','PEQ v0,v0','ANY s4','BZ s4,bad','CLOCK s3',
         'ST s3,s0','FENCE','END','bad: TRAP']);
a.equal(x.read(M),16);
const zero=new Uint32Array(256);
x.upload(M,zero);
const atomic=execute(['.waves 4','WID s1','LI s2,1','ATADD s3,s0,s2','SHL s4,s1,2',
  'ADDI s4,s4,16','ST s3,s4','BAR','LD s5,s0','NWAVE s6','SUB s5,s5,s6',
  'BNZ s5,fail','BNZ s1,skip','SWAP s7,s0,s0','LI s8,4','ST s7,s8','FENCE',
  'skip: BAR','LD s2,s0','BNZ s2,fail','END','fail: TRAP']);
a.equal(atomic.stats.barriers,2);a.equal(x.read(M),0);a.equal(x.read(M+4),4);
a.deepEqual([...x.download(M+16,4).words].sort(),[0,1,2,3]);
const data=R.pattern(256,19);
x.upload(M,data);
const partial=execute(['VLD8 v2,s0','VID v3','LI s1,19','SPLAT v4,s1','PLT v3,v4',
    'LI s1,64','LI s2,48','STP v2,s1,s2','PEQ v0,v0','VADD v2,v0,v0','FENCE','END']);
a.equal(partial.stats.writes,5);a.equal(partial.stats.reads,2);
for(let j=0;j<19;j++)data[16+(j>>3)*12+j%8]=data[j%8];
a.deepEqual(x.download(M,256).words,data);
const stale=execute(['STP v2,s1,s0','VADD v5,v4,v3','STV v5,s0,s0','END']);
a.equal(stale.stats.writes,16);a(x.download(M,64).words.every(v=>!v));
console.log('PASS scalar ALU, signed branches, atomic tickets and swap, two barriers, masks, 2D gaps and clean relaunch');

const group=execute(['VID v1','VADDI v2,v1,-32','PACKA v2,s0,0','PACKB v1,s0,0',
    'PACKB v2,s0,1','RDB v3,s0,1','RDA v4,s0,0','MM v5,s0,s0,4','MMA v5,s0,s0,8',
    'STV v3,s0,s0','LI s1,256','STV v4,s1,s0','LI s1,512','STV v5,s1,s0','END']);
a.equal(group.stats.beats,3);a.equal(group.record.packs,3);
const out=x.download(M,192).words;
for(let i=0;i<64;i++){
  a.equal(out[i],(i-32)&255);a.equal(out[i+64],out[i]);
  let total=0;
  for(let k=0;k<8;k++)total+=(8*(i>>3)+k-32)*(8*(i&7)+k)*(k<4?2:1);
  a.equal(out[i+128]|0,total);
}
// Byte OR summaries reset at tile part zero, fold both 64-bit halves,
// and suppress invalid rows after a shorter replacement. Include odd
// numbers of eight-byte parts that straddle two adjacent rows.
for(let j=0;j<(stress?128:16);j++){
  const pitch=(j%16+1)*8,h=pitch%16?2*((j>>4)%4+1):1+(j>>4)%8;
  const data=new Uint8Array(2048);
  for(let i=0;i<8;i++){
    data[i*pitch+(j*19+i*5)%pitch]|=1<<i;
    data[i*pitch+pitch-1]|=i;
    data[1024+i*pitch+(j*11+i*3)%pitch]=128>>i;
    data[1024+i*pitch]|=i<<3;
  }
  x.upload(M,new Uint32Array(data.buffer));
  execute(['LI s1,8','LI s2,1024','LI s3,15','LI s4,'+h,
    'LDA s0,s1,s3,'+pitch,'LDA s0,s4,s3,'+pitch,'LDB s2,s1,s0,'+pitch,
    'ROA v2,s3','ROB v3,s0','LI s5,2048','STV v2,s5,s0','LI s5,2304','STV v3,s5,s0','END']);
  const values=x.download(M+2048,128).words;
  for(let i=0;i<64;i++){
    const row=i>>3;
    a.equal(values[i],row<h?((1<<row)|row):0);
    a.equal(values[i+64],(128>>row)|(row<<3));
  }
}
execute(['VID v1','VADDI v2,v1,64','PACKA v1,s0,0','PACKA v2,s0,1','ROA v3,s0',
  'PACKA v1,s0,0','ROA v4,s0','STV v3,s0,s0','LI s1,256','STV v4,s1,s0','END']);
{
  const values=x.download(M,128).words;
  for(let i=0;i<64;i++){
    a.equal(values[i],(i|7)|64);a.equal(values[i+64],i|7);
  }
}
for(const word of [0x38000000,0x39101000,0x38100001,0x39100000]){
  g.program({words:[word,0],waves:1,budget:256});
  a.equal(g.execute({allowFault:true}).stats.fault,word===0x39100000?6:3);
}
console.log('PASS row OR on both operands, replacement, tails, illegal fields and PACK appends');
// Vary row width, odd numbers of rows, signed input and the last four
// bytes of K. Guard zero-padding across a previous, full-width tile.
for(let j=0;j<(stress?80:5);j++){
  const pitch=(j%16+1)*8,h=pitch%16?2*(j%4+1):1+j%8,b=8;
  const k=pitch-4*((j>>1)&1);
  const words=R.pattern(1024,816+j),input=new Int8Array(words.buffer);
  x.upload(M,words);
  const q=execute(['LI s1,8','LI s2,1024','LI s3,15','LI s4,'+h,
    'LDA s0,s1,s3,128','LDA s0,s4,s3,'+pitch,'LDB s2,s1,s0,'+pitch,
    'MM v7,s3,s0,'+k,'LI s5,2048','STV v7,s5,s0','END']);
  const vals=x.download(M+2048,64).words;
  for(let y=0;y<8;y++)for(let c=0;c<b;c++){
    let value=0;
    if(y<h)for(let z=0;z<k;z++)value+=input[y*pitch+z]*input[1024+c*pitch+z];
    a.equal(vals[8*y+c]|0,value,'M '+h+' K '+k+' pitch '+pitch+' row '+y+' col '+c);
  }
  a.equal(q.stats.beats,k/4);
}
const floatOps=[...G.ops.values()].filter(i=>i.opcode>=0x50&&i.opcode<=0x5a);
{
  const code=floatOps.map(i=>i.name+(i.fields.length===2?' v1, v2':' v1, v2, v3'));
  const run=execute([...code,'END']);
  a.equal(run.stats.vectors,11);
  execute(['LI s1,8','LDA s0,s1,s0,16','LDB s0,s1,s0,16',
    'VPKH v1,v0,v0','VPKB v2,v0,v0','VLOH v3,v1','VHIH v4,v1','VLOB v5,v2','VHIB v6,v2',
    'HMM v1,s0,s0,7','HMMA v1,s0,s0,8','BMM v2,s0,s0,1','BMMA v2,s0,s0,4','END']);
}
a.deepEqual([...G.ops.keys()].filter(name=>!seen.has(name)),[]);
console.log('PASS all 89 ISA operations observed, PACK, unsigned unpack, MM/MMA, tail zeroing and K dimensions');

function boot(lines){d.load(B.assemble(lines.join('\n')));d.launch()}
g.power();
boot(['LI r1,0x40006800','MOVI r2,8','SW r2,r1,12','SHOW',
      'LI r2,0x104','SW r2,r1,28','SW r0,r1,24','LI r2,Handler','CSRW r2,VECTOR',
      'MOVI r3,0','EI','MOVI r2,1','SW r2,r1,12','Loop: BEQ r3,r0,Loop','DI','HLT',
      'Handler: CSRR r3,CAUSE','SW r3,r0,0','LW r4,r1,16','SW r4,r0,4',
      'MOVI r4,2','SW r4,r1,12','IRET']);
a.equal(d.run().rc,1);fail(3,8);fail(6,0);fail(3,16);
a.equal(d.run().rc,2);a.equal(d.peek(0),2);a.equal(d.peek(4),0x16);
a.equal(g.read(4),16);a.equal(g.read(12),5);d.launch();a.equal(g.read(4),0);
g.power();g.program('END');d.load(B.assemble('HLT'));d.launch();a.equal(g.read(4),24);
a.equal(g.execute().stats.fault,0);g.command(16);
console.log('PASS owner isolation, CPU cause 2 handler, ACK, return, restart and retained host program');

const model=require('../experiments/digits/model.json');
const digits=text('site/digits.g7'),fractal=text('site/fractal.g7');
const blank=Array(64).fill(0),tie={...model,weights:Array(1776).fill(0),bias:Array(34).fill(-120)};
tie.bias[24+9]=tie.bias[24+6]=19;
const tieTest=Z.digits(g,digits,tie,[blank,model.examples[8],blank]);
a.deepEqual(tieTest.list.map(r=>r.prediction),[10,6,10]);
for(const n of stress?[2,3,7,8,9,15,16,17,27,31,32,33,37,63,71,127,129,1999]:[9,33]){
  const input=Array.from({length:n},(_,i)=>i%7===0?blank:i%5===3?
    Array(64).fill(63):[...R.pattern(64,i)].map(v=>v>>>26));
  const q=Z.digits(g,digits,model,input,{waves:1+n%4});
  a.equal(q.list.length,n);
  if(n<=128)Z.verifyTrace(q);
}
for(const n of [0,2001,0xffffffff]){
  x.write(M,0x39465842);x.write(M+4,n);
  a.equal(execute(digits,{allowFault:true}).stats.fault,7);
}
if(stress){
  for(const [i,name] of ['panels','matmul','stream'].entries()){
    const p=text('site/'+name+'.g7');
    const sample=Z.matrix(g,p,{seed:268435459+i,waves:i+1});Z.verifyTrace(sample);
    const input=new Uint32Array(8192).fill(i===0?0x80808080:i===1?0x7f7f7f7f:0x80ff7f01);
    const result=Z.run(g,p,{waves:4,capture:3},input,32768,16384,true);
    const expected=32*dp4(input[0],input[0]);
    a(result.raw.every(v=>v===expected));Z.verifyTrace(result);
  }
  for(const [i,view] of Object.keys(Z.views).entries()){
    const q=Z.fractal(g,fractal,{width:256,iterations:i===1?64:28,waves:i+1,view});
    a.equal(q.raw.length,40960);
    a.equal(q.stats.beats,0);a.equal(q.stats.writes,10240);
  }
  console.log('PASS all four 256x160 Q12 fractals, atomic ticket counts, RGB and iterations, full-range matrix seeds');
}
console.log('PASS dense and partial batches, tied classes, blanks, extreme pixels, invalid lengths');

// Native clients hold valid and payload stable until a grant. Alternate
// single-bank atomic bursts and randomized gaps. The old value must
// arrive at the correct socket on precisely the following edge.
function contend(offset,n,seed){
  const p=x.pins,live=[0,0],answers=[],prev=[false,false],issued=[0,0];
  let clock=0,stalled=0;
  p.fill(0);p[11]=(offset/4)*65537;p[13]=1;p[17]=1;
  while(answers.length<2*n){
    a(++clock<24*n,'native socket starvation');
    for(let k=0;k<2;k++)if(!live[k]&&issued[k]<n){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      live[k]=+(clock<n||seed>>>30!==0);
    }
    p[10]=live[0]|(live[1]<<1)|(2<<2)|(2<<4);
    x.step();
    for(let k=0;k<2;k++){
      const accepted=!!(p[37]&(1<<k)),reply=!!(p[37]&(4<<k));
      a.equal(reply,prev[k]);
      if(reply)answers.push(p[38+4*k+(offset/4)%4]);
      if(accepted){a(live[k]);live[k]=0;issued[k]++}
      else if(live[k])stalled++;
      prev[k]=accepted;
    }
  }
  p.fill(0);
  a.deepEqual(issued,[n,n]);a(stalled>n/2);
  return answers;
}
function finish(p){
  for(let i=0;i<10000;i++)if(g.read(4)&2)break;
  const stats=g.counters(),record=g.trace();
  a(stats.done&&!stats.busy&&!stats.fault&&stats.irq);
  if(!record.lost)inspect({program:p.image,stats,record});
  return stats;
}
if(stress){
  g.power();
  const tickets=256,n=2048,addr=12;
  x.write(M+addr,0);
  const p=g.program(['.waves 4','WID s1','LI s2,'+tickets,'LI s3,1','LI s4,'+addr,
      'SHL s5,s1,10','ADDI s5,s5,16','loop: ATADD s6,s4,s3','ST s6,s5',
      'ADDI s5,s5,4','SUB s2,s2,s3','BNZ s2,loop','END'].join('\n'),{irq:true});
  w.g7_capture(3);g.command(1);
  const peers=contend(addr,n,789),s=finish(p);
  const claimed=[...x.download(M+16,4*tickets).words];
  const all=[...claimed,...peers].sort((x,y)=>x-y);
  a.equal(x.read(M+addr),all.length);
  a.deepEqual(all,Array.from({length:5120},(_,i)=>i));a(s.wait>0);
  a.equal(s.writes,4*tickets);a.equal(s.reads,4*tickets);
  console.log('PASS four G7 waves and two native clients, 5120 distinct same-word atomic tickets with tagged replies');

  for(const name of ['matmul','panels','stream']){
    g.power();
    const bytes=R.inputs(27),inputs=new Uint32Array(bytes.buffer);
    x.upload(M,inputs);
    x.upload(M+32768,new Uint32Array(16384).fill(0xdeadbeef));
    x.write(M+98316,0);
    const image=g.program(text('site/'+name+'.g7'),{waves:4,irq:true});
    for(let j=0;j<2;j++)x.submit(j,{from:M,to:M+131072+32768*j,bytes:32768,irq:true,tag:49+j});
    w.g7_capture(3);g.command(1);
    const log=contend(98316,4096,173);
    a.deepEqual(log.sort((a,b)=>a-b),Array.from({length:8192},(_,i)=>i));
    const s=finish(image);
    a(s.wait>0&&s.beats===8192&&s.reads===2048&&s.writes===4096);
    a.equal(x.read(M+98316),8192);a.equal(d.status().dma,1);
    g.command(2);a.equal(d.status().dma,1);
    for(let j=0;j<2;j++){
      x.wait(j);const c=x.completion(j);a.equal(c.tag,49+j);a.equal(c.error,0);
      a.deepEqual(x.download(M+131072+32768*j,8192).words,inputs);
    }
    a.equal(d.status().dma,0);
    a.deepEqual(new Int32Array(x.download(M+32768,16384).words.buffer),R.matrix(bytes));
    console.log('PASS',name,'four waves, 2x32 KiB DMA and 8192 atomics,',s.cycles,'clocks,',s.wait,'denied grants');
  }
  g.program(text('site/panels.g7'));g.command(1);
  for(let j=0;j<800;j++)x.step();
  a(g.read(4)&1);g.power();a.equal(g.read(4),0);a.equal(g.read(5),0);
  a.equal(execute('MM v3,s0,s0,128',{allowFault:true}).stats.fault,6);
  a.equal(execute('TRAP',{allowFault:true}).stats.fault,7);
  a.equal(execute('END').stats.cycles,2);
  console.log('PASS reset during active matrix work, invalidated descriptors and clean subsequent dispatch');
}
