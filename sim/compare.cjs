require('./lab.cjs');
const fs=require('node:fs'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync('generated/'+f);
const model=new WebAssembly.Module(read('bitfox.wasm'));
const chip=new WebAssembly.Instance(model).exports,fast=new WebAssembly.Instance(model).exports;
fast.scan_mode(1);fast.power();
const beam=(w,s)=>Buffer.from(w.memory.buffer,w[s](),420000*4);
const beams=['pixels','gpu_pixels','v6_pixels'].map(s=>[beam(chip,s),beam(fast,s)]);
const v6=new Uint32Array(chip.memory.buffer,chip.v6_stats(),32);
const simd=Buffer.from(chip.memory.buffer,chip.v6_image(),307200*2);
let scalarClocks=0,vectorClocks=0,vectorGroups=0;
const ram=chip.memory.buffer,info=new Uint32Array(ram,chip.state(),32);
const pixels=Buffer.from(ram,chip.image(),307200*2);
const scan=new Uint32Array(ram,chip.pixels(),420000);
const gref=read('gpu.bin'),gpu=Buffer.from(ram,chip.gpu_image(),307200*2);
const gold=read('screen.bin'),cases=read('golden.csv').toString().trim().split(/\r?\n/);
assert.equal(cases.length,41);assert.equal(gold.length,cases.length*pixels.length);
assert.equal(gref.length,gold.length);
const list=new Uint32Array(ram,chip.commands(),640);
const names=['Sunset','Court','Garden','Menu','Sky','Guard'],seen=new Set();
chip.power();
let words=0,reads=0,writes=0;
for(let i=0;i<cases.length;i++){
    const [key,...expected]=cases[i].split(',').map(Number);
    const start=performance.now();
    const shared=[10,20,25].includes(i);
    const rc=chip.step(key,0,+shared);
    assert.equal(fast.step(key,0,+shared),rc,'cached step '+i);
    for(const [full,cached] of beams)assert.ok(full.equals(cached),'timing cache drift '+i);
    assert.ok(gpu.equals(simd),'V6 did not match V5 at '+i);
    if(rc===1 && info[0]!==3){
        assert.equal(v6[2],7680);assert.equal(v6[6],0);assert.equal(v6[10],0);
        assert.equal(v6[1]+61440,info[19],'foreground write mask');
        assert.equal(v6[8],info[18],'command count');
        assert.equal(v6[4],960);
        assert.ok(v6[0]*10<info[17],'cycle regression');
        scalarClocks+=info[17];vectorClocks+=v6[0];vectorGroups+=v6[2];
    }
    if(rc===1){
        reads+=info[24];writes+=info[25];
        assert.equal(info[26]+info[29],0,'bus error or trace saturation');
        assert.equal(info[27],info[24]+info[25]);
        const log=new Uint32Array(ram,chip.bus_log(),4*info[27]);
        assert.equal(log.at(-3),0x40000020,'SHOW address');
        assert.equal(log.at(-2),1,'SHOW data');
        assert.equal(log.at(-1),36,'CPU write, lane zero');
    }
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
    assert.ok(gref.subarray(i*gpu.length,(i+1)*gpu.length).equals(gpu),'GPU pixel mismatch at '+i);
    if(info[0]===3){
        assert.ok(gpu.equals(pixels)&&info[18]===0);
    }else{
        assert.ok(info[21]>0&&info[17]<420000&&info[18]>0&&info[20]===8);
        assert.equal((list[0]>>16)&15,2);
        if(shared){
            assert.ok((list[0]&65535)>=5&&info[21]<9000,'original art should isolate the foreground');
            console.log('SHARED',names[info[0]],'sample',i,'different pixels',info[21]);
        }
        assert.equal((list[5*(info[18]-1)]>>16)&15,0);
        if(!seen.has(info[0])){
            seen.add(info[0]);
            console.log('BENCH',names[info[0]],'PPU clocks',info[10],'GPU clocks',info[17],'V6 clocks',v6[0],'speedup',(info[17]/v6[0]).toFixed(3),'foreground writes',v6[1],'commands',info[18],'writes',info[19],'different pixels',info[21]);
        }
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
assert.equal(seen.size,5);
assert.deepEqual([scalarClocks,vectorClocks,vectorGroups],[2175073,168152,130560]);
console.log('PASS V6 identity matches V5. Cached and full scan agree on',3*420000*cases.length,'samples. GPU clocks',scalarClocks,vectorClocks,'ratio',(scalarClocks/vectorClocks).toFixed(3));
assert.equal(info[7],6484);
assert.deepEqual([reads,writes],[2653,1604]);
console.log('AXI-Lite baseline:',reads,'reads,',writes,'writes');
assert.equal(info[14],38);
// Replay the same flight twice. Only the GPU background selection changes.
function flight(same){
    chip.power();
    for(const k of [0,2,2,2,4])assert.equal(chip.step(k,0,same),1);
    assert.equal(info[0],4);
    const f=info[6]*61440;
    const p=new Uint16Array(ram,chip.pages(),122880);
    const g=new Uint16Array(ram,chip.gpu_pages(),122880);
    const state=Buffer.from(new Uint8Array(ram,chip.ram(),256));
    const atlas=fs.readFileSync('rtl/actors.mem','utf8').trim().split(/\s+/).map(x=>parseInt(x,16));
    let matched=0;
    for(let y=0;y<26;y++)for(let x=0;x<52;x++){
        const color=atlas[(y>>1)*32+(x>>1)];
        if(!color)continue;
        const n=f+320*(state[2]-13+y)+36+x;
        assert.equal(p[n],color);assert.equal(g[n],color);
        matched++;
    }
    return {ppu:Buffer.from(pixels),state,matched,different:info[21]};
}
const alternate=flight(0),same=flight(1);
assert.ok(alternate.ppu.equals(same.ppu)&&alternate.state.equals(same.state));
assert.ok(same.different<alternate.different&&same.matched>0);
console.log('CONTROL Sky first frame: identical CPU RAM and PPU output,',same.matched,'opaque aircraft pixels matched both paths. Different pixels (alternate / shared):',alternate.different,same.different);
console.log('PASS',words,'compared RGB565 pixels per path (PPU + GPU). Zero mismatches. CPU commits, page switches, flags and TMDS probes correct.');
