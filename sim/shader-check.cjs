// Scalar numerical checks against the synthesized fragment pipeline and
// single-pixel debugger. Validate preview isolation and host submission.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {pixel}=require('./fragment-ref.cjs'),isa=require('../site/shader.js');
const w=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports;
const mem=w.memory.buffer;
const src=new Uint16Array(mem,w.v6_before(),61440),result=new Uint16Array(mem,w.v6_preview(),61440);
const coverage=new Uint8Array(mem,w.v6_mask(),61440);
const cfg=new Uint32Array(mem,w.v6_program(),8),lab=new Uint32Array(mem,w.v6_lab(),32);
const stat=new Uint32Array(mem,w.v6_stats(),32),m=new Uint32Array(mem,w.state(),32);
const regs=new Uint8Array(mem,w.ram(),256),pic=new Uint16Array(mem,w.v6_image(),307200);
const hex=v=>v.toString(16).padStart(4,'0');
const program=s=>{const p=isa.compile(s).words;cfg.fill(0);cfg.set(p);return p};
const preview=s=>{
  const words=program(s);
  assert.equal(w.preview_shader(words.length),0);
  assert.equal(lab[2],7680);assert.equal(lab[6],words.length>4?7680:0);
  return words;
};
for(const s of ['BAD A X','MOV C FG','MOV A K','MIX A A IN 256','MOV B #FF','MUL B #000011 #ff0011',
                '@EMPTY INV A A','MIX A A #123456 90','NOP\n'.repeat(9)])assert.throws(()=>isa.compile(s));
assert.deepEqual(isa.compile('; test\n @fg mov b, #FFFFFF').words,[0x1981ffff]);
w.power();
for(const key of [0,2,2,2,4])assert.equal(w.step(key,0,1),1);
assert.equal(m[0],4);
const saved=regs.slice(),reference=pic.slice(),unshaded=result.slice(),ops=m[7];
preview('MOV A BLACK');const black=result.slice();
preview('MOV A WHITE');const white=result.slice();
let labels=0,covered=0,checked=0;
for(let i=0;i<61440;i++){
  if(black[i]===white[i]){
    labels++;assert.equal(black[i],unshaded[i]);
  }else{
    assert.equal(black[i],0);assert.equal(white[i],65535);
    assert.equal(unshaded[i],src[i]);
  }
  covered+=coverage[i];
}
assert.ok(labels>0 && covered>0 && covered<61440);
for(const [name,,text] of isa.presets){
  const words=preview(text);
  let delta=0;
  for(let i=0;i<61440;i++){
    const x=i%320,y=Math.floor(i/320),trace=(i%1003===0)?[]:null;
    const expected=pixel(src[i],x,y,lab[12],coverage[i],words,trace);
    if(trace)assert.deepEqual([...new Uint32Array(mem,w.inspect_pixel(x,y),trace.length)],trace,'pixel debugger '+name+' '+i);
    const final=black[i]===white[i]?black[i]:expected;
    if(result[i]!==final)throw Error(name+' mismatch '+x+','+y+' got '+hex(result[i])+' expected '+hex(final));
    delta+=result[i]!==unshaded[i];checked++;
  }
  assert.ok(words.length?delta>1000:delta===0);
  assert.equal(lab[0],stat[0]+(words.length>4?7680:0));
  console.log('SHADER',name,'words',words.length,'clocks',lab[0],'changed',delta,'HUD protected',labels);
}
assert.deepEqual(regs,saved);assert.deepEqual(pic,reference);assert.equal(m[7],ops);
assert.equal(w.preview_shader(9),-20);assert.equal(w.set_shader(9),-1);
const active=program(isa.presets.find(p=>p[0]==='pulse')[2]);
assert.equal(w.set_shader(active.length),0);
assert.equal(w.step(0,0,1),1);
assert.ok(stat[10]>1000 && stat[6]===7680 && stat[12]===1);
assert.equal(w.access_word(0x40003024,0,0,0),0);assert.equal(m[30],stat[0]);
assert.equal(w.access_word(0x40003028,0,0,0),0);assert.equal(m[30],stat[1]);
for(let i=0;i<61440;i++){
  const x=i%320,y=Math.floor(i/320);
  const expected=black[i]===white[i]?black[i]:pixel(src[i],x,y,stat[12],coverage[i],active);
  assert.equal(pic[640*(48+2*y)+2*x],expected,'live shader on display '+i);checked++;
}
assert.equal(w.set_shader(0),0);assert.equal(w.step(0,0,1),1);
assert.equal(stat[10],0);assert.equal(stat[6],0);
console.log('PASS',checked,'scalar shader comparisons, assembler diagnostics, stage trace, live AXI upload, bypass, HUD and preview isolation');
