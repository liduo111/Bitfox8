const fs=require('node:fs');
const r=n=>fs.readFileSync(n,'utf8');
const {assemble,sinROM}=new Function(r('site/machine.js')+'\nreturn {assemble,sinROM}')();
require('../site/draw.cjs');
const all=['road','orbit','bloom','menu','sky','guard'].map(k=>assemble(r('site/'+k+'.asm')));
function put(fname,words,n){fs.writeFileSync('rtl/'+fname+'.mem',words.map(v=>v.toString(16).padStart(n,'0')).join('\n')+'\n')}
put('cart',all.flatMap(m=>[...m.rom]),4);
console.log('ROM program sizes',all.map(c=>c.list.length));
put('sin',[...sinROM],2);
fs.writeFileSync('generated/asm.json',JSON.stringify(all.map(m=>m.list.map(e=>e.text))));
