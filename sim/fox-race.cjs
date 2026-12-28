// Replay the same autonomous race via reset ROM, original bank 6, compiled
// upload and the unoptimized image. State, sound and the masked display
// come from v6.1.0. sim/hud-diff.cjs isolates the speed digit correction.
// All digests cover 476 updates, not selected frames.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const P=require('../site/program.js'),M=require('../site/machine.js'),{compile}=require('../site/fox.js');
const model=new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'));
const source=fs.readFileSync('site/ridge.fox','utf8');
const opt=compile(source),debug=compile(source,{optimize:false});
const legacy=M.assemble(fs.readFileSync('site/ridge.asm','utf8'));
const pkg=P.unpack(fs.readFileSync('generated/ridge65.bfx'));
const map=JSON.parse(fs.readFileSync('generated/ridge65.map.json','utf8'));
const asm=fs.readFileSync('generated/ridge65.asm','utf8').trim();
assert.deepEqual(opt.words,pkg.words);assert.equal(asm,opt.asm);
assert.deepEqual(map,{crc:pkg.crc,layout:opt.layout,listing:opt.listing});
assert(debug.words.length>256);assert(opt.words.length<legacy.words.length);
const actual=Array.from(fs.readFileSync('rtl/ridge65.mem','utf8').trim().split(/\s+/),s=>parseInt(s,16));
assert.deepEqual([...pkg.words],actual.slice(0,pkg.words.length));
const baseline={
  state:'7033a2af1b856ca27815c120c80b0573cca1af677f106952463f3807f9021813',
  pixels:'587f4f97dd7c940438e84d7ca79c364925ca2c42337a35dbb1973c3cd0934f64',
  v61masked:'670cfb1a1da499e1fe4c6ce802c3438723a67df6c8e6858c3336d4486d9b8c2a',
  sound:'bf056b6f286fab067543007d8df8dbf63231445df9c1cc1b5a87b1cc1992c0cc'
};
const video=process.argv.includes('--video');
const sha=()=>crypto.createHash('sha256');
function create(mode,build){
  const w=new WebAssembly.Instance(model).exports,d=P.attach(w),m=new Uint32Array(w.memory.buffer,w.state(),32);
  const pixels=Buffer.from(w.memory.buffer,w.v6_image(),614400);
  w.scan_mode(1);w.power();
  assert.equal(d.cpu().mode,1);
  let load;
  if(mode===0)d.select(0);
  if(mode===2)load=d.load(P.image(build.words));
  d.launch();
  return {w,d,m,mode,build,load,pixels,ram:d.ram};
}
const classic=create(0,legacy),boot=create(1,opt),loaded=create(2,opt),unoptimized=create(2,debug);
const cases={classic,boot,loaded,unoptimized};
const results={};
for(const [name,c] of Object.entries(cases)){
  c.stats=results[name]={words:c.build.words.length,upload:c.load?.clocks||0,
    instructions:0,clocks:0,local:0,wait:0,reads:0,writes:0,peak:0};
}
const regs=sha(),pixels=sha(),sound=sha(),historic=sha();
let highest=0;
for(let frame=1;frame<=476;frame++){
  let audio;
  for(const [name,c] of Object.entries(cases)){
    const {w,d,m,mode,ram,stats}=c;
    let v;
    if(video&&c!==unoptimized){
      assert.equal(w.step(0,0,0),1,name+' update '+frame);
      v=d.cpu();
      const pcm=Buffer.from(w.memory.buffer,w.motor_pcm(800),1600);
      if(c===classic){
        pixels.update(c.pixels);sound.update(pcm);audio=pcm;
        if(ram[7]===9){
          const masked=Buffer.from(c.pixels);
          for(let y=64;y<78;y++)masked.fill(0,2*(640*y+480),2*(640*y+528));
          historic.update(masked);
        }else historic.update(c.pixels);
      }else{
        assert(c.pixels.equals(classic.pixels),name+' RGB565 frame '+frame);
        assert(pcm.equals(audio),name+' signed PCM frame '+frame);
      }
    }else{
      v=d.run();assert.equal(v.rc,1);
    }
    assert.equal(v.mode,mode);assert.equal(v.extended,+(mode!==0));
    assert.equal(v.cart,6);assert.equal(v.fault,0);
    assert.equal(v.clocks,v.instructions+v.wait);
    assert.equal(v.wait,2*(m[24]+m[25]));
    assert.equal(ram[14],+(frame===476));
    if(c===classic)regs.update(ram.subarray(0,19));
    else assert.deepEqual(ram.subarray(0,19),classic.ram.subarray(0,19),name+' update '+frame);
    const trace=new Uint32Array(w.memory.buffer,w.trace(),64);
    for(let j=0;j<Math.min(64,v.instructions);j++){
      const item=trace[(m[7]-1-j)&63],pc=(item>>>16)&4095;
      if(c===unoptimized)highest=Math.max(pc,highest);
      assert.equal(item>>>28,[6,7,14][mode]);assert.equal(item&65535,c.build.words[pc]);
    }
    for(const key of ['instructions','clocks','local','wait'])stats[key]+=v[key];
    stats.reads+=m[24];stats.writes+=m[25];stats.peak=Math.max(stats.peak,v.clocks);
  }
}
assert(highest>=256);
assert.equal(regs.digest('hex'),baseline.state);
if(video){
  assert.equal(pixels.digest('hex'),baseline.pixels);
  assert.equal(historic.digest('hex'),baseline.v61masked);
  assert.equal(sound.digest('hex'),baseline.sound);
  console.log('PASS classic, boot and loaded on V6.5. 146227200 RGB565 pixels and 380800 PCM samples each, no differences');
  console.log('PASS v6.1.0 reference after excluding only the 270 km/h digits on 16 updates');
}
assert.deepEqual({...results.loaded,upload:0},results.boot);
assert.equal(results.classic.clocks,86830);
assert(results.boot.clocks<50000&&results.boot.instructions<results.classic.instructions);
assert(results.boot.clocks<results.unoptimized.clocks);
for(const [name,r] of Object.entries(results))console.log(name,JSON.stringify(r));
console.log('PASS state, ROM, source map, trace identity, 476 updates, 8 passes and 3 HP. Highest observed unoptimized PC $'+highest.toString(16));
const stats=JSON.stringify({updates:476,crc:pkg.crc,...results})+'\n';
if(process.argv.includes('--write'))fs.writeFileSync('generated/fox-stats.json',stats);
else assert.equal(fs.readFileSync('generated/fox-stats.json','utf8').replace(/\r/g,''),stats,'stale measured stats');

// Replay arbitrary manual sequences, including simultaneous keys, side
// impacts, brake timeout, boost and restart. Every input is a pin sample.
let seed=98653;
const rnd=()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>16;
let checks=0;
for(let lap=0;lap<12;lap++){
  const games=[create(0,legacy),create(1,opt),create(2,opt),create(2,debug)];
  let held=0;
  for(let i=0;i<1201;i++){
    const old=held;
    if(i===1||i>1&&i%7===0)held=lap===0?32:lap===1?1:lap===2?16:((rnd()&3)|(rnd()&48));
    const edges=held&~old;
    for(const c of games){
      const v=c.d.run({held,edges});
      assert.equal(v.rc,1);
      assert.deepEqual(c.ram.slice(0,19),games[0].ram.slice(0,19),'lap '+lap+' update '+i);
    }
    checks++;
    if(games[0].ram[14])break;
  }
  assert(games[0].ram[14]);
  if(!lap)assert.equal(games[0].ram[15],40);
  if(lap===1)assert.equal(games[0].ram[13],0);
  for(const c of games){
    assert.equal(c.d.run({edges:4}).rc,1);
    assert.equal(c.ram[13],3);assert.equal(c.ram[5],0);
    assert.equal(c.d.run({edges:8}).cart,3);
  }
}
console.log('PASS',checks,'additional updates per configuration, 12 manual sessions, retry and return');
const tune=compile(source.replace('BOOST_SPEED = 10','BOOST_SPEED = 12'));
assert.notDeepEqual(tune.words,opt.words);
const racer=create(2,tune);
let peak=0,finish=0;
for(let i=1;i<=1200;i++){
  assert.equal(racer.d.run().rc,1);peak=Math.max(peak,racer.ram[7]);
  if(racer.ram[14]){finish=i;break}
}
assert.deepEqual([peak,finish,racer.ram[14],racer.ram[13]],[12,426,1,3]);
console.log('Custom BOOST_SPEED=12, peak',peak*30,'km/h, finish',finish,'updates, result',racer.ram[14],'HP',racer.ram[13]);
