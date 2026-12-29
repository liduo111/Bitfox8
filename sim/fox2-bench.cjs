// Compare complete programs using only BFX2 uploads. No feature, result or
// controller is injected into any B32 implementation.
const fs=require('node:fs'),path=require('node:path');
const {B,F,Prof,host,start,read,assert}=require('./fox2-helper.cjs');
const variants=require('../site/fox2-programs.js');
const D=require('../site/driver.js'),model=require('../experiments/driver/driver.json');
const video=process.argv.includes('--video'),write=process.argv.includes('--write');
const all=write||video||process.argv.includes('--all');
const pos=process.argv.indexOf('--capture'),capture=pos>0?process.argv[pos+1]:null;
if(pos>0&&(!capture||!video))throw Error('Use --video --capture <empty directory>');
const open=name=>capture?fs.openSync(path.join(capture,name),'wx'):null;
const rgb=open('race.rgb565'),pcm=open('motor.s16'),frames=[];
const statsPath='generated/fox2-stats.json',results={ridge:{},matrix:{}};
const controls={'ridge.b32':read('site/ridge.b32')};
for(const file of ['network.inc','matrix-mac.b32','matrix-dot8.b32','matrix-tiled.b32'])
  controls[file]=read('experiments/fox2/'+file);
const modes=all?variants.modes:['hand','tuned','fast'];

function build(name,mode){
  const opts=variants.options[mode];
  const src=opts?read('site/'+name+'.fox2'):variants.assembly(name,mode,controls);
  const f=opts?F.compile(src,opts):B.assemble(src);
  const bytes=Buffer.from(B.pack(f));
  if(opts)assert.deepEqual(Buffer.from(B.pack(B.assemble(f.asm))),bytes);
  if(mode==='fast'){
    const file='generated/fox2-'+name+'.bfx2';
    if(write)fs.writeFileSync(file,bytes);
    assert.deepEqual(fs.readFileSync(file),bytes);
  }
  const {d,trace,pkg}=start(host(),f);
  return {name,mode,d,trace,f,pkg,first:0,kernel:0,min:Infinity,max:0};
}
function timing(p,expected){
  const samples=p.trace.profile.cyclesReads;
  assert.equal(samples.length,2);
  const [a,b]=samples;
  assert.equal(a.value+1,a.cycle);
  assert.equal(b.value+1,b.cycle);
  const elapsed=b.cycle-a.cycle-1;
  assert.equal(elapsed,expected,p.mode+' timer mismatch');
  p.kernel+=elapsed;p.min=Math.min(p.min,elapsed);p.max=Math.max(p.max,elapsed);
  samples.length=0;
}
function finish(p){
  const {name,mode,d,f,pkg,trace,kernel,min,max,first}=p;
  const {cycles,retired,stalls,redirects}=d.status();
  const {hotLines,cyclesReads,...prof}=trace.report();
  assert.equal(prof.retired,retired);assert.equal(cyclesReads.length,0);
  if(f.stackBytes!=null)assert(prof.stackPeak<=f.stackBytes);
  const record={codeBytes:pkg.words.byteLength,crc:pkg.crc,first,kernel,min,max,cycles,stalls,redirects,...prof};
  results[name][mode]=record;
  console.log(name,mode,'kernel',name==='ridge'?(kernel/475).toFixed(2):kernel,
    'total',cycles,'bytes',record.codeBytes,'retired',retired,'stalls',stalls,'loads',record.loads,
    'stack',record.stackPeak,'spills',record.spills,'reloads',record.reloads,'DOT8',record.dot8);
  return record;
}

const refs=read('experiments/driver/driver.mem').trim().split(/\s+/).map(s=>parseInt(s,16));
const weights=D.pack(model),racers=modes.map(mode=>build('ridge',mode));
let gpuClocks=0,winner;
for(let frame=0;frame<=475;frame++){
  const base=racers[0].d.scene;
  const features=frame?D.features(base):null;
  const expected=frame?D.kernel(model,features):null;
  const pad=frame?D.action(expected.logits).level:0;
  if(frame)assert.equal(pad,refs[frame-1]>>>26);
  let pixels,samples,draw;
  for(const p of racers){
    const {d,mode,trace}=p;
    const prev=d.status().cycles;
    const s=trace.run(),r=d.scene;
    assert.equal(s.rc,1,mode+' update '+(frame+1)+' '+s.reason+' at '+s.pc);
    if(frame===0){
      p.first=s.cycles;
      for(let i=0;i<272;i+=4)assert.equal(d.peek(i+256),weights.getUint32(i,true));
    }
    const mem=Buffer.alloc(568);
    for(let i=0;i<40;i+=4)mem.writeUInt32LE(d.peek(i),i);
    for(let i=528;i<568;i+=4)mem.writeUInt32LE(d.peek(i),i);
    assert.deepEqual([...r],[...base],mode+' scene @ '+frame);
    assert.deepEqual([...mem.subarray(0,19)],[...base.subarray(0,19)]);
    if(frame){
      assert.deepEqual(Array.from(mem.slice(528,536),n=>n<<24>>24),features);
      assert.deepEqual([...mem.slice(536,552)],expected.hidden);
      assert.deepEqual([552,556,560,564].map(a=>mem.readInt32LE(a)),expected.logits);
      assert.equal(d.peek(32),pad);
      assert.equal(((pad<<26)|(r[13]<<24)|(r[5]<<20)|(r[7]<<16)|(r[2]<<8)|r[3])>>>0,refs[frame-1]);
      timing(p,d.peek(36));
    }
    assert.equal(r[14],+(frame===475));assert.equal(r[13],3);
    if(video){
      const img=d.draw(),voice=d.pcm();
      const raw=Buffer.from(img.buffer,img.byteOffset,img.byteLength);
      const audio=Buffer.from(voice.buffer,voice.byteOffset,voice.byteLength);
      if(!pixels){pixels=raw;samples=audio;draw=d.gpu[0];gpuClocks+=draw}
      assert(raw.equals(pixels),mode+' pixels @ '+frame);
      assert(audio.equals(samples),mode+' motor @ '+frame);
      assert.equal(d.gpu[0],draw);
      if(capture&&mode==='fast'){
        fs.writeSync(rgb,raw);fs.writeSync(pcm,audio);
        const row={update:frame+1,proposal:pad,features,hidden:expected?.hidden,logits:expected?.logits,
          hp:r[13],rank:9-r[5],cpu:s.cycles-prev,total:s.cycles,gpu:draw};
        row.costs=Object.fromEntries(racers.map(p=>[p.mode,p.d.peek(36)]));
        frames.push(row);
      }
    }
  }
  if(base[5]===8&&!winner)winner=frame+1;
}
assert.equal(winner,440);
for(const p of racers)finish(p);
const race=results.ridge;
const original=JSON.parse(read('generated/b32-stats.json')).dot;
assert.equal(race.hand.crc,original.crc);assert.equal(race.hand.kernel,original.decisions);
assert.equal(race.hand.cycles,original.total);assert.equal(race.fast.dot8,475*48);
assert.equal(race.fast.spills,0);assert.equal(race.fast.reloads,0);
assert(race.fast.kernel<race.hand.kernel&&race.fast.kernel<=race.tuned.kernel*1.05);
if(all)assert.equal(race.scalar.mac,475*192);
console.log('PASS',modes.length,'B32 racers, all 475 features, hidden layers, signed scores and actions, 476 updates, P1 at 440, HP 3');
if(video){
  assert.equal(gpuClocks,21084512);
  console.log('PASS each mode matches 29,245,440 RGB565 pixels and 380,800 PCM samples,',gpuClocks,'GPU clocks');
}
if(capture){
  fs.closeSync(rgb);fs.closeSync(pcm);
  fs.writeFileSync(path.join(capture,'frames.json'),JSON.stringify(frames));
}

// Exercise branches that a perfect autonomous run cannot cover. Compare
// every scene byte and every inference even while player input overrides it.
let checks=0,crashes=0,timeouts=0;
for(const input of [()=>1,()=>2,()=>32,i=>([17,18,0,32,16,0,0,1,2,0])[Math.floor(i/8)%10]]){
  for(const {d,f} of racers){d.power();start(d,f)}
  for(let i=0;i<=1200;i++){
    const held=input(i),base=racers[0].d;
    for(const {d,mode} of racers){
      assert.equal(d.run({held}).rc,1);
      assert.deepEqual(d.scene,base.scene,mode+' manual input '+held+' at '+i);
      assert.equal(d.peek(32),base.peek(32));
      for(let j=528;j<568;j+=4)assert.equal(d.peek(j),base.peek(j));
    }
    checks++;
    if(base.scene[14]){
      if(!base.scene[13])crashes++;
      if(base.scene[15]===40)timeouts++;
      for(const {d} of racers)assert.equal(d.run().rc,2);
      break;
    }
    assert(i<1200);
  }
}
assert(crashes>=2&&timeouts>=1);
console.log('PASS four input replays,',checks,'updates across',modes.length,'implementations,',crashes,'crashes,',timeouts,'timeouts');

// BigInt oracle, standard mathematical column order. Both machine inputs
// are checked independently of each output and of the program's own timer.
let seed=13n;
function next(){
  seed=(1664525n*seed+1013904223n)&0xffffffffn;
  return Number(BigInt.asIntN(8,seed>>24n));
}
const a=Array.from({length:1024},next),bt=Array.from({length:1024},next);
const b=bt.map((_,i)=>bt[i%32*32+(i>>>5)]);
const c=a.map((_,i)=>{
  let sum=0;
  for(let k=0;k<32;k++)sum+=a[(i>>>5)*32+k]*b[k*32+i%32];
  return sum;
});
assert.deepEqual(c.slice(0,4),[43890,-80103,21791,-11530]);
for(const mode of modes){
  const p=build('matrix',mode),{d,trace}=p;
  const state=trace.run();
  assert.equal(state.rc,2,mode+' '+state.reason);
  assert.deepEqual(Prof.read(d,{addr:4096,type:'i8',size:1,count:2048}).data,[...a,...bt]);
  for(let i=0;i<1024;i++)assert.equal(d.peek(i*4)|0,c[i],mode+' C['+i+']');
  timing(p,variants.options[mode]?d.peek(6144):d.regs[12]);
  finish(p);
}
const matrix=results.matrix;
assert.equal(matrix.hand.crc,0x80d5);assert.equal(matrix.hand.kernel,87171);
assert.equal(matrix.fast.dot8,8192);assert.equal(matrix.fast.spills,0);assert.equal(matrix.fast.reloads,0);
assert(matrix.fast.kernel<matrix.hand.kernel&&matrix.fast.kernel<=matrix.tuned.kernel*1.05);
if(all){
  assert.equal(matrix.handScalar.crc,0xe599);assert.equal(matrix.handScalar.kernel,332931);
  assert.equal(matrix.scalar.mac,32768);
}
console.log('PASS',modes.length,'matrix programs, 2048 signed inputs, 1024 full results, fixed seed 13, all timer windows match the retirement trace');
if(write)fs.writeFileSync(statsPath,JSON.stringify(results,null,2)+'\n');
const expected=JSON.parse(read(statsPath));
for(const name of ['ridge','matrix'])for(const mode of modes)
  assert.deepEqual(results[name][mode],expected[name][mode],name+' '+mode+' changed');
