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
const {traced,finish}=require('./q8-pin-dump.cjs')(m,out);
const d=H.attach(traced);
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
const {clocks,dots,interrupts,posts}=finish({harts,mask:(1<<wide)-1});
console.log(name,clocks,'samples,',dots,'SIMD,',posts,'IPI,',interrupts,'IRQ edges');
