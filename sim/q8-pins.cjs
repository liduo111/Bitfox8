// Export complete transactions from the public Wasm port layout for
// four-state RTL replay. Unqualified buses may legitimately carry X.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const Pins=require('../site/m76-pins.js'),H=require('../site/q8-host.js'),R=require('../site/q8-runs.js');
const F=require('../site/fox4.js'),model=require('../experiments/digits/model.json');
const read=task=>F.compile(fs.readFileSync('site/'+R.programs[task]+'.fox4','utf8'));
const wide=Number(process.argv[2]),out='generated/q8-pins';
const harts=Number(process.argv[3]||4);
assert(Number.isInteger(harts)&&harts>=1&&harts<=4&&(harts===4||wide===harts));
const name=harts===4?R.profiles[wide]:'q8-h'+harts;
const m=Pins.open(fs.readFileSync('generated/'+name+'.wasm'));
const {p,all,fields}=m,bytes=all.byteLength;
const every='cfg_error published uploading busy done received checksum error team pending barrier dot_issue vec_load vec_busy valid halted commit reg_we irq_take show scene_we fault elapsed pc cycles retired stalls redirects access io_ready io_reply accepted l1_hit l2_hit ready reading writing locked merged rmw returning'.split(' ');
const care=new Uint32Array(all.length),frame=Buffer.alloc(2*bytes);
function select(key,offset=0,bits=fields[key][1]){
  assert(fields[key][2]&&offset+bits<=fields[key][1]);
  let pos=fields[key][0]*32+offset;
  while(bits>0){
    const k=Math.min(bits,32-(pos&31));
    care[pos>>>5]|=(0xffffffff>>>(32-k))<<(pos&31);
    pos+=k;bits-=k;
  }
}
for(const key of every)select(key);
const common=care.slice(),fd=fs.openSync(out+'.bin','w');
let clocks=0,interrupts=0,dots=0,posts=0;
function step(){
  m.step();clocks++;
  if(p.reset)care.fill(0);
  else{
    care.set(common);
    if(p.io_reply)select('io_value');
    for(let i=0;i<4;i++){
      const bit=1<<i;
      if(p.valid&bit)select('insn',i*32,32);
      if(p.reg_we&bit){select('reg_data',i*32,32);select('reg_dst',4*i,4)}
      if(p.scene_we&bit){select('scene_addr',8*i,8);select('scene_data',8*i,8)}
      if(p.access&bit){
        select('action',i*2,2);select('word_addr',i*16,16);select('mask',i*4,4);
        const type=(p.action>>>(2*i))&3;
        if(type)select('payload',i*32,32);
        if(type!==1&&(p.ready&bit))select('response',i*32,32);
      }
    }
    dots+=+(!!p.dot_issue);posts+=+(!!p.pending);interrupts+=+(!!p.irq_take);
  }
  // $fread packs the first byte at the high end.
  Buffer.from(care.buffer).copy(frame);Buffer.from(all.buffer,all.byteOffset,bytes).copy(frame,bytes);
  frame.subarray(0,bytes).reverse();frame.subarray(bytes).reverse();
  fs.writeSync(fd,frame);
}
function reset(){
  m.clear();p.reset=1;for(let i=0;i<4;i++)step();p.reset=0;
}
const d=H.attach({...m,step,reset});
// Initialize all padding in the two host line readbacks. The upper two
// words in the single-image hidden layer are outside the tensor.
d.reset();d.upload(0,new Uint32Array(64).fill(0xffa551df));
d.upload(131136,new Uint32Array(8).fill(0x5a39cffe));
for(const task of ['team','latency','digits'])
  R.execute(d,R.fixture(task,{model,count:4}),read(task),harts);
d.reset();d.load(F.isa.assemble(`
  LI r1, handler
  CSRW r1,VECTOR
  MOVI r1, 2
  CSRW r1,TIMER
  EI
  NOP
  NOP
  DI
  HLT
handler:
  CSRR r2, CAUSE
  IRET
`));d.run(harts);
d.reset();d.load(F.isa.assemble('CSRR r1, HART\nBNE r1, zero, other\nBAR 11\nHLT\nother:\nBAR 12\nHLT'));
if(harts>1)assert.equal(d.run(harts,{allowError:true}).error,2);
if(harts<4){
  d.reset();d.load(F.isa.assemble('LI r1,1\nSEND r1\nWAIT\nHLT'));
  d.command(4,harts+1,true);d.run(1);
}
fs.closeSync(fd);
assert(interrupts&&posts&&dots);
fs.writeFileSync(out+'.json',JSON.stringify({fields,width:bytes*8,clocks,harts,mask:(1<<wide)-1}));
console.log(name,clocks,'samples,',dots,'SIMD,',posts,'IPI,',interrupts,'IRQ edges');
