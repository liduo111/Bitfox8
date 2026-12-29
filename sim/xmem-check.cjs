// Host, native ports, interrupts and transfer oracles for the shipped RTL.
const assert=require('node:assert/strict'),fs=require('node:fs');
const X=require('../site/xmem.js'),B=require('../site/b32.js');
const {CTRL:V,BASE:M,END,ADD,SWAP,reg}=X;
const w=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports;
const x=X.attach(w),{d,pins:p,read,write,step}=x;
const stress=process.argv.includes('--stress');
let seed=0x2689;
function random(n){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return Math.floor(seed/4294967296*n)}
const image=Uint32Array.from({length:(END-M)/4},()=>random(2**32));
const bytes=new Uint8Array(image.buffer);
const fail=(a,value=0,mask=15,store=true,code=2)=>assert.equal(w.b32_access(a,value,mask,+store),code);
function upload(){assert.deepEqual(x.upload(M,image).blocks,64)}
function compare(){
  const download=x.download(M,image.length);
  assert.equal(download.blocks,64);
  for(let i=0;i<image.length;i++)assert.equal(download.words[i],image[i],'shared word '+i);
}
x.power();upload();compare();
assert.equal(read(0x40002008),0xf7); // B32 advertises G7 at bit 7
assert.equal(read(V+12),0x08041004);
fail(M-4,1,15,true,3);fail(END,0,0,false,3);fail(M+1);fail(V,42);fail(V+20,4);
// N75 now occupies 0x400..0x4ff. Check both ends and the next hole.
assert.equal(read(V+0x400),0x4e373501);assert.equal(read(V+0x404),0x70500);
fail(V+20,0,1);fail(V+0x4fc,0,0,false);fail(V+0x504,0,0,false);fail(ADD);fail(SWAP);
for(let i=0;i<64;i++){
  const k=(i>>4)*16384+(i&15),data=random(2**32);
  write(M+k*4,data,i&15);
  for(let b=0;b<4;b++)if(i&(1<<b))bytes[k*4+b]=data>>>(8*b);
  assert.equal(read(M+k*4),image[k]);
}
for(const k of [0,1,2,3,65535]){
  write(M+k*4,0xffffffff);assert.equal(read(ADD+k*4),0xffffffff);
  assert.equal(read(SWAP+k*4),0);assert.equal(read(M+k*4),1);image[k]=1;
}
for(const [offset,n] of [[4080,11],[0,1],[65536,3],[262128,4],[131056,8199]]){
  const a=Uint32Array.from({length:n},()=>random(2**32));
  x.upload(M+offset,a);image.set(a,offset/4);
  assert.deepEqual(x.download(M+offset,n).words,a);
}
compare();
console.log('PASS AXI4 all 256 KiB, 64 pages, split bursts, masks, atomics at both ends and decoder errors');

// Both DMA streams operate in disjoint destination partitions. Completion
// order *within* a channel is strict even if later jobs fail validation.
const normal=stress?2048:128;
let tails=0,filled=0,rows=0,moved=0;
for(let group=0;group<normal/8;group++){
  const jobs=[[],[]];
  for(let j=0;j<8;j++){
    const ch=j&1,n=random(500)+1,h=random(12)+1;
    const pitch=Math.ceil(n/16)*16;
    const srcPitch=pitch+16*random(4),dstPitch=pitch+16*random(4);
    const from=16*random(2048),to=(1+ch)*65536+16*random(3072);
    const tag=random(65536),irq=!!random(2),pattern=random(2**32),fill=random(4)===0;
    const cfg={from:M+from,to:M+to,bytes:n,rows:h,srcPitch,dstPitch,pattern,fill,tag,irq};
    jobs[ch].push(cfg);x.submit(ch,cfg);
    if(n%16)tails++;if(fill)filled++;
    rows+=h;moved+=h*n;
    for(let r=0;r<h;r++){
      const base=to+r*dstPitch;
      if(fill)for(let k=0;k<n;k++)bytes[base+k]=pattern>>>((k%4)*8);
      else bytes.copyWithin(base,from+r*srcPitch,from+r*srcPitch+n);
    }
  }
  for(const ch of [0,1]){
    assert.ok(read(reg(ch)+32)&4);
    fail(reg(ch)+28);
    for(const job of jobs[ch]){
      const state=x.wait(ch);
      assert.equal(!!(state&8),job.irq);
      const copy=x.completion(ch);
      assert.equal(copy.tag,job.tag);
      assert.equal(copy.error,0);assert.equal(copy.bytes,job.bytes*job.rows);
      const beats=Math.ceil(job.bytes/16)*job.rows;
      if(job.fill){
        assert.equal(copy.readWait,0);assert.equal(copy.cycles,beats+copy.writeWait);
      }else{
        // A stalled reader can overlap a draining FIFO. Neither source
        // nor sink can accept two beats in the same cycle.
        assert.ok(copy.cycles>=beats+2+Math.max(copy.readWait,copy.writeWait));
        assert.ok(copy.cycles<=beats+2+copy.readWait+copy.writeWait);
      }
    }
    assert.equal(read(reg(ch)+32),0);assert.equal(x.completion(ch),null);
  }
  if(group%64===0)compare();
}
compare();
console.log('PASS',normal,'seeded 2D copies and fills,',tails,'tails,',filled,'fills,',rows,'rows,',moved,'bytes, entire aperture including padding verified');

for(const ch of [0,1]){
  for(const [error,override] of [
    [1,{bytes:0}],[1,{bytes:0xfffffff0}],[1,{rows:0}],[1,{rows:4097}],
    [2,{from:M+1}],[2,{to:M+32772}],[2,{from:0}],[2,{to:0x1000}],[2,{from:V}],
    [2,{from:END}],[2,{to:SWAP}],[3,{rows:2,srcPitch:0x80000000,dstPitch:128}],
    [3,{rows:4,srcPitch:128,dstPitch:63}],[4,{from:END-16}],[4,{to:END-16}],
    [4,{rows:4096,srcPitch:262128,dstPitch:128}],[5,{from:M+32752}],[5,{to:M}],
    [5,{from:M+32784}]
  ]){
    const t=x.measure(()=>{
      x.submit(ch,{from:M,to:M+32768,bytes:64,irq:true,...override});
      assert.ok(x.wait(ch)&8);
      const r=x.completion(ch);assert.equal(r.bytes,0);assert.equal(r.error,error);
    });
    assert.equal(t.rows.flatMap(r=>r.requests).length,0);
    assert.equal(d.status().dma,0);
  }
  fail(reg(ch)+56,1);fail(reg(ch)+28,0x800);fail(reg(ch),0,1);
}
compare();
x.submit(0,{from:M,to:M+131072,bytes:131072,tag:9});
x.wait(0);assert.equal(x.completion(0).cycles,8194);image.copyWithin(32768,0,32768);
x.submit(1,{to:M,bytes:64,rows:4096,dstPitch:64,fill:true,pattern:0xa5541234});
x.wait(1);assert.equal(x.completion(1).bytes,262144);image.fill(0xa5541234);compare();
x.submit(0,{to:M,bytes:262144,fill:true,pattern:0x148fa2b4});
x.wait(0);assert.equal(x.completion(0).cycles,16384);image.fill(0x148fa2b4);compare();
console.log('PASS 38 invalid submissions with zero traffic, 128 KiB copy, 4096 rows, 256 KiB single-row fill');

// Only a CPU may stage and submit private copies. An AXI-Lite host cannot
// alter staged fields or consume CPU-owned results at a SHOW boundary.
function boot(lines){
  d.load(B.assemble(lines.join('\n')));d.launch();
}
boot(['LI r1,0x40006100','SW r0,r1,0','SHOW','LI r2,0x20000000','SW r2,r1,4',
      'LI r2,16','SW r2,r1,8','SW r0,r1,28','SHOW','HLT']);
assert.equal(d.run().rc,1);fail(reg(0)+4,M+128);fail(reg(0)+28);fail(reg(0)+56,2);
assert.equal(d.run().rc,1);x.wait(0);fail(reg(0)+56,1);assert.equal(x.completion(0,false).error,0);
assert.equal(d.run().rc,2);
d.launch();assert.equal(read(reg(0)+32),0);
d.write(16,3);
write(reg(1),M);
boot(['LI r1,0x40006200','SW r0,r1,0','HLT']);
assert.equal(d.run().fault,8);assert.equal(read(reg(1)),M);write(reg(1)+56,2);
for(const op of ['LH','LBU','SW']){
  boot(['LI r1,0x21000000',op+' r2,r1,0','HLT']);
  assert.equal(d.run().fault,8);
}
boot(['LI r1,0x40006100','LI r2,0x20000000','SW r2,r1,4','LI r2,262144',
      'SW r2,r1,8','LI r2,3','SW r2,r1,28','HLT']);
assert.equal(d.run().rc,2);
fail(B.BASE+16,1);fail(B.BASE+16,3);
x.wait(0);assert.equal(d.status().dma,1);d.launch();assert.equal(d.status().dma,0);
console.log('PASS CPU / host queue ownership, private endpoint guard, subword atomic traps, busy launch and relaunch cleanup');

// A real CPU ISR must see CAUSE 2, read the retained descriptor, pop
// exactly one completion and return to the interrupted polling loop.
x.power();
boot(['LI r1,0x40006100','LI r2,0x20000000','SW r2,r1,4',
      'LI r2,4096','SW r2,r1,8','LI r2,0x89abcdef','SW r2,r1,24',
      'LI r2,Handler','CSRW r2,VECTOR','MOVI r3,0','EI',
      'LI r2,0x637a0003','SW r2,r1,28','Loop: BEQ r3,r0,Loop','DI','HLT',
      'Handler: CSRR r3,CAUSE','SW r3,r0,0','LW r4,r1,36','SW r4,r0,4',
      'MOVI r4,1','SW r4,r1,56','IRET']);
assert.equal(d.run().rc,2);
assert.equal(d.peek(0),2);assert.equal(d.peek(4)>>>16,0x637a);
assert.equal(read(reg(0)+32),0);assert.equal(d.status().dma,0);
assert(x.download(M,1024).words.every(v=>v===0x89abcdef));
console.log('PASS B32 interrupt handler reads CAUSE 2 and completion tag, clears level and returns');

const F=require('../site/fox2.js');
const code=(body,decl='u8 buf[32] @ 0;')=>'use fabric; '+decl+' void main(){'+body+'}';
const rejected=[
  code('dma_load(buf,0,1);','u32 buf;'),
  code('dma_load(buf,0,1);','u8 buf[16] @ 4;'),
  code('dma_store(buf[0],0,1);'),
  code('dma_gather(buf,0,1,16,17);'),
  code('dma_scatter(buf,0,1,16,0);'),
  code('dma_gather(buf,0,1,32,16);'),
  code('dma_gather(buf,0,1,16,65536);'),
  code('dma_scatter(buf,0,65536,16,32);'),
  code('u32 w=16;dma_gather(buf,0,1,w,16);'),
  code('__fx_mmio_write(0x4000611c,1);'),
  code('u32 v=__fx_mmio_read(0x40006120);'),
  code('__fx_pull(0,0,16,1);'),
  'void main(){dma_wait(0);}'
];
for(const src of rejected)assert.throws(()=>F.compile(src),e=>e.line>0&&e.column>0,src);
function runFox(src,options={}){
  const unit=F.compile(src,options);
  d.load(unit);d.launch();
  return d.run();
}
for(const stmt of ['shared_read(1);','shared_write(262144,1);','shared_ticket(3);',
  'dma_wait(0);','dma_ready(2);','dma_load(buf,8,0);','dma_store(buf,262128,0);',
  'dma_load(buf,0,65536);','dma_fill(2,0,32,0);','dma_copy(1,0,16,17);',
  'dma_scatter(buf,262112,1,16,32);']){
  assert.equal(runFox(code(stmt)).fault,6,stmt);
}
for(const options of [{},{optimize:false},{compact:true}]){
  x.write(M+12,0xeeeeeeee);
  const script=code(`
    shared_write(128,0);
    if(shared_ticket(128)!=0 || shared_ticket(128)!=1 || shared_read(128)!=2) trap();
    shared_write(132,0);
    if(!shared_try_lock(132) || shared_try_lock(132)) trap();
    shared_unlock(132);
    for (u32 k=0;k<15;k++) buf[k]=u8(2*k);
    dma_store(buf,0,17);
    if(dma_wait(0)!=17) trap();
    dma_fill(1,32,16,0xdcdcdcdc);
    dma_copy(1,0,32,15);
    dma_wait(1); dma_wait(1);
    buf[3]=90;
    dma_load(buf,32,65535);
    if(dma_wait(0)!=65535 || buf[3]!=6 || guard!=77) trap();
    if(shared_read(44)!=0xdc1c1a18 || shared_read(12)!=0xee1c1a18) trap();
  `,'use memory(64); u8 buf[15] @ 0; u8 guard @ 15 = 77;');
  assert.equal(runFox(script,options).rc,2);
  assert.equal(read(M+132),0);
}
console.log('PASS Fox fabric type checks, private helper isolation, runtime traps, atomic ordering, tagged 15-byte transfers and guards');
