// End-to-end B8 game → V6 video → host RGB staging → N75 convolution.
const fs=require('node:fs'),assert=require('node:assert/strict');
const V=require('../site/n75-vision.js'),H=require('../site/n75-host.js');
const w=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports;
const a=H.attach(w),stress=process.argv.includes('--stress');
if(process.argv.includes('--native')){
  for(let frame=0;frame<3;frame++){
    const {pixels}=V.render(w,frame);
    assert.deepEqual(Buffer.from(pixels.buffer),fs.readFileSync('generated/race'+frame+'.bin'));
  }
  console.log('PASS N75 vision source, 921600 RGB565 pixels match Verilator');
}
const q=V.run(a);
assert.equal(q.triangles,398);assert.equal(q.rasterClocks,43851);
assert.equal(q.macs,1036800);assert.equal(q.jobs,1);
assert.deepEqual(q.tile,[3,2]);assert.deepEqual(q.packedShape,[800,60,48]);
function baseline(run,custom){
  const old=V.run(a,{frame:run.frame,width:run.width,tile:[1,1],custom});
  assert.deepEqual(old.rgb,run.rgb);
  assert.deepEqual(old.output,run.output);
  assert.equal(run.macs,old.macs);assert.equal(old.macs,old.issuedMacs);
  assert(run.bytes<old.bytes&&run.clocks<old.clocks&&run.core<old.core);
  console.log('PASS V6 spatial',run.width,run.tile.join('x'),'bytes',old.bytes,'->',run.bytes,
              'core',old.core,'->',run.core,'device',old.clocks,'->',run.clocks,
              'descriptor MACs',run.issuedMacs,'logical MACs',run.macs);
}
baseline(q);
assert.equal(q.output.length,38400);assert(q.peaks.every(x=>x>0));
for(let i=0;i<q.width*q.height;i++){
  assert.equal(q.output[8*i],q.rgb[3*i]+2*q.rgb[3*i+1]+q.rgb[3*i+2]);
  assert.equal(q.output[8*i+6],q.rgb[3*i]-q.rgb[3*i+2]);
}
console.log('PASS V6 frame',q.frame,'N75 80x60x8',q.macs,'MACs',q.core,'core',q.clocks,'device clocks');
const plane=new Uint16Array(640*480);
plane.fill(0xf800);
const red=V.prepare(plane,80,V.presets[0]);
assert.deepEqual(Array.from(red.tensors.a.slice(0,3)),[127,0,0]);
assert.throws(()=>V.prepare(plane,128,Array(9).fill(-64)),/coefficients/);
assert.throws(()=>V.render(w,33),/frame/);
if(stress){
  for(const [frame,width,custom] of [[2,80,Array(9).fill(0)],[12,128,[63,0,-63,1,2,1,-63,0,63]]]){
    const s=V.run(a,{frame,width,custom});
    assert.equal(s.output.length,width*width*6);
    assert.equal(s.macs,27*s.output.length);
    assert.equal(s.peaks[7]===0,frame===2);
    if(frame===2)assert.notDeepEqual(q.rgb,s.rgb);
    else{
      assert.deepEqual(s.tile,[4,4]);assert.deepEqual(s.packedShape,[768,108,128]);
      baseline(s,custom);
    }
    console.log('PASS V6 frame',frame,'N75',width+'x'+s.height+'x8',s.output.length,
                'outputs',s.jobs,'submissions',s.core,'core',s.clocks,'device clocks');
  }
}
