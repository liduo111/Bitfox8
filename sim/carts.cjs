const fs=require('node:fs');
const r=n=>fs.readFileSync(n,'utf8');
const {assemble,sinROM}=new Function(r('site/machine.js')+'\nreturn {assemble,sinROM}')();
require('../site/draw.cjs');
require('./pack6.cjs');
require('./course.cjs');
require('./meshes.cjs');
const all=['road','orbit','bloom','menu','sky','guard','ridge'].map(k=>assemble(r('site/'+k+'.asm')));
function put(fname,words,n){fs.writeFileSync('rtl/'+fname+'.mem',words.map(v=>v.toString(16).padStart(n,'0')).join('\n')+'\n')}
put('cart',all.flatMap(m=>[...m.rom]),4);
console.log('ROM program sizes',all.map(c=>c.list.length));
put('sin',[...sinROM],2);
// Verification-only boot image. Never appended to the production cartridge ROM.
for(const test of ['dma','pixel']){
  const demo=assemble(r('site/'+test+'.asm'));
  fs.writeFileSync('generated/'+test+'_test.mem',[...demo.rom].map(n=>n.toString(16).padStart(4,'0')).join('\n')+'\n');
}
fs.writeFileSync('generated/asm.json',JSON.stringify(all.map(m=>m.list.map(e=>e.text))));
