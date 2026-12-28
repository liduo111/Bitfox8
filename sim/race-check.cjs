const fs=require('node:fs'),assert=require('node:assert/strict');
const model=new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'));
const all=process.argv.includes('--all');
const native=process.argv.includes('--native');
function instance(fast){
    const w=new WebAssembly.Instance(model).exports,mem=w.memory.buffer;
    w.scan_mode(+fast);
    const m=new Uint32Array(mem,w.state(),32),s=new Uint32Array(mem,w.v6_stats(),32);
    const r=new Uint8Array(mem,w.ram(),256);
    const word=(f,k)=>Buffer.from(mem,w[f](),k);
    w.power();
    return {w,m,s,r,word,step:(key=0,held=0)=>w.step(key,held,0)};
}
const a=instance(true),b=instance(false);
const motor=n=>Buffer.from(a.w.memory.buffer,a.w.motor_pcm(n),2*n);
const pcm=native?fs.readFileSync('generated/motor.pcm'):null;
assert.equal(a.w.motor_pcm(4097),0);
assert.ok(motor(16).equals(Buffer.alloc(32)));
let frames=0,checks=0,pixels=0,lo=1e9,hi=0,peak=0,total=0,counts=0,tests=0;
function same(tag,rc){
    assert.deepEqual([...a.m],[...b.m],'CPU counters '+tag);
    assert.deepEqual([...a.s],[...b.s],'GPU counters '+tag);
    assert.deepEqual(a.r,b.r,'CPU RAM '+tag);
    if(!rc)return;
    const items={v6_image:614400,v6_pixels:420000*4,v6_pages:245760,
        gpu_pixels:420000*4,pixels:420000*4,bus_log:a.m[27]*16};
    if(a.m[0]===6)Object.assign(items,{v6_timing:a.m[18]*4,commands:a.m[18]*20,
        v6_mask:61440,v6_before:122880,v6_preview:122880});
    for(const [name,size] of Object.entries(items)){
        let left=a.word(name,size),right=b.word(name,size);
        if(!left.equals(right)){
            let offset=0;while(left[offset]===right[offset])offset++;
            throw Error(tag+' '+name+' at byte '+offset+' '+left[offset]+' expected '+right[offset]);
        }
    }
    if(a.m[0]===6){checks++;pixels+=61440}
}
function step(key=0,held=0,label='update',verify=true){
    const rc=a.step(key,held);
    assert.ok(rc>=0,'accelerated return '+rc);
    if(verify){
        assert.equal(b.step(key,held),rc,'full return '+label);
        same(label,rc);
    }
    tests++;
    if(rc&&a.m[0]===6){
        const {s,m,r}=a;
        assert.equal(s[15]+2,s[8]);assert.equal(s[8],m[18]);
        assert.equal(s[2],7680);assert.equal(s[7],7680);assert.equal(s[4],960);
        assert.equal(m[17]+m[10]+m[26]+m[29],0);
        assert.ok(s[0]<100000 && s[15]>100 && s[15]<=501 && s[1]>20000);
        assert.ok(r[2]>=74 && r[2]<=182 && r[10]<=48 && r[5]<=8);
        const bus=new Uint32Array(a.w.memory.buffer,a.w.bus_log(),4*m[27]);
        assert.equal(bus.at(-3),0x40000020);
        assert.equal(bus.at(-2),1);
        const rows=new Uint32Array(a.w.memory.buffer,a.w.commands(),5*m[18]);
        assert.ok(((rows[0]>>>16)==2&&(rows[0]&255)==9)||(rows[0]>>>16)==1);
        assert.equal(rows.at(-5),0);
        for(let at=5;at<rows.length-5;at+=5)assert.equal(rows[at]>>>16,7);
        if(frames<3){
            const sound=motor(800);
            assert.ok(sound.some(x=>x));
            if(native)assert.ok(sound.equals(pcm.subarray(frames*1600,frames*1600+1600)),
                'Verilator signed PCM '+frames);
        }
        if(native&&frames<3){
            const ref=fs.readFileSync('generated/race'+frames+'.bin');
            assert.equal(ref.length,614400);
            assert.ok(a.word('v6_image',614400).equals(ref),'Verilator screen '+frames);
        }
        frames++;lo=Math.min(lo,s[0]);hi=Math.max(hi,s[0]);total+=s[0];
        peak=Math.max(peak,s[15]);counts+=s[15];
    }
    return rc;
}
for(const k of [0,1,1,4])step(k,0,'start');
assert.equal(a.m[0],6);
assert.equal(a.m[5],1);
assert.equal(a.r[247],6);
assert.deepEqual([a.s[0],a.s[15]],[43851,398]);
assert.equal(a.w.course_probe(4),-33);
for(const flags of [1,2,0]){
    assert.equal(a.w.course_probe(flags),0);
    assert.equal(b.w.access_word(0x40003038,flags<<29,15,1),0);
    assert.equal(b.w.preview_shader(0),0);
    assert.equal(b.w.access_word(0x40003038,0,15,1),0);
    // AXI test transactions belong only to the control instance. A replay
    // of the same geometry must leave the live state and both pages intact.
    for(const [name,size] of Object.entries({v6_preview:122880,v6_before:122880,
        v6_mask:61440,v6_pages:245760,v6_image:614400,v6_stats:128,ram:256,
        commands:a.m[18]*20,v6_timing:a.m[18]*4,v6_lab:128})){
        assert.ok(a.word(name,size).equals(b.word(name,size)),name+' slice '+flags);
    }
}
for(let i=0;i<(all?550:3)&&!a.m[16];i++){
    const passes=a.r[5];
    step(0,0,'auto '+i);
    if(a.r[5]!==passes)console.log('Overtake',a.r[5],'update',frames,'HP',a.r[13],'time',a.r[15],a.r[12]);
}
if(all){
    assert.equal(a.m[16],1);assert.equal(a.r[5],8);assert.equal(a.r[13],3);
    assert.equal(frames,476);
    console.log('FINISH',frames,'updates',total,'clocks','range',lo,hi,counts,'accepted triangles, max',peak);
    assert.equal(step(),0);step(4,0,'retry');
}
assert.equal(step(4),0);assert.equal(a.m[4],1);assert.equal(step(0),0);
assert.ok(motor(20).equals(Buffer.alloc(40)));
step(4);
step(18,18,'steer + boost');assert.equal(a.m[5],0);assert.equal(a.r[11],1);
step(32,32,'brake');assert.equal(a.r[11],0);
for(const ctrl of [0x20000000,0,0x40000000,0]){
    for(const game of [a,b])assert.equal(game.w.access_word(0x40003038,ctrl,15,1),0);
    step(0,1,'mode '+ctrl);
    if(ctrl===0x40000000)assert.equal(a.s[14],0);
}
for(const game of [a,b]){
    const code=new Uint32Array(game.w.memory.buffer,game.w.v6_program(),8);
    code.fill(0);code[7]=0x118007e0;
    assert.equal(game.w.set_shader(8),0);
}
step(0,1,'two passes');
assert.equal(a.s[6],7680);
assert.equal(new Uint16Array(a.w.memory.buffer,a.w.v6_preview(),61440)[96*320+160],0x07e0);
for(const game of [a,b])assert.equal(game.w.set_shader(0),0);
step(0,1,'restore');
step(8,0,'return');
assert.equal(a.m[0],3);assert.equal(a.m[1],5);assert.equal(a.w.course_probe(0),-33);
step(2);step(4);assert.equal(a.m[2],1);
step(8);step(2);step(4);assert.equal(a.m[0],0);assert.ok(a.m[17]&&a.m[10]);
console.log('PASS',checks,'race frames',pixels,'RGB565 pixels plus scanout, RAM, packets, bus, input, depth, shader, menu and V5 return'+(native?', three complete independent RTL captures and 2400 PCM samples':''));
