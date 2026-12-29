// Same 475 inputs, hidden values, scores and actions. All four racers
// compute their own features, decisions and game state on RTL CPUs.
// JavaScript only provides an independent oracle and observes retirement.
const fs=require('node:fs'),assert=require('node:assert/strict');
const B=require('../site/b32.js'),H=require('../site/b32-host.js'),P=require('../site/program.js');
const D=require('../site/driver.js'),model=require('../experiments/driver/driver.json');
const make=require('../experiments/b32/byte-kernels.cjs');
const wasm=new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'));
const chip=()=>new WebAssembly.Instance(wasm).exports;
const source=fs.readFileSync('site/ridge.b32','utf8');
const refs=fs.readFileSync('experiments/driver/driver.mem','utf8').trim().split(/\s+/).map(v=>parseInt(v,16));
const video=process.argv.includes('--video'),save=process.argv.includes('--write');
const at=process.argv.indexOf('--capture');
const dir=at>=0?process.argv[at+1]:null,frames=[];
if(at>=0&&(!dir||!video))throw Error('Use --video --capture <empty folder>');
const open=n=>dir?fs.openSync(require('node:path').join(dir,n),'wx'):null;
const output=open('race.rgb565'),motor=open('motor.s16'),timeline=open('frames.json');
const file='generated/b32-stats.json';
const sampled=save||video||process.argv.includes('--baseline');
const results=sampled?{}:JSON.parse(fs.readFileSync(file,'utf8'));
const card=mode=>source.replace('USE_DOT, 1','USE_DOT, '+mode);
const players=[];
for(const [name,mode] of [['scalar',0],['dot',1]]){
  const asm=B.assemble(card(mode)),pkg=B.image(asm),d=H.attach(chip());d.power();
  d.load(B.unpack(B.pack(pkg)));d.launch();
  if(mode){
    if(save)fs.writeFileSync('generated/ridge32.bfx2',B.pack(pkg));
    assert.deepEqual(fs.readFileSync('generated/ridge32.bfx2'),Buffer.from(B.pack(pkg)));
  }
  players.push({name,mode,d,pkg,r:d.scene,asm});
}
if(sampled)for(const name of ['stream','fixed']){
  const w=chip(),d=P.attach(w),{pkg,build}=make(name);
  assert.equal(pkg.crc,name==='stream'?0x396d:0xeeb7);
  w.power();d.load(pkg);d.launch();
  players.push({name,d,pkg,r:d.ram,stop:build.symbols.get('RETURN_TO_GAME')});
}
const packed=D.pack(model);
for(const p of players){
  p.stats=results[p.name]={words:p.pkg.words.length,bytes:p.pkg.words.byteLength,crc:p.pkg.crc,
    total:0,first:0,retired:0,stalls:0,decisions:0,min:Infinity,max:0};
}
let pilot,refChip,pixels,audio,level=0,pixelCount=0,gpuCycles=0;
if(video){
  // Reuse the shipping game, switching AUTO off so the original V6.1
  // recorded pad trace can run independently of the B32 gameplay code.
  refChip=chip();refChip.scan_mode(1);refChip.power();pilot=P.attach(refChip);
  const words=P.unpack(fs.readFileSync('generated/ridge65.bfx')).words;
  pilot.load(P.image(Uint16Array.from(words,n=>n===0x02f1?0x0100:n)));pilot.launch();
  pixels=Buffer.from(refChip.memory.buffer,refChip.v6_preview(),122880);
}
let p1=0;
for(let frame=0;frame<=475;frame++){
  const base=players[0].r;
  const x=frame?D.features(base):null,expected=x?D.kernel(model,x):null;
  const pad=frame?D.action(expected.logits).level:0;
  if(frame){
    assert(x.every(n=>n>=-128&&n<=127));
    assert.equal(pad,refs[frame-1]>>>26);
  }
  if(video){
    assert.equal(refChip.step(pad&~level,pad,0),1);level=pad;
    audio=Buffer.from(refChip.memory.buffer,refChip.motor_pcm(800),1600);
  }
  for(const p of players){
    const {name,d,r,stats:s}=p;
    let elapsed=0;
    if(p.mode!==undefined){
      const v=d.run();assert.equal(v.rc,1,name+' @'+frame+' '+v.reason+' '+v.pc);
      if(!frame){
        for(let i=0;i<packed.byteLength;i+=4)assert.equal(d.peek(256+i),packed.getUint32(i,true));
        assert.equal(d.peek(24),p.mode);
      }
      const clocks=v.cycles-s.total;
      s.total=v.cycles;s.retired=v.retired;s.stalls=v.stalls;
      const mem=Buffer.alloc(568);
      for(let i=0;i<40;i+=4)mem.writeUInt32LE(d.peek(i),i);
      assert.deepEqual([...mem.slice(0,19)],[...r.slice(0,19)]);
      if(frame){
        for(let i=528;i<568;i+=4)mem.writeUInt32LE(d.peek(i),i);
        assert.deepEqual(Array.from(mem.slice(528,536),n=>n<<24>>24),x);
        assert.deepEqual([...mem.slice(536,552)],expected.hidden);
        assert.deepEqual([0,4,8,12].map(i=>mem.readInt32LE(552+i)),expected.logits);
        assert.equal(d.peek(32),pad);
        elapsed=d.peek(36);
      }
      if(video){
        const img=d.draw();
        const raw=Buffer.from(img.buffer,img.byteOffset,img.byteLength);
        assert(raw.equals(pixels),name+' RGB565 update '+(frame+1));
        const voice=d.pcm(),sound=Buffer.from(voice.buffer,voice.byteOffset,voice.byteLength);
        assert(sound.equals(audio),name+' PCM update '+(frame+1));
        assert.equal(d.gpu[0],new Uint32Array(refChip.memory.buffer,refChip.v6_stats(),32)[0]);
        if(p.mode===1){gpuCycles+=d.gpu[0];pixelCount+=img.length}
        if(dir&&p.mode===1){
          fs.writeSync(output,raw);fs.writeSync(motor,sound);
          frames.push({frame:frame+1,clocks,total:v.cycles,gpu:d.gpu[0],decision:elapsed,scalar:players[0].d.peek(36),
            pad,logits:expected?[0,4,8,12].map(i=>mem.readInt32LE(552+i)):null,
            features:x,hidden:[...mem.subarray(536,552)],rank:9-r[5],hp:r[13]});
        }
      }
    }else{
      if(frame){
        const perf=d.run({stop:p.stop});assert.equal(perf.rc,4);elapsed=perf.clocks;
      }
      const v=d.run({start:!frame});assert.equal(v.rc,1);
      s.total+=v.clocks;s.retired+=v.instructions;s.stalls+=v.wait;
      if(frame){
        const bytes=Buffer.from(r.subarray(80,96));
        assert.deepEqual([...r.slice(64,80)],expected.hidden);
        assert.deepEqual([0,4,8,12].map(i=>bytes.readInt32LE(i)),expected.logits);
        assert.equal((r[47]&3)|((r[47]&4)<<2),pad);
      }
    }
    if(!frame)s.first=s.total;
    else{
      assert(elapsed>0);s.decisions+=elapsed;
      s.min=Math.min(s.min,elapsed);s.max=Math.max(s.max,elapsed);
      assert.equal(((pad<<26)|(r[13]<<24)|(r[5]<<20)|(r[7]<<16)|(r[2]<<8)|r[3])>>>0,refs[frame-1]);
    }
    assert.deepEqual([...r.slice(0,19)],[...base.slice(0,19)],name+' update '+(frame+1));
    if(video)assert.deepEqual([...r.slice(0,19)],[...pilot.ram.slice(0,19)],'original update '+(frame+1));
    assert.equal(r[14],+(frame===475));assert.equal(r[13],3);
  }
  if(!p1&&base[5]===8)p1=frame+1;
}
assert.equal(p1,440);assert.equal(refs.length,475);
for(const name of ['stream','fixed','scalar','dot']){
  const s=results[name];console.log(name,JSON.stringify(s),'mean decision',(s.decisions/475).toFixed(2));
}
assert(results.dot.decisions<results.scalar.decisions);
assert(results.scalar.decisions<results.fixed.decisions);
assert(results.dot.max<600);
if(save)fs.writeFileSync(file,JSON.stringify(results)+'\n');
assert.deepEqual(results,JSON.parse(fs.readFileSync(file,'utf8')));
console.log('PASS',players.length,'RTL CPU paths, 475 decisions, 91,200 logical signed MACs each, P1 at 440, 476 updates and 3 HP');
if(video){
  assert.equal(gpuCycles,21084512);assert.equal(pixelCount,29245440);
  console.log('PASS both B32 RGB565 GPU streams vs B8 manual input trace,',pixelCount,'pixels per mode, 380800 PCM samples per mode,',gpuCycles,'draw clocks each');
  if(dir){
    assert.equal(frames.length,476);
    fs.writeFileSync(timeline,JSON.stringify(frames));
    for(const fd of [timeline,output,motor])fs.closeSync(fd);
  }
}
