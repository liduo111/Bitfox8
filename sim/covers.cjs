// Optional refresh from a V3 simulator. Checked-in crops are used in V4 builds.
const fs=require('node:fs');
const chip=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(process.argv[2]))).exports;
const pix=new Uint16Array(chip.memory.buffer,chip.image(),61440);
for(const id of [0,1,2]){
    chip.boot(id);
    for(let f=1;f<=[6,21,29][id];f++){
        const k=id===2&&(f===2||f===4)?2:0;
        if(chip.advance(k,+(id!==2),4096)!==1)throw Error();
    }
    const img=Buffer.alloc(88*72*2);
    for(let y=0;y<72;y++)for(let x=0;x<88;x++){
        const u=[65,13,26][id]+Math.floor(x*[220,294,268][id]/88);
        const v=[23,13,15][id]+Math.floor(y*[165,168,157][id]/72);
        img.writeUInt16LE(pix[v*320+u],2*(y*88+x));
    }
    fs.writeFileSync('site/cover'+id+'.565',img);
}
