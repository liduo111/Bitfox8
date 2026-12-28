// Replay against the shipped netlist without a browser. Treat the exported
// external AXI manager as the only way to initialize, submit and read back.
const assert=require('node:assert/strict'),fs=require('node:fs');
const chip=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports;
const s=new Uint32Array(chip.memory.buffer,chip.state(),32);
const mem=0x10000000,dma=0x40001000,sys=0x40002000;
function write(a,d,strobe=15,code=0){assert.equal(chip.access_word(a,d,strobe,1),code)}
function read(a,code=0){assert.equal(chip.access_word(a,0,0,0),code);return s[30]}
chip.power();
assert.equal(read(sys+4),0x60500);
write(sys,0,15,2);
read(0x80000000,3);
read(mem+1,2);
assert.equal(read(sys+16),3);
assert.equal(read(sys+24),mem+1);
write(mem,0);
let word=0;
for(let m=0;m<16;m++){
    const v=Math.imul(m,0x7654321);
    write(mem,v,m);
    for(let i=0;i<4;i++)if(m&(1<<i)){
        const mask=255<<(i*8);
        word=(word&~mask)|(v&mask);
    }
    assert.equal(read(mem),word>>>0);
}
for(let i=0;i<32;i++){
    write(mem+4*i,0xcafe0000+i);
    write(mem+0xf80+4*i,0);
}
write(dma,mem);
write(dma+4,mem+0xf80);
write(dma+8,32);
chip.begin_trace();
write(dma+12,1,1);
let status;
for(let i=0;i<128;i++){
    status=read(dma+12);
    if(!(status&1))break;
}
assert.equal(status,2);assert.equal(s[31],1);
assert.equal(read(dma+16),32);
for(let i=0;i<32;i++)assert.equal(read(mem+0xf80+4*i),0xcafe0000+i);
write(dma+12,2,1);
assert.equal(s[31],0);
assert.equal(s[26]+s[29],0);
const rows=new Uint32Array(chip.memory.buffer,chip.bus_log(),4*s[27]);
let words=0;
for(let i=0;i<rows.length;i+=4){
    if(i)assert.ok(rows[i]>rows[i-4]);
    if((rows[i+3]&3)!==1)continue;
    const j=words>>1,wr=words&1;
    assert.equal(rows[i+1],mem+(wr?0xf80:0)+j*4);
    assert.equal(rows[i+2],0xcafe0000+j);
    assert.equal(rows[i+3],wr?485:1);
    words++;
}
assert.equal(words,64);
console.log('PASS WASM AXI manager, all byte masks, errors, DMA to final SRAM word, 64 DMA transfers, IRQ clear');
