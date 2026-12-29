// Compare independent B32 Verilator video and audio with the old B8
// game on the browser model, driven by the recorded manual pad events.
const fs=require('node:fs'),assert=require('node:assert/strict');
const P=require('../site/program.js'),B=require('../site/b32.js'),H=require('../site/b32-host.js');
const mod=new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'));
const w=new WebAssembly.Instance(mod).exports,d=P.attach(w);
const b=H.attach(new WebAssembly.Instance(mod).exports);
const rgb=fs.readFileSync('generated/b32-screen.bin'),pcm=fs.readFileSync('generated/b32-motor.pcm');
assert.equal(rgb.length,921600*2);assert.equal(pcm.length,2400*2);
if(process.argv.includes('--g7')){
  assert(rgb.equals(fs.readFileSync('generated/g7-screen.bin')),'G7 changed a V6 pixel');
  assert(pcm.equals(fs.readFileSync('generated/g7-motor.pcm')),'G7 changed a PCM sample');
  console.log('PASS G7 active and idle captures are identical, 921600 pixels and 2400 samples');
}
w.scan_mode(1);w.power();
const prog=P.unpack(fs.readFileSync('generated/ridge65.bfx'));
d.load(P.image(Uint16Array.from(prog.words,v=>v===0x02f1?0x0100:v)));d.launch();
b.power();b.load(B.unpack(fs.readFileSync('generated/ridge32.bfx2')));b.launch();
const inputs=[0,...fs.readFileSync('experiments/driver/driver.mem','utf8').trim().split(/\s+/).map(v=>parseInt(v,16)>>>26)];
for(let i=0;i<3;i++){
  assert.equal(b.run().rc,1);
  assert.equal(w.step(inputs[i]&~inputs[i-1],inputs[i],0),1);
  assert.deepEqual([...b.scene.slice(0,19)],[...d.ram.slice(0,19)]);
  const p=b.draw();
  assert(Buffer.from(p.buffer,p.byteOffset,p.byteLength).equals(Buffer.from(w.memory.buffer,w.v6_preview(),122880)));
  const raw=Buffer.from(w.memory.buffer,w.v6_image(),614400);
  assert(raw.equals(rgb.subarray(i*614400,(i+1)*614400)),'B32 full screen '+i);
  const sound=Buffer.from(w.memory.buffer,w.motor_pcm(800),1600);
  assert(sound.equals(pcm.subarray(i*1600,(i+1)*1600)),'B32 PCM '+i);
  const voice=b.pcm();
  assert(Buffer.from(voice.buffer,voice.byteOffset,voice.byteLength).equals(sound),'B32 workbench PCM '+i);
}
console.log('PASS B32 pin-level Verilator captures match the B32 and B8 models, 921,600 pixels and 2,400 PCM samples');
