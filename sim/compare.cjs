const fs=require('node:fs'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync('generated/'+f);
const chip=new WebAssembly.Instance(new WebAssembly.Module(read('bitfox.wasm'))).exports;
const ram=chip.memory.buffer,info=new Uint32Array(ram,chip.state(),32);
const pixels=Buffer.from(ram,chip.image(),307200*2);
const scan=new Uint32Array(ram,chip.pixels(),420000);
const gold=read('screen.bin'),cases=read('golden.csv').toString().trim().split(/\r?\n/);
assert.equal(cases.length,30);assert.equal(gold.length,cases.length*pixels.length);
chip.power();
let words=0,commits=0;
for(let i=0;i<cases.length;i++){
    const [key,...expected]=cases[i].split(',').map(Number);
    const start=performance.now();
    const rc=chip.step(key,0);
    assert.equal(rc,expected[4]?0:1,'step '+i);
    console.log('sample',i,'bank',info[0],'row',info[1],'settings',info[2],'prefs',info[3],'pause',info[4],'words',info[15],'ms',Math.round(performance.now()-start));
    assert.deepEqual([...info.slice(0,7)],expected);
    const ref=gold.subarray(i*pixels.length,(i+1)*pixels.length);
    if(!ref.equals(pixels)){
        let err=0,x=-1,y=-1;
        for(let k=0;k<pixels.length;k+=2)if(ref.readUInt16LE(k)!==pixels.readUInt16LE(k)){
            if(!err){x=k/2%640;y=Math.floor(k/1280)}err++;
        }
        throw Error('pixel differences at sample '+i+': '+err+' first '+x+','+y);
    }
    words+=307200;
    const controls=[0x354,0xab,0x154,0x2ab];
    for(let y of [0,47,48,192,431,480,490,491,524])for(let x of [0,1,125,311,638,639,640,655,656,751,752,799]){
        const val=scan[y*800+x],de=x<640&&y<480,hs=x<656||x>=752,vs=y<490||y>=492;
        assert.equal(val>>>16,Number(de)+2*hs+4*vs);
        const link=new Uint32Array(ram,chip.probe(x,y),3);
        if(de){
            const r=(val>>11)&31,g=(val>>5)&63,b=val&31;
            const decoded=Array.from(link,c=>{const q=(c^(c&512?255:0))&255;return (q^(q<<1)^(c&256?0:254))&255});
            assert.deepEqual(decoded,[r*8+(r>>2),g*4+(g>>4),b*8+(b>>2)]);
        }else assert.deepEqual([...link],[0x354,0x354,controls[hs+vs*2]]);
    }
}
assert.equal(info[7],5990);assert.equal(info[14],27);
console.log('PASS',words,'compared RGB565 pixels. Zero mismatches. CPU commits, page switches, flags and TMDS probes correct.');
