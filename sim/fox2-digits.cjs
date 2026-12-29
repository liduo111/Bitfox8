// Independent scalar inference. Pixel input goes in through the six KEY
// bits. No JS writes to simulated memory, task state or class scores.
const {F,B,host,start,read,assert}=require('./fox2-helper.cjs');
const Inspect=require('../site/fox2-inspect.js');
const fs=require('node:fs');
const model=require('../experiments/digits/model.json');
const split=fs.readFileSync('experiments/digits/test.bin');
const source=read('site/digits.fox2');
const stress=process.argv.includes('--stress'),write=process.argv.includes('--write');
const totals={};
assert.equal(model.weights.length,1776);
assert.equal(model.bias.length,34);
assert(model.weights.every(x=>Number.isInteger(x)&&x>=-128&&x<128));
assert.equal(split.length,2000*64);
assert(split.every(x=>x<64));

function reference(x){
  const {weights:w,bias:b,shift}=model;
  const dot=(v,j,s)=>v.reduce((a,x,i)=>a+x*w[j+i],s);
  if(!x.some(Boolean))return {hidden:Array(24).fill(0),scores:Array(10).fill(0),prediction:10};
  const hidden=Array.from({length:24},(_,i)=>
    Math.min(127,Math.max(0,Math.floor(dot(x,i*64,b[i])/2**shift+.5))));
  const scores=Array.from({length:10},(_,i)=>dot(hidden,1536+i*24,b[24+i]));
  return {hidden,scores,prediction:scores.indexOf(Math.max(...scores))};
}

const d=host();
function load(options){
  const build=F.compile(source,options);
  const bytes=B.pack(build);
  assert.deepEqual(B.pack(B.assemble(build.asm)),bytes);
  return {build,view:Inspect.attach(d,build),bytes};
}
function check({build,view},x,{external=true,profile=false}={}){
  const {trace,pkg}=start(d,build),cpu=profile?trace:d;
  let s=cpu.run({edges:external?32:0});
  assert.equal(s.rc,1);
  assert.equal(view.first('external'),external?32:0);
  if(external){
    for(let i=0;i<64;i++){
      s=cpu.run({edges:x[i]});
      assert.equal(s.rc,1);
      assert.equal(view.first('received'),i+1);
    }
  }
  s=cpu.run();
  assert.equal(s.rc,2);
  assert.deepEqual(view.get('pixels'),Array.from(x));
  const expected=reference(x);
  assert.equal(view.first('prediction'),expected.prediction);
  assert.deepEqual(view.get('hidden'),expected.hidden);
  assert.deepEqual(view.get('scores'),expected.scores);
  const q=view.snapshot().scheduler;
  assert.equal(q.ticks,external?65:1);
  assert.equal(q.completed,2);
  assert.deepEqual(q.tasks.map(t=>t.steps),external?[65,2]:[1,1]);
  if(!profile)return expected.prediction;
  assert.deepEqual(view.get('weights'),model.weights);
  assert.deepEqual(view.get('bias'),model.bias);
  const {dot8,mac,stackPeak,spills,cyclesReads}=trace.profile;
  const elapsed=view.first('elapsed');
  if(expected.prediction!==10){
    assert.equal(cyclesReads.length,2);
    assert.equal(elapsed,cyclesReads[1].cycle-cyclesReads[0].cycle-1);
    if(build.vector)assert.equal(dot8,444);
    else assert.equal(dot8,0);
  }else assert.equal(elapsed,0);
  return {prediction:expected.prediction,cycles:s.cycles,retired:s.retired,stalls:s.stalls,elapsed,
    crc:pkg.crc,codeBytes:pkg.words.byteLength,stackPeak,spills,dot8,mac};
}
const fast=load({});
const cart='generated/fox2-digits.bfx2';
if(write)fs.writeFileSync(cart,fast.bytes);
assert.deepEqual(fs.readFileSync(cart),Buffer.from(fast.bytes));
for(const [name,mode] of Object.entries({fast:{},compact:{compact:true},scalar:{vector:false},plain:{optimize:false}})){
  const f=name==='fast'?fast:load(mode);
  const p=totals[name]=check(f,model.examples[7],{profile:true});
  assert.equal(p.prediction,7);
  assert.equal(check(f,model.examples[7],{external:false}),7);
  console.log('PASS',name,'class 7, kernel',p.elapsed,'total',p.cycles,'DOT8',p.dot8,'code',p.codeBytes);
}
assert(totals.fast.elapsed<totals.scalar.elapsed);
totals.default=check(fast,model.examples[7],{external:false,profile:true});
assert.equal(check(fast,Array(64).fill(0)),10);
for(let i=0;i<10;i++)assert.equal(check(fast,model.examples[i]),i);
for(const x of [Array(64).fill(63),Array.from({length:64},(_,k)=>k),Array.from({length:64},(_,k)=>63-k)])
  check(fast,x);
console.log('PASS 10 templates, blank sentinel, uniform white, both KEY ramps, both input modes');

const counts=Array.from({length:10},()=>Array(10).fill(0));
let checked=0,correct=0;
for(let i=0;i<2000;i++){
  const input=split.subarray(i*64,i*64+64);
  const target=Math.floor(i/200);
  const test=stress||i%100===0;
  const pred=test?check(fast,input):reference(input).prediction;
  checked+=+test;
  counts[target][pred]++;
  if(target===pred)correct++;
}
assert.deepEqual(counts,model.confusion);
totals.validation={correct,count:2000,confusion:counts};
const file='generated/fox2-digits.json',output=JSON.stringify(totals,null,2)+'\n';
if(write)fs.writeFileSync(file,output);
assert.equal(read(file),output);
console.log('PASS',correct+'/2000 held-out synthetic digits,',checked,'images through B32 KEY input, all 24 hidden values and 10 scores per image checked');
