// Capture the two new covers from the running model before menu-art.py.
const fs=require('node:fs'),assert=require('node:assert/strict');
const c=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports;
const m=new Uint32Array(c.memory.buffer,c.state(),32);
function step(k=0){assert.equal(c.step(k,0),1)}
c.power();step();
step(1);step(1);step(1);
for(const id of [3,4]){
  step(4);
  assert.equal(m[0],id+1);
  for(let n=0;n<(id===3?18:7);n++)step();
  const frame=new Uint16Array(c.memory.buffer,c.pages()+m[6]*122880,61440);
  const card=Buffer.alloc(88*43*2);
  for(let y=0;y<43;y++)for(let x=0;x<88;x++){
    const row=25+Math.floor(y*163/43),col=Math.floor(x*320/88);
    card.writeUInt16LE(frame[row*320+col],2*(y*88+x));
  }
  fs.writeFileSync('site/cover'+id+'.565',card);
  step(8);step(2);
}
