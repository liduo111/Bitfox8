// End-to-end regressions against only public B32 subsystem pins.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const H=require('../site/m76-host.js'),M=require('../site/m76-runs.js');
const P=require('../site/m76-programs.js'),DD=require('../site/m76-ddr.js');
const D=require('../site/n75.js'),F=require('../site/fabric-runs.js'),R=require('../site/n75-runs.js');
const model=require('../experiments/digits/model.json'),test=fs.readFileSync('experiments/digits/test.bin');
const {X,CTRL,DDR,COPY,PERF}=H,S=M.FLOW,b=D.BASE,G=0x40006800;
const args=process.argv.slice(2),stress=args.includes('--stress'),large=args.includes('--r32');
const x=H.attach(fs.readFileSync(large?'generated/m76-r32.wasm':'generated/m76.wasm')),{p}=x;
let seed=765456;
function rnd(n){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return (seed>>>2)%n}
const data=(n,v=rnd(2**30))=>F.pattern(n,v);
function eq(a,b,where){
  assert.equal(a.length,b.length,where);
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])assert.fail(where+' ['+i+'] '+a[i]+' != '+b[i]);
}
const bad=(addr,value=0,wr=true,mask=15)=>x.tx(addr,value,wr,mask,2);
const mat=R.fixture('matrix',model,test);
function ranges(){
  const q=COPY,A=X+131072;
  x.power();
  const guards=data(65536);x.tileUpload(X,guards);
  for(const [base,errors] of [
    [q,[[X,A,0,1],[X,A,64,2049],[X,A,262145,1],[X+64,A,128,1],[X,A+64,64,1],
        [X,A,129,2,128,256],[X,A,128,2,129,128],[X,A,64,2,128,0],
        [X,X,1,1],[X,A,128,1025,128,128],[X,X+128,129,1],
        [A,X,128,2,131072,128],[X,A,128,2,128,131072]]],
    ...[DDR,DDR+128].map(v=>[v,[[0,X,1,0],[0,X,1,4097],[0,X,262145,1],
        [3,X,64,1],[0,0,64,1],[0,X,65,2,64,128],[0,X,1,2,65,64],[0,X,64,2,64,255],
        [0xffffffc0,X,65,1],[0xffffffc0,X,64,2,64,64],
        [0,X+262080,64,2,64,64],[64,X,64,3,0x80000000,64],[0,X,1,4096,64,128]]])
  ]){
    bad(base+56,1);bad(base+28,4);bad(base,19,true,1);bad(base+60,4);
    x.write(base,12);assert(x.read(base+32)&0x800);x.write(base+56,2);
    assert.equal(x.read(base+32),0);
    for(const [j,row] of errors.entries()){
      x.stage(base,row);x.write(base+28,0x170001);x.wait(base+32);
      const a=x.completion(base,false);
      assert.equal(a.error,j<3?1:j<5?2:j<8?3:4,JSON.stringify(row));
      assert.equal(a.tag,23);assert.equal(a.bytes,0);assert.equal(a.beats,0);
      assert(x.read(base+32)&8);x.write(base+56,1);assert.equal(x.read(base+32),0);
    }
    for(let i=0;i<4;i++){
      x.stage(base,[0,X,0,1]);x.write(base+28,(i<<16)|(i%2));
    }
    // Credits include unread completions. A rejected fifth command must
    // not alter the head, the interrupt bit or any preceding descriptor.
    assert.equal(x.read(base+32)&0x474,0x444);bad(base+28,0x70000);
    for(let j=0;j<4;j++){
      assert.equal((x.read(base+32)>>>3)&1,j&1);
      const a=x.completion(base);assert.equal(a.tag,j);assert.equal(a.error,1);
    }
    assert.equal(x.completion(base),null);
  }
  bad(PERF,3);bad(S+8,1);bad(S,1);
  eq(x.tileDownload(X,65536).words,guards,'preflight');
  console.log('PASS descriptor bounds, alignment, credit accounting, ordered IRQ and invalid MMIO');
}
function rectangles(){
  const A=X+131072;
  const N=stress?164:27;
  x.power();
  for(let i=0;i<N;i++){
    const fill=rnd(2),width=i<16?[1,3,4,15,16,17,31,32,47,48,63,64,65,127,128,129][i]:1+rnd(3200);
    const height=1+rnd(7),pitch=128*(Math.ceil(width/128)+rnd(5)),step=128*(Math.ceil(width/128)+rnd(5));
    const [src,dst]=rnd(2)?[A,X]:[X,A],input=data(pitch*height/4),out=data(step*height/4);
    const source=new Uint8Array(input.buffer),dest=new Uint8Array(out.buffer);
    x.tileUpload(src,input);x.tileUpload(dst,out);
    const pattern=data(1)[0],tag=60000+i;
    if(fill)input.fill(pattern);
    for(let y=0;y<height;y++)dest.set(source.subarray(pitch*y,pitch*y+width),step*y);
    x.stage(COPY,[src,dst,width,height,pitch,step,pattern]);x.write(COPY+28,(tag<<16)|(fill<<1)|1);
    x.wait(COPY+32);
    const a=x.completion(COPY);
    assert.equal(a.tag,tag);assert.equal(a.error,0);assert.equal(a.bytes,width*height);
    assert.equal(a.beats,Math.ceil(width/128)*height);
    eq(x.tileDownload(dst,out.length).words,out,'2D copy '+i);
  }
  for(const [num,width,height] of [[2048,128,2048],[2048,262144,1],[2048,127,2048]]){
    x.stage(COPY,[0,X,width,height,0,128,0x77889900]);x.write(COPY+28,3);x.wait(COPY+32);
    const a=x.completion(COPY);
    assert.equal(a.error,0);assert.equal(a.beats,num);assert.equal(a.bytes,width*height);
    assert.equal(x.read(X+262140),0x77889900);
  }
  console.log('PASS',N+3,'2D copies, fills, tails, full-capacity and reverse-base transfers');
}
// An AXI master with independent backpressure. W arrives before AW.
// Data and response sidebands must remain stable until accepted.
function axi(){
  x.power();
  const N=stress?93:17;
  let together=0,blocked=0;
  for(let i=0;i<N;i++){
    const j=i%13,len=j===0?256:j<9?1+rnd(251):3;
    const input=data(len*4),guard=data(len*4),writes=data(len*4),be=Array.from({length:len},()=>rnd(65536));
    x.tileUpload(X,input);x.tileUpload(X+131072,guard);
    const invalid=j===9||j===10||j===11;
    const a=j===9?0x20100000:j===10?X+4096-16:j===11?X+2:X;
    const error=j===9?3:invalid?2:0;
    const malformed=j===12;
    p.s_mem_awid=9;p.s_mem_arid=11;
    p.s_mem_awaddr=a+131072;p.s_mem_araddr=a;
    p.s_mem_awlen=p.s_mem_arlen=len-1;
    p.s_mem_awsize=p.s_mem_arsize=4;p.s_mem_awburst=p.s_mem_arburst=1;
    p.s_mem_arvalid=1;p.s_mem_awvalid=0;
    let r=0,w=0,done=false,lastR=null,lastB=null;
    for(let k=0;k<4000&&(r<len||!done);k++){
      if(k===3)p.s_mem_awvalid=1;
      if(w<len&&(!k||rnd(4))&&!p.s_mem_wvalid){
        p.s_mem_wvalid=1;p.s_mem_wstrb=be[w];p.s_mem_wlast=+(w===(malformed?1:len-1));
        p.s_mem_wdata.set(writes.subarray(w*4,w*4+4));
      }
      p.s_mem_rready=+(rnd(10)<5);p.s_mem_bready=+(rnd(8)<2);
      x.step();
      if(p.s_mem_arready)p.s_mem_arvalid=0;
      if(p.s_mem_awready)p.s_mem_awvalid=0;
      const z=p.m76_events[2];
      together+=+(!!(z&(1<<14))&&!!(z&(1<<20)));
      if(p.s_mem_wvalid&&p.s_mem_wready){
        if(!error&&(!malformed||w===0))for(let b=0;b<16;b++)if((be[w]>>b)&1)
          new Uint8Array(guard.buffer)[w*16+b]=new Uint8Array(writes.buffer)[w*16+b];
        w++;p.s_mem_wvalid=0;
      }
      if(lastR)assert(p.s_mem_rvalid);
      if(lastB)assert(p.s_mem_bvalid);
      if(p.s_mem_rvalid){
        assert.equal(p.s_mem_rresp,error);assert.equal(p.s_mem_rid,11);
        assert.equal(p.s_mem_rlast,+(r===len-1));
        eq(p.s_mem_rdata,error?[0,0,0,0]:input.subarray(4*r,4*r+4),'AXI read');
        if(p.s_mem_rready)r++;
        lastR=!p.s_mem_rready;blocked+=+lastR;
      }
      if(p.s_mem_bvalid){
        assert.equal(p.s_mem_bresp,malformed?2:error);assert.equal(p.s_mem_bid,9);
        lastB=!p.s_mem_bready;
        if(!lastB)done=true;
      }
    }
    assert(done&&r===len&&w===len);
    eq(x.tileDownload(X+131072,guard.length).words,guard,'AXI WSTRB');
  }
  assert(together>100&&blocked>100);
  console.log('PASS AXI128',N,'bidirectional bursts,',together,'simultaneous grants,',blocked,'stalls');
}
function faults(){
  const failure={r:0x905,id:0x907,last:0x906,b:0x50,bid:0x70,timeout:0x800,mid:0x800};
  for(const which of Object.keys(failure)){
    const target=DD.create({stalls:21});
    x.power();let inject=false;
    x.target({after:target.after,before(p,t){
      target.before(p,t);
      if(inject)return;
      if(p.m_ddr_rvalid&&target.stats.r===84&&['r','last','id'].includes(which)){
        if(which==='r')p.m_ddr_rresp=2;
        else if(which==='id')p.m_ddr_rid=2;
        else p.m_ddr_rlast^=1;
        inject=true;
      }
      if(p.m_ddr_bvalid&&['b','bid'].includes(which)){
        if(which==='b')p.m_ddr_bresp=3;else p.m_ddr_bid=3;
        inject=true;
      }
    }});
    x.write(b+12,8);x.stage(b+24,mat.d.regs);
    if(which==='timeout'||which==='mid')x.write(b+52,which==='timeout'?10:724);
    x.stage(S,[0,262144]);target.words.set(mat.input);target.bytes.fill(171,262144);
    x.write(S+8,5);
    bad(b+12,4);bad(b+16,0,false);bad(DDR+28,1);bad(S+8,2);
    const status=x.wait(S+12,2,2,4000);
    assert.equal(status>>>8,failure[which],which);
    assert.equal(status&7,6);assert.equal(p.m76_irq,8);
    const published=x.read(S+36)*64-32768;
    assert(published>=0&&published<=65536&&target.idle());
    if(which==='mid')assert(published>0&&published<65536);
    if(which==='timeout')assert.equal(published,0);
    if(which==='b'||which==='bid')assert.equal(published,65536);
    eq(target.words.subarray(65536,65536+published/4),new Uint32Array(mat.out.buffer,0,published/4),which);
    assert(target.bytes.subarray(262144+published).every(v=>v===171));
    x.write(S+8,2);assert.equal(x.read(S+12),0);
    assert.equal(x.read(DDR+32)|x.read(DDR+160),0);assert.equal(p.m76_irq,0);
    x.write(b+12,2);x.write(b+12,16);
  }
  console.log('PASS streamed error fencing, IDs, responses, last, NPU timeout, committed prefix and queue drain');
}
function flows(){
  x.power();
  x.write(b+12,8);x.stage(b+24,mat.d.regs);
  for(const [from,to] of [[0,32704],[0xffff8040,0],[0,0xffff0040]]){
    x.stage(S,[from,to]);bad(S+8,5);x.write(S+8,2);
  }
  x.stage(S,[0,262144]);x.write(DDR,0);bad(S+8,5);
  x.write(DDR+56,2);x.write(S+8,2);
  x.write(b+12,16);
  const cases=[[17,65,0,23],[33,48,16,5],[1,1,0,1],[64,256,0,128],[255,193,24,16],[26,128,0,3],
               [64,64,0,64],[129,1,0,7],[85,129,23,17],[49,189,64,40]];
  for(let i=0;i<(stress?34:3);i++){
    const [m,k,h,n]=cases[i]??[1+rnd(177),1+rnd(256),rnd(2)?1+rnd(47):0,1+rnd(71)];
    const d=D.layout({m,k,h,n,shift:h?9:0,bias:h>0||!!(i%3),relu:!!(i&1)});
    const input=data(d.inputBytes/4),z=D.reference(d,input);
    const q=M.neural(x,{d,input,...z,name:'custom'},'flow',
      {from:i%2?4032:64,to:262144+64*rnd(64),stalls:rnd(56),latency:1+rnd(128),duplex:!!(i%2)});
    eq(q.hidden,z.hidden,'hidden activation');
    assert.equal(q.n.issues,D.estimate(d,q.rows).issues);
    assert.equal(q.dram.r*64,d.inputBytes);
  }
  for(const n of (stress?[1,2,3,4,9,17,33,501,1999,2000]:[1,10,2000])){
    const f=R.fixture(String(n),model,test);
    const q=M.neural(x,f,'flow',{from:4032,to:266176,stalls:31,latency:84});
    assert.equal(q.dram.w,Math.ceil(n*48/64));
  }
  console.log('PASS arbitrary streamed GEMM, MLP, BXF9, 4 KiB splits and tail guards');
}
function busy(){
  // Reset mid-flight discards old protocol state. The external target
  // resets with the bridge, as required by the hardware reset contract.
  x.power();const d=DD.create();x.target(d);
  x.submit(false,{remote:0,local:X,bytes:131072});
  for(let i=0;i<96;i++)x.step();
  assert(p.m76_busy&1);assert(d.stats.ar>0);
  bad(0x40005010,3);
  x.power();
  for(const a of [DDR,DDR+128,COPY])assert.equal(x.read(a+32),0);
  assert.equal(x.read(S+12)|p.m76_busy|p.m76_irq,0);
  const q=P.pipeline(x,stress?8:2,{peers:stress?1024:100,stalls:37,latency:66});
  assert(q.overlap>0&&q.total===q.jobs+q.peers*3);
  console.log('PASS B32 stream firmware,',q.jobs,'independent matrices,',q.total,'unique tickets');
}
function lockstep(){
  const q0=CTRL+256,q1=CTRL+512;
  x.power();
  const door=H.PAIR;
  assert.equal(x.read(door),0);
  bad(door,0);
  x.stage(q0,[X,X+131072,8192,1,0,0,0]);
  assert.equal(x.read(door),1);bad(door,0);
  assert.equal(x.read(q0+32)&0x70,0);
  x.stage(q1,[X+65536,X+196608,8192,1,0,0,0]);
  assert.equal(x.read(door),3);bad(door,0,true,7);
  x.write(door,0,0);assert.equal(x.read(door),3);
  x.write(door,0xfffe0003);bad(door,0);
  assert.equal(x.read(door),0);x.wait(q0+32);x.wait(q1+32);
  assert.equal(p.xirq,3);
  const a=x.read(q0+36),z=x.read(q1+36);
  assert.equal(a,3);assert.equal(z,0x3fff0002);
  x.write(q0+56,1);x.write(q1+56,1);
  // Software path, separate owners, and the top 14-bit command tag.
  P.boot(x,'use fabric; void main(){dma_prepare(0,0,131072,8192);dma_prepare(1,65536,196608,8192);'+
    'dma_post_pair(16383,1);if(dma_wait(0)!=16383||dma_wait(1)!=1)trap();}');
  const s=data(2048),t=data(2048);
  x.tileUpload(X,s);x.tileUpload(X+65536,t);
  P.run(x,0,20000);
  eq(x.tileDownload(X+131072,2048).words,s,'pair from CPU 0');
  eq(x.tileDownload(X+196608,2048).words,t,'pair from CPU 1');
  for(const pitch of [16,48,64,112,128,240,256,480,512]){
    const q=M.pair(x,pitch,128,true);
    assert.equal(q.lost,0);assert.equal(q.engines[0].cycles,q.engines[1].cycles);
  }
  console.log('PASS atomic dual submit, masks, tagged completion, CPU program and independent destinations');
}
function main(){
  ranges();rectangles();axi();faults();flows();busy();lockstep();
  const rgb=require('../site/m76-fields.js').run(x,fs.readFileSync('site/fields.fox2','utf8'));
  assert.equal(rgb.clocks,3044);assert.equal(rgb.parallel,683);assert.equal(rgb.bytes,45792);
  console.log('PASS RGB888, 96 strided rows, 215 bursts, full XRAM and 1 MiB DDR image');
  const q=P.concurrent(x);
  assert.equal(q.workers,q.activity.reduce((s,v)=>s+((v&255)===255),0));
  assert.equal(q.verified,262144);
  console.log('PASS B32 + G7 + N75 + five DMA engines + AXI + tile + acc + peers,',
              q.workers,'joint busy clocks,',q.clocks,'window, all',q.verified,'bytes');
  console.log('PASS M76 R'+(large?32:16)+(stress?' stress':' smoke'));
}
main();
