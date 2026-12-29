// Adversarial N75 functional, ownership, interrupt and coexistence checks.
// Every request enters the B32 top through a public control or data port.
const fs=require('node:fs'),assert=require('node:assert/strict');
const H=require('../site/n75-host.js'),D=require('../site/n75.js'),G=require('../site/g7-host.js');
const V=require('./n75-vectors.cjs'),R=require('../site/n75-runs.js');
const B=require('../site/b32.js'),F=require('../site/fox2.js'),M=0x20000000;
const w=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports;
const a=H.attach(w),{read,write,command,configure,x}=a,{d,pins}=x,g=G.attach(w);
const stress=process.argv.includes('--stress'),src=n=>fs.readFileSync('site/'+n,'utf8');
const fail=(reg,value,be=15,wr=true)=>assert.equal(w.b32_access(D.BASE+reg*4,value,be,+wr),2,'reject '+reg+'/'+value);
const v=V.matrix(),c=D.command;
function wait(readState){
  for(let j=0;j<100000;j++)if(readState()&2)return;
  assert.fail('device did not complete');
}
function compare(f,q){
  if(f.d.digit)R.verify(f,q.raw,q.hidden,q.stats.cycles);
  else{assert.deepEqual(q.raw,f.out);assert.deepEqual([...q.hidden],[...f.hidden])}
  H.verifyTrace(q);
}
// Build a bitmap in physical write order. Every reported prefix must
// contain all complete rows before the first missing line, including partial final row groups.
let prefixes=0;
for(const rows of [4,8,16,32])for(const n of [1,16,17,47,64,65,112,128]){
  for(let m=1;m<=2*rows+1;m++){
    const desc=D.layout({m,k:8,n}),panels=desc.pitch/16;
    const bitmap=new Uint8Array(m*panels);
    let lines=0,first=0;
    for(let base=0;base<m;base+=rows)for(let p=0;p<panels;p++)
      for(let row=base;row<Math.min(m,base+rows);row++){
        bitmap[row*panels+p]=1;lines++;
        while(bitmap[first])first++;
        assert.equal(H.readyWords(desc,rows,lines),Math.floor(first/panels)*desc.pitch);
        prefixes++;
      }
  }
}
console.log('PASS readback prefix in physical panel order,',prefixes,'commit boundaries');
a.power();
for(const [r,b] of [[3,c.start],[3,c.reuse],[3,c.ack],[3,c.release],[3,0],[6,0],[7,1]])fail(r,b);
for(const r of [3,14,15,31,63])fail(r,0,15,false);
x.write(D.BASE+12,8,0);assert.equal(read(4),0);
command(c.claim);
for(const [r,b] of [[3,1],[3,4],[3,32],[6,0x1f00],[6,16],[7,4097],[7,257<<16],[8,129],
                      [8,65<<16],[9,4],[10,262144],[11,0x40000000],[12,1],[13,0],[13,1<<24],[16,1]])fail(r,b);
for(const be of [1,2,3,4,7,8,12,14])fail(6,0,be);
for(const [r,b] of [[6,1],[6,2],[6,256],[7,0],[7,(128<<16)|4096],[8,(64<<16)|128],
                     [9,32768],[10,0],[12,64],[12,262080]]){
  configure(v.d);write(r,b);fail(3,1);assert.equal(read(4),24);
}
assert.throws(()=>D.layout({m:4096,k:256,n:128}),/capacity/);
assert.throws(()=>D.layout({m:1,k:3,h:9,n:120}),/groups/);
assert.throws(()=>D.layout({m:1.5,k:8,n:8}),/shape/);
assert.throws(()=>D.pack(D.layout({m:1,k:1,n:1}),{a:[-129],w:[1]}),/INT8/);
console.log('PASS descriptor validation, misalignment, overlap, wide endpoints, masks, illegal commands');

x.upload(M,v.input);
configure(D.matrix({irq:true,budget:101}));
let deadline=a.execute({allowFault:true});
assert.equal(deadline.stats.cycles,101);assert.equal(deadline.stats.fault,8);
assert(deadline.stats.irq&&!deadline.stats.resident);
fail(3,c.start);fail(6,0);command(c.ack);fail(3,c.reuse);
configure(D.matrix({irq:true}));command(c.start);
for(const [r,b] of [[3,8],[3,2],[3,16],[3,1],[6,8],[9,0]])fail(r,b);
for(let i=0;i<700;i++)x.step();
command(c.abort);const abort=a.counters();
assert(abort.fault===9&&abort.irq&&abort.writes>0&&!abort.busy);
for(let i=0;i<120;i++)x.step();
assert.deepEqual(a.counters(),abort);command(c.ack);fail(3,c.reuse);
command(c.start);for(let i=0;i<63;i++)x.step();a.power();
assert.equal(read(4),0);assert.equal(read(16),0);
for(const [at,value,fault] of [[0,0,1],[4,0,1],[2048,64,2],[2108,0x80000000,2]]){
  const b=V.digits(3);
  x.upload(M,b.input);x.write(M+at,value);configure(b.d);
  const q=a.execute({allowFault:true});
  assert.equal(q.stats.fault,fault);assert(!q.stats.resident);assert.equal(q.stats.writes,0);
  command(c.ack);fail(3,c.reuse);
}
console.log('PASS exact deadline, abort while draining, sticky IRQ, reset, BXF9 header, count and pixel faults');

let seed=0x751034;
function rand(max){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed/4294967296*max)}
let macs=0,runs=0;
for(let i=0;i<(stress?96:9);i++){
  const m=1+rand(70),k=1+rand(256),h=i%3?rand(65):0,n=1+rand(128-Math.ceil(h/8)*8);
  const f=V.dense({m,k,n,h,shift:h?rand(31):0,bias:!!rand(2),irq:!!rand(2),relu:!!rand(2)},seed);
  for(const reuse of [false,true]){
    const stream=reuse&&f.d.words>256;
    const q=a.run(f.d,f.input,{reuse,stream,traffic:stream});
    compare(f,q);assert.equal(q.stats.irq,f.d.irq);
    if(stream)H.verifyReadback(q);
    macs+=f.d.macs;runs++;
  }
}
for(const n of (stress?[1,2,3,4,7,8,15,16,17,31,32,33,63,64,65,127,255,1999]:[1,2,3,17])){
  const f=V.digits(n,n%2===1);
  const stream=f.d.words>256;
  const q=a.run(f.d,f.input,{stream,traffic:stream});
  compare(f,q);
  if(stream)H.verifyReadback(q);
}
const edge=V.dense({m:1,n:1,k:1,bias:true});
edge.d.y=262080;edge.d.regs[6]=edge.d.y;
compare(edge,a.run(edge.d,edge.input));
console.log('PASS randomized dense and fused layouts, poisoned tails, signed wrap, blank and tied IDs, last XMEM row,',runs,'runs',macs,'MACs');

// Overwrite backing weights while idle and supply a different A. Explicit
// REUSE must see the resident snapshot. START must see the changed XMEM.
const old=V.matrix(),fresh=V.matrix(97),mix=fresh.input.slice();
mix.set(old.input.subarray(4096),4096);
const ref=require('../site/fabric-runs.js').matrix(new Int8Array(mix.buffer));
compare(old,a.run(old.d,old.input));
x.upload(M+16384,fresh.input.subarray(4096));
compare({...fresh,out:ref},a.run(fresh.d,fresh.input,{reuse:true}));
command(c.ack);command(c.start);wait(()=>read(4));
assert.deepEqual(new Int32Array(x.download(M+32768,16384).words.buffer),fresh.out);
command(c.ack);write(10,98304);fail(3,c.reuse);
console.log('PASS changed A, resident weight snapshot, explicit refresh, layout invalidation');

// B32 drives both jobs and computes a checksum while N75 is busy.
a.power();const program=F.compile(src('n75.fox2'));
d.load(program);d.launch();x.upload(M,old.input);
assert.equal(d.run().rc,1);assert.equal(d.peek(8),10416);assert.equal(d.peek(12),1);
assert.equal(read(4),48);fail(3,8);fail(3,16);fail(6,0);
assert.deepEqual(new Int32Array(x.download(M+32768,16384).words.buffer),old.out);
x.upload(M,mix.subarray(0,4096));assert.equal(d.run().rc,2);
assert.equal(read(4),0);assert(d.peek(0)>d.peek(4));
assert.deepEqual(new Int32Array(x.download(M+32768,16384).words.buffer),ref);
assert.equal(d.peek(16)|0,old.out[0]);assert.equal(d.peek(20)|0,ref[0]);
const assembly=['LI r1,0x40006400','MOVI r2,8','SW r2,r1,12'];
D.matrix({irq:true}).regs.forEach((v,i)=>assembly.push('LI r2,'+v,'SW r2,r1,'+(24+4*i)));
assembly.push('LI r2,Handler','CSRW r2,VECTOR','MOVI r3,0','EI','MOVI r2,1','SW r2,r1,12',
  'Loop: BEQ r3,r0,Loop','DI','HLT','Handler: CSRR r3,CAUSE','SW r3,r0,0',
  'LW r4,r1,16','SW r4,r0,4','MOVI r4,2','SW r4,r1,12','IRET');
a.power();d.load(B.assemble(assembly.join('\n')));d.launch();x.upload(M,old.input);
assert.equal(d.run().rc,2);assert.equal(d.peek(0),2);assert.equal(d.peek(4),0x36);
assert.equal(read(4),48);d.launch();assert.equal(read(4),0);
configure(v.d);d.launch();assert.equal(read(4),24);command(c.release);
console.log('PASS B32 Fox offload, concurrent arithmetic, CPU owner isolation, cause 2, ACK, IRET and relaunch');

if(stress){
  // Both engines consume the same immutable input, with separate C
  // ranges. Keep all four DMA read/write ports and both sockets live.
  a.power();x.upload(M,v.input);
  g.program(src('panels.g7').replace('LI s7, 32768','LI s7, 98304'),{waves:4,irq:true});
  const ticket=229376;x.write(M+ticket,0);configure(D.matrix({irq:true}));
  for(let j=0;j<2;j++)x.submit(j,{from:M,to:M+163840+32768*j,bytes:32768,irq:true,tag:75+j});
  w.n75_capture(3);g.command(1);command(1);
  const issued=[0,0],received=[],last=[0,0];
  pins.fill(0);pins[11]=(ticket/4)*65537;pins[13]=1;pins[17]=1;
  for(let i=0;i<30000&&received.length<1024;i++){
    pins[10]=+(issued[0]<512)|((issued[1]<512)<<1)|(2<<2)|(2<<4);
    x.step();
    for(let j=0;j<2;j++){
      const taken=pins[37]>>j&1,reply=pins[37]>>(2+j)&1;
      assert.equal(reply,last[j]);last[j]=taken;issued[j]+=taken;
      if(reply)received.push(pins[38+4*j]);
    }
  }
  pins.fill(0);
  assert.deepEqual(received.sort((a,b)=>a-b),Array.from({length:1024},(_,i)=>i));
  assert.deepEqual(x.download(M,8192).words,v.input);
  wait(()=>read(4));const record=a.trace(),stats=a.counters();
  H.verifyTrace({stats,record});assert(stats.irq&&stats.waits>0&&!stats.fault);
  wait(()=>g.read(4));const gs=g.counters();assert(gs.irq&&gs.wait>0&&!gs.fault);
  command(c.ack);g.command(2);
  for(let j=0;j<2;j++){
    x.wait(j);const q=x.completion(j);assert.equal(q.error,0);assert.equal(q.tag,75+j);
    assert.deepEqual(x.download(M+163840+32768*j,8192).words,v.input);
    assert.deepEqual(new Int32Array(x.download(M+32768+65536*j,16384).words.buffer),v.out);
  }
  assert.equal(d.status().dma,0);
  console.log('PASS N75 + G7 concurrent GEMM, two DMA copies, 1024 atomics and AXI4, stalls',stats.waits,gs.wait);
}
