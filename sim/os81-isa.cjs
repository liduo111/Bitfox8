// Exercise both the gated system profile and its legacy negative control.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const base=require('../site/b32.js'),B=base.system,H=require('../site/q8-host.js');
const open=name=>H.attach(fs.readFileSync('generated/'+name+'.wasm'));
const d=open('os81'),old=open('q8');
const header='LI r11,vector\nCSRW r11,VECTOR\nEI\n';
const svc=header+'SVC 255\nTRAP\nvector: ';
function execute(text,{cores=1,fault=0,device=d,sample}={}){
  const program=B.assemble(text);
  const image=B.unpack(B.pack(program));
  assert.deepEqual(B.assemble(B.listing(image)).words,program.words);
  device.reset();device.load(image);
  const result=device.run(cores,{limit:10000,allowError:true,sample});
  assert.equal(result.fault,fault,text);
  assert.equal(result.error,fault?1:0);
  return result;
}
assert.equal(B.ops.SVC,0x6f);assert.equal(B.ops.WFI,0x70);
for(const text of ['SVC 256','SVC -1','SVC','WFI 1','CSRW r1,SVCID'])assert.throws(()=>B.assemble(text));
for(const text of ['SVC 0','WFI','CSRR r1,SVCID','CSRW r1,EPC','CSRW r1,VACCESS']){
  assert.throws(()=>base.quad.assemble(text));
  execute(header+text+'\nHLT\nvector: TRAP',{device:old,fault:/^CS/.test(text)?7:2});
}
const failures=[
  ['SVC 0\nHLT',7],['WFI\nHLT',7],['EI\nSVC 4',3],['EI\nWFI',3],
  ['CSRW r1,EPC',7],['CSRW r1,VACCESS',7],['.word 0x70000001',2],['.word 0x6f000100',2],
  [svc+'SVC 2\nHLT',7],[svc+'WFI\nHLT',7],[svc+'LI r1,2\nCSRW r1,EPC',3],
  [svc+'CSRR r1,LIMIT\nCSRW r1,EPC',3],[svc+'LI r1,2\nCSRW r1,VACCESS',7],
];
for(const [text,fault] of failures)execute(text,{fault});
for(const op of ['VLX r0,0,0','VLY8 r0,0,0','VST r0,0,0','VBIAS r0,2','VREAD r3,0','VQ4 r4,0','VDOT 0,0,1']){
  execute(header+'SVC 3\n'+op+'\nHLT\nvector: CSRW zero,VACCESS\nIRET',{fault:7});
}
for(let id=0;id<=255;id+=17){
  execute(header+'SVC '+id+'\nTRAP\nresume: QSW r1,zero,0\nQSW r2,zero,4\nQSW r3,zero,8\nHLT\n'+
    'vector: CSRR r1,SVCID\nCSRR r2,CAUSE\nCSRR r3,EPC\nADDI r5,r3,4\nCSRW r5,EPC\nIRET');
  assert.deepEqual(Array.from(d.read(0,4).words.slice(0,3)),[id,0,20]);
}
// The timer may expire before WFI becomes active, or hundreds of stalled
// edges later. The wait itself cannot hold off its wake interrupt.
for(const delay of [1,2,3,4,7,64,512]){
  const r=execute('LI r1,'+delay+'\nLI r2,vector\nCSRW r2,VECTOR\nCSRW r1,TIMER\n'+
    'EI\nWFI\nDI\nCSRR r4,HART\nSHLI r4,r4,4\nQSW r3,r4,0\nQSW r5,r4,4\nHLT\n'+
    'vector: CSRR r3,CAUSE\nCSRR r5,EPC\nIRET',{cores:4});
  for(const row of r.rows)assert.equal(row.interrupts,1);
  const a=d.read(0,16).words;
  for(let i=0;i<4;i++){assert.equal(a[4*i],1);assert.equal(a[4*i+1],28)}
}
// Deliberately cross a divide, local load bypass, vector issue and shared
// RMW with a single external pulse. A level is held until the CPU takes it.
for(let when=6;when<=66;when++){
  let pending=true;
  d.reset();
  d.upload(0,new Uint32Array(4));
  const r=execute(header+
    'LI r1,12345\nLI r2,7\nDIV r3,r1,r2\nSW r3,zero,0\nLW r4,zero,0\nMUL r4,r4,r2\n'+
    'QADD r5,zero,r4\nVLX zero,0,0\nVLY zero,0,0\nVFIRST 0,0,0\nVST zero,0,4\n'+
    'LI r6,40\nspin: ADDI r6,r6,-1\nBNE r6,zero,spin\nDI\nQSW r7,zero,8\nHLT\n'+
    'vector: CSRR r7,CAUSE\nIRET',{sample:p=>{
      if(p.irq_take)pending=false;
      p.external_irq=+(pending&&p.elapsed>=when);
    }});
  assert.equal(r.rows[0].interrupts,1);
  assert.deepEqual(Array.from(d.read(0,4).words),[12341,29*29+6*6,2,0]);
}
console.log('PASS system ISA, gated profile, exception checks, 16 service IDs, 28 timer wakes, 61 precise interrupts');

// Q7, Q8 and the legacy Q9 packs use the high register bits as well
// as the selected rounding window. Include both signed endpoints.
for(const shift of [7,8,9]){
  const unit=1<<shift,values=[-2147483648,-1,0,1,2147483647,0x40000000,65536,256];
  for(let j=0;j<=128;j++)for(const k of [-1,0,1,unit/2])values.push(j*unit+unit/2+k);
  const cases=Math.ceil(values.length/4),source=[];
  for(let i=0;i<cases;i++){
    for(let k=0;k<4;k++)source.push('LI r1,'+(values[4*i+k]||0),'VSEED r1,'+k);
    source.push('VQ4 r1,0,'+shift,'QSW r1,zero,'+4*i);
  }
  execute(source.join('\n')+'\nHLT');
  const got=new Uint8Array(d.read(0,Math.ceil(cases/4)*4).words.buffer);
  for(const [i,x] of values.entries())
    assert.equal(got[i],Math.min(127,Math.max(0,Math.floor(x/unit+.5))),'Q'+shift+' '+i);
}
for(const shift of [6,10])assert.throws(()=>B.assemble('VQ4 r1,0,'+shift));
for(const text of ['VQ4 r1,0,7','VQ4 r1,0,8'])execute(text+'\nHLT',{device:old,fault:2});
execute('.word 0x6e1000c0',{fault:2});
console.log('PASS Q7, Q8, Q9 packing, 1572 boundary values and reserved encodings');
