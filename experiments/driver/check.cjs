// Future compute workload, executed today by a software oracle in Node.
// Both matrices, biases, input words and returned logits travel through the
// real 32-bit RTL host interface. The MAC loop is not a V6 GPU feature.
const fs=require('node:fs'),assert=require('node:assert/strict');
const root=require('node:path').resolve(__dirname,'../..');
const model=require('./driver.json'),vectors=require('./vectors.json');
const driver=require('../../site/driver.js');
assert.deepEqual(driver.unpack(driver.pack(model)),model);
for(const {x,hidden,logits} of vectors)assert.deepEqual(driver.kernel(model,x),{hidden,logits});
assert.equal(vectors.length,16);
const chip=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(root+'/generated/bitfox.wasm'))).exports;
const s=new Uint32Array(chip.memory.buffer,chip.state(),32),r=new Uint8Array(chip.memory.buffer,chip.ram(),256);
chip.scan_mode(1);chip.power();
// Switch off AUTO in the actual settings firmware before inserting ROM 06.
for(const k of [0,1,4,4,8,1,4])assert.equal(chip.step(k,0,0),1);
assert.equal(s[0],6);assert.equal(s[5],0);
const port=driver.attach(chip,model);
assert.deepEqual(port.loaded,model);
const {upload,verify}=port;
assert.deepEqual([upload,verify],[204,204]);
console.log('PASS',vectors.length,'NumPy vectors (hidden and logits), signed 8x16x4 with INT32 accumulators');
console.log('Shared SRAM, 272 bytes for parameters:',upload,'host upload clocks,',verify,'readback clocks');
const exercise=process.argv.includes('--race'),stimulus=[];
let step=1,prev=0,passed=0,inputClocks=0,readClocks=0,standInClocks=0;
while(!s[16]&&step<(exercise?1240:5)){
    const {level,clocks,x,hidden,logits}=port.decide(r);
    assert.deepEqual(driver.kernel(model,x),{hidden,logits});
    assert.deepEqual(clocks,[6,12,18]);
    inputClocks+=clocks[0];readClocks+=clocks[1];standInClocks+=clocks[2];
    assert.equal(chip.step(level&~prev,level,0),1);
    assert.equal(s[5],0);assert.equal(s[0],6);
    // Each input plus the 26 bits of expected post-update CPU state.
    const record=(level<<26)|(r[13]<<24)|(r[5]<<20)|(r[7]<<16)|(r[2]<<8)|r[3];
    stimulus.push((record>>>0).toString(16).padStart(8,'0'));
    step++;prev=level;
    if(r[5]!==passed){
        assert.equal(r[5],passed+1);passed++;
        console.log('Manual input',step,'P'+(9-passed),'HP',r[13]);
    }
}
const clocks=[inputClocks,readClocks,standInClocks].map(n=>n/(step-1));
console.log('Per decision, host clocks for input / output / software stand-in transfers:',...clocks);
if(exercise){
    assert.equal(step,476);assert.equal(s[16],1);assert.equal(r[5],8);assert.equal(r[13],3);
    const text=stimulus.join('\n')+'\n';
    fs.writeFileSync(root+'/generated/driver.mem',text);
    assert.equal(text,fs.readFileSync(__dirname+'/driver.mem','utf8'));
    console.log('PASS external software driver, AUTO=0,',step,'game updates,',step-1,'inferences,',(step-1)*192,'integer MACs');
}else console.log('PASS pack, SRAM and four software-driven decisions. Use --race for a closed-loop rollout.');
