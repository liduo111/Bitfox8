// Demonstrate the numerical gap between a fragment MAD and a wide dot.
// The actual compiled bf_fragment supplies the register trace. No CPU
// implementation of the shader operations is used to produce these numbers.
const assert=require('node:assert/strict'),fs=require('node:fs');
const isa=require('../site/shader.js');
const w=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports;
const upload=new Uint32Array(w.memory.buffer,w.v6_program(),8);
w.scan_mode(1);w.power();
assert.equal(w.step(0,0,0),1);
assert.equal(w.step(4,0,0),1);
for(const [value,expected] of [[8,[0,0,0,0]],[255,[255,255,255,255]]]){
    const rgb=value.toString(16).padStart(2,'0').repeat(3);
    const asm='MOV A #'+rgb+'\n'+'MAD B A A\n'.repeat(4);
    const {words}=isa.compile(asm);
    assert.equal(words.length,5);
    upload.fill(0);upload.set(words);
    assert.equal(w.preview_shader(words.length),0);
    const trace=new Uint32Array(w.memory.buffer,w.inspect_pixel(0,0),21);
    assert.equal(trace[2],value*0x10101);
    const partial=[5,7,9,11].map(n=>trace[n]&255);
    assert.deepEqual(partial,expected);
    for(let i=0;i<4;i++)assert.equal(trace[5+2*i],partial[i]*0x10101);
    console.log('4 x',value,'x',value,'integer dot =',4*value*value,'fragment B =',partial.join(' -> '));
}
console.log('PASS normalized per-product rounding and 8-bit saturation, measured with V6 fragment RTL');
