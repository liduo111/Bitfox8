// Optional historical oracle. Requires the v6.1.0 tag in a full checkout.
// Verify that the only scanned pixels changed between releases belong to
// the incorrect "014" speed glyphs while crossing 270 km/h.
const fs=require('node:fs'),cp=require('node:child_process');
const assert=require('node:assert/strict'),crypto=require('node:crypto');
const digest=()=>crypto.createHash('sha256');
const old=cp.execFileSync('git',['show','v6.1.0:generated/bitfox.wasm'],{maxBuffer:5000000});
assert.equal(digest().update(old).digest('hex'),'490aba6ae87fa9db258d7c16023877154449507102ee5d830403be419a9e2d71');
function make(model){
  const w=new WebAssembly.Instance(new WebAssembly.Module(model)).exports;
  w.scan_mode(1);w.power();
  for(const k of [0,1,1,4])assert.equal(w.step(k,0,0),1);
  return {w,ram:new Uint8Array(w.memory.buffer,w.ram(),19),image:Buffer.from(w.memory.buffer,w.v6_image(),614400),
    video:digest(),pcm:digest(),masked:digest()};
}
const a=make(old),b=make(fs.readFileSync('generated/bitfox.wasm'));
let changed=0,frames=0,first=0;
const glyphs=fs.readFileSync('rtl/font.mem','utf8').trim().split(/\s+/).map(h=>parseInt(h,16));
function verify(game,digits){
  const image=Buffer.from(game.image);
  for(let j=0;j<14;j++){
    const start=2*(640*(64+j)+480);
    for(let x=0;x<48;x++){
      const n=x>>4,bit=7-((x>>1)&7);
      const code=glyphs[digits.charCodeAt(n)*8+(j>>1)];
      const dot=bit>=2&&bit<=6&&((code>>(bit-2))&1);
      const ink=game.ram[11]?0x471f:0xfffc;
      assert.equal(image.readUInt16LE(start+2*x),dot?ink:0x10a6,digits+' row '+j+' pixel '+x);
    }
    image.fill(0,start,start+96);
  }
  game.masked.update(image);
}
for(let i=1;i<=476;i++){
  if(i>1)for(const v of [a,b])assert.equal(v.w.step(0,0,0),1);
  assert.deepEqual(b.ram,a.ram);
  assert.equal(a.ram[14],+(i===476));
  for(const v of [a,b]){
    v.video.update(v.image);
    v.pcm.update(Buffer.from(v.w.memory.buffer,v.w.motor_pcm(800),1600));
  }
  if(a.ram[7]!==9){
    assert(a.image.equals(b.image),'unexpected RGB565 change, update '+i);
    a.masked.update(a.image);b.masked.update(b.image);
    continue;
  }
  verify(a,'014');verify(b,'270');
  frames++;
  if(!first)first=i;
  for(let k=0;k<307200;k++)if(a.image.readUInt16LE(2*k)!==b.image.readUInt16LE(2*k)){
    const y=Math.floor(k/640),x=k%640;
    assert(x>=480&&x<528&&y>=64&&y<78);
    changed++;
  }
}
const masked=a.masked.digest('hex');
assert.equal(masked,b.masked.digest('hex'));
const sound=a.pcm.digest('hex');
assert.equal(sound,b.pcm.digest('hex'));
assert.deepEqual([frames,first,changed],[16,4,3136]);
console.log('PASS v6.1.0 versus Fox, 476 updates. First changed update',first);
console.log('Only 014 -> 270 km/h,',changed,'changed pixels on',frames,'updates. All game states and PCM match.');
console.log('original',a.video.digest('hex'),'\nupdated ',b.video.digest('hex'),'\nmasked  ',masked,'\nPCM     ',sound);
