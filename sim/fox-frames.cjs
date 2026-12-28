// Capture two BFX1 downloads on independent synthesized systems. There
// is no framebuffer patching or synthetic engine sound in the presentation.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {compile}=require('../site/fox.js'),P=require('../site/program.js');
const module8=new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'));
const source=fs.readFileSync('site/ridge.fox','utf8');
const dir=process.argv[2];
if(!dir)throw Error('Provide an empty directory for capture');
function capture(speed,expected){
  const w=new WebAssembly.Instance(module8).exports,d=P.attach(w),m=w.memory.buffer,r=d.ram;
  const video=Buffer.from(m,w.v6_image()+61440,640*384*2);
  const open=s=>fs.openSync(path.join(dir,speed+s),'wx');
  const frames=[],rgb=open('.rgb565'),pcm=open('.s16');
  const code=source.replace('BOOST_SPEED = 10','BOOST_SPEED = '+speed);
  const build=compile(code),pkg=P.image(build.words);
  w.scan_mode(1);w.power();
  const log=d.load(pkg);
  d.launch();
  try{
    for(let i=0;i<expected;i++){
      assert.equal(w.step(0,0,0),1);
      const v=d.cpu();
      assert.equal(v.fault,0);assert.equal(v.mode,2);
      assert.equal(r[14],+(i===expected-1));
      fs.writeSync(rgb,video);
      fs.writeSync(pcm,Buffer.from(m,w.motor_pcm(800),1600));
      frames.push({speed:30*r[7],distance:r[0]+256*r[1],passed:r[5],hp:r[13],
        boost:r[11],instructions:v.instructions,clocks:v.clocks,wait:v.wait});
    }
  }finally{fs.closeSync(rgb);fs.closeSync(pcm)}
  assert.equal(r[13],3);assert.equal(r[5],8);
  const sum=k=>frames.reduce((n,a)=>n+a[k],0);
  console.log('BOOST_SPEED',speed,'P1',expected,'updates,',sum('clocks'),'CPU clocks, CRC',pkg.crc.toString(16));
  return {speed,crc:pkg.crc,words:pkg.words.length,load:log.clocks,cycles:sum('clocks'),frames};
}
const summary=[capture(10,476),capture(12,426)];
fs.writeFileSync(path.join(dir,'tunes.json'),JSON.stringify(summary),{flag:'wx'});
console.log('PASS 902 complete RGB565 updates and 721600 PCM samples');
