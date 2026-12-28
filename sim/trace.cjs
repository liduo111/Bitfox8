// Feed each golden instruction to the two-state model with exactly one commit.
// Optionally compare every frame with an earlier compiled model as a regression.
const fs=require('node:fs'),assert=require('node:assert/strict');
function instance(path) {
    const chip=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(path))).exports;
    return {chip,m:new Uint32Array(chip.memory.buffer,chip.state(),20),
        ram:Buffer.from(chip.memory.buffer,chip.ram(),256),pix:Buffer.from(chip.memory.buffer,chip.image(),122880)};
}
const {chip,m,ram,pix}=instance('generated/bitfox.wasm');
const old=process.argv[2]?instance(process.argv[2]):null;
const hex=(n,size=2)=>n.toString(16).padStart(size,'0');
for(let id=0;id<3;id++){
    const v=fs.readFileSync('generated/check'+id+'.txt','utf8').trim().toLowerCase().split(/\r?\n/);
    const mirror=Buffer.alloc(256);
    chip.boot(id);
    old?.chip.boot(id);
    assert.deepEqual(ram,mirror);
    let frames=0;
    for(const expected of v){
        const inputs=Number(expected[0]),keys=inputs&3,mode=inputs>>2;
        const rc=chip.advance(keys,mode,1);
        const got=inputs+hex(m[1])+hex(m[3])+hex(m[4])+hex(m[6]*2+m[5],1)+hex(m[2],4)+
          hex(m[7])+hex(m[8])+hex(m[9])+hex(m[10]*2+m[11],1);
        assert.equal(got,expected,'trace cart '+id+' at '+m[0]);
        assert.equal(rc,m[11]);
        if(m[10])mirror[m[7]]=m[9];
        if(rc){
            assert.deepEqual(ram,mirror);
            frames++;
            if(old){
                assert.equal(old.chip.advance(keys,mode,4096),1);
                assert.ok(old.pix.equals(pix),'different rendering at cart '+id+' frame '+frames);
            }
        }
    }
    assert.equal(frames,300);
    console.log('PASS cart',id,'commits',m[0],'frames',frames,'RAM bytes checked',frames*256,
        old?'pre/post-optimization RGB565 pixels matched '+frames*61440:'');
}
