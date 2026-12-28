const fs=require('node:fs'),assert=require('node:assert/strict');
const read=n=>fs.readFileSync('generated/'+n);
const chip=new WebAssembly.Instance(new WebAssembly.Module(read('bitfox.wasm'))).exports;
const m=new Uint32Array(chip.memory.buffer,chip.state(),20);
const pix=Buffer.from(chip.memory.buffer,chip.image(),61440*2);
let count=0,words=0;
for(let id=0;id<3;id++){
    const frames=read('rtl'+id+'.bin');
    const trace=read('v3-'+id+'.log').toString('utf8').replace(/\r/g,'');
    assert.ok(frames.length>=pix.length*4&&frames.length%pix.length===0);
    chip.boot(id);
    for(let f=0;f<frames.length/pix.length;f++){
        const result=chip.advance(f===2?1:0,+(f<2),3000);
        assert.equal(result,1);
        assert.ok(trace.includes('V3 PASS cart='+id+' frame='+(f+1)+' commits='+m[0]+' ticks='+m[18]+'\n'),'unexpected clock count');
        const ref=frames.subarray(f*pix.length,(f+1)*pix.length);
        let errors=0,x=-1,y=-1;
        for(let j=0;j<61440;j++){
            const v=pix.readUInt16LE(j*2),r=ref.readUInt16LE(j*2);
            if(v!==r){if(errors<2)console.error('at',j%320,Math.floor(j/320),'got',v.toString(16),'expected',r.toString(16));errors++}
        }
        count+=errors;words+=61440;
        console.log('cart',id,'frame',f+1,'commits',m[0],'system clocks',m[18],'pixel mismatches',errors);
    }
}
assert.equal(count,0);
console.log('PASS:',words,'16-bit pixels and frame clock counts match Icarus.');
