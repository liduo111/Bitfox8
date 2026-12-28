// Produce per-cycle bus vectors from the original browser CPU and V1 JavaScript RAM.
const fs=require('node:fs'),read=p=>fs.readFileSync(p,'utf8');
const {Console8,hex}=new Function(read('sim/v1core.js')+'\n'+read('site/machine.js')+'\nreturn {Console8,hex}')();
for(const [id,k] of ['road','orbit','bloom'].entries()){
  const m=new Console8(read('site/'+k+'.asm')), words=[];
  for(let f=0;f<300;f++){
    m.auto=f<100||f>=200;m.keys=[0,1,0,2][(f>>3)&3];
    do {
      const c=m.cpu;
      const ins=m.rom[c.pc];
      let word=hex((+m.auto)*4+m.keys,1)+[c.pc,c.a,c.x].map(v=>hex(v)).join('')+
        hex(c.c*2+c.z,1)+hex(ins,4);
      m.tick();
      word+=[c.addr,c.din,c.dout].map(v=>hex(v)).join('')+hex(c.we*2+c.show,1);
      words.push(word);
    }while(!m.cpu.show);
  }
  fs.writeFileSync('generated/check'+id+'.txt',words.join('\n')+'\n');
  console.log(k,words.length,'vectors');
}
