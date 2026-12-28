// Take the visible center lines from the actual scan generator. One 30 Hz
// game update spans two identical 60 Hz rasters and exactly 800 PCM samples.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const w=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports;
const m=new Uint32Array(w.memory.buffer,w.state(),32),r=new Uint8Array(w.memory.buffer,w.ram(),256);
const scene=Buffer.from(w.memory.buffer,w.v6_image()+48*640*2,640*384*2);
const dir=process.argv[2]||'generated';
const frames=fs.openSync(path.join(dir,'drive.rgb565'),'w'),pcm=fs.openSync(path.join(dir,'drive.s16'),'w');
w.scan_mode(1);w.power();
for(const k of [0,1,1,4])assert.equal(w.step(k,0,0),1);
let n=0,peak=0,maxClock=0;
const stats=new Uint32Array(w.memory.buffer,w.v6_stats(),32);
function capture(){
    assert.equal(m[0],6);
    assert.equal(m[5],1);
    const sample=w.motor_pcm(800);
    for(const x of new Int16Array(w.memory.buffer,sample,800))peak=Math.max(peak,Math.abs(x));
    maxClock=Math.max(maxClock,stats[0]);
    fs.writeFileSync(frames,scene);
    fs.writeFileSync(pcm,Buffer.from(w.memory.buffer,sample,1600));
    n++;
}
capture();
while(!m[16]&&n<500){
    const rank=r[5];
    assert.equal(w.step(0,0,0),1);
    capture();
    if(rank!==r[5])console.log('Frame',n,'P'+(9-r[5]),'HP',r[13]);
}
assert.equal(n,476);assert.equal(m[16],1);
assert.ok(peak>3000 && peak<26500);
// Leave the CPU's completed results page on screen for two seconds.
for(let i=0;i<60;i++)capture();
fs.closeSync(frames);fs.closeSync(pcm);
console.log('PASS',n,'frames at 30 Hz, 640 x 384 RGB565, mono PCM peak',peak,'max GPU clocks',maxClock);
