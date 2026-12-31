// Bootable BFX2 firmware and G7 programs, using the same public channels
// as a system integrator. External memory contains only inputs at reset.
const M76Programs=(()=>{
  const web=typeof module==='undefined';
  const H=web?M76Host:require('./m76-host.js'),M=web?M76Runs:require('./m76-runs.js');
  const DD=web?M76DDR:require('./m76-ddr.js'),R=web?N75Runs:require('./n75-runs.js');
  const B=web?B32:require('./b32.js'),C=web?Fox2:require('./fox2.js');
  const K=web?Fox3:require('./fox3.js'),N=web?FoxNN:require('./fox-nn.js');
  const {X,check}=H,G=0x40006800,L=0x40005000;
  const file=name=>web?files[name]:require('node:fs').readFileSync(__dirname+'/'+name,'utf8');
  function boot(x,source){
    const image=B.image(C.compile(source));
    const upload=x.measure(()=>{
      x.write(L+4,image.header);
      for(const v of image.words)x.write(L+8,v);
      x.write(L+12,0xb1660000|image.crc);x.write(L+16,1);
      for(let k=0;k<4100&&!x.p.ready;k++)x.step();
      check(x.p.ready,'B32 boot');
    });
    return {boot:upload.cycles,codeBytes:4*image.words.length,image};
  }
  function run(x,buttons,limit){
    const {p}=x;
    p.buttons=buttons;
    let shows=0;
    const t=x.measure(()=>{
      for(let i=0;i<limit;i++){
        p.fire=+!p.running;
        x.step();
        if(p.show)shows++;
        if(p.halted||p.fault)break;
      }
    });
    p.fire=0;
    check(!p.fault&&p.halted,'B32 fault '+p.fault+' PC '+p.pc);
    return {cycles:p.cycles,retired:p.retired,shows,run:t.cycles};
  }
  function pipeline(x,jobs=8,options={}){
    check(Number.isInteger(jobs)&&jobs>0&&jobs<=8,'job count');
    const {p}=x,dram=DD.create(options),at=114688;
    const stages=Array.from({length:jobs},(_,i)=>R.fixture('matrix',null,null,13+i));
    x.power();x.target(dram);
    dram.bytes.fill(173);
    for(const [i,f] of stages.entries())dram.words.set(f.input,i*8192);
    const {boot:load,codeBytes}=boot(x,options.source??file('m76.fox2'));
    x.write(X+at,0);
    const peers=options.peers??0;
    check(Number.isInteger(peers)&&peers>=0&&peers<=10000,'ticket count');
    const counts=[0,0,0],tickets=[],durations=[],corners=[],out=[];
    let active=0,overlap=0;
    const m=M.measure(x,()=>{
      if(peers){
        p.peer_valid=7;p.peer_op=42;p.peer_be=4095;
        p.peer_word.set([(at>>2)|((at>>2)<<16),at>>2]);p.peer_din.fill(1);
      }
      const cpu=run(x,jobs-1,500000);
      for(let i=0;i<peers*40&&p.peer_valid;i++)x.step();
      return cpu;
    },{sample(p,clock,i){
      if(p.npu_busy)active++;
      if(p.commit&&p.npu_busy)overlap++;
      if(p.show)out.push(i);
      if(p.tx_valid&&p.tx_owner!==2&&!p.tx_write){
        if(p.tx_addr===X+at+0x1000000)tickets.push(p.tx_data);
        if(p.tx_addr===M.FLOW+16)durations.push(p.tx_data);
        if(p.tx_addr===X+32768)corners.push(p.tx_data);
      }
      for(let j=0;j<3;j++)if((p.peer_ready&p.peer_valid)>>j&1){
        tickets.push(p.peer_dout[j]);
        if(++counts[j]===peers)p.peer_valid&=~(1<<j);
      }
    }});
    const total=jobs+3*peers;
    check(!p.peer_valid&&tickets.length===total&&x.read(X+at)===total,'ticket total');
    tickets.sort((a,b)=>a-b);
    check(tickets.every((v,i)=>v===i),'ticket order');
    check(m.value.shows===jobs&&corners.length===jobs&&durations.length===jobs,'stream count');
    for(const [i,f] of stages.entries()){
      const raw=new Int32Array(dram.words.buffer,262144+i*65536,16384);
      R.verify(f,raw,[],0);
      check(corners[i]===(raw[0]>>>0),'post-stream L1');
    }
    check(dram.bytes.subarray(262144+jobs*65536,786432).every(v=>v===173),'matrix guard');
    check(dram.bytes.subarray(786432,786432+65533).every((v,i)=>v===[0x67,0x5a,0xa5,0x76][i&3])&&
          dram.bytes.subarray(786432+65533,786432+65536).every(v=>v===173),'byte tail');
    check(dram.idle()&&overlap>0,'completion');
    x.target(null);
    return {...m,jobs,codeBytes,boot:load,cpu:m.value,peers,total,durations,out,active,overlap,
      dram:dram.stats,bytes:jobs*98304,macs:jobs*128**3};
  }
  function kernel(f){
    return f.d.digit?N.classifier({waves:f.waves,fused:true,aligned:f.d.m%8===0}).kernel:
      K.compile(file('panels.fox3')).gpu;
  }
  function program(x,f,k=kernel(f)){
    const rd=i=>x.read(G+4*i),wr=(i,v)=>x.write(G+4*i,v);
    const load=x.measure(()=>{
      wr(3,8);wr(7,f.waves);wr(8,k.budget);
      for(const w of k.words)wr(6,w);
      check(rd(5)===k.words.length,'G7 length');
      for(let i=0;i<k.words.length;i++)check(rd(256+i)===(k.words[i]>>>0),'G7 image '+i);
    });
    return {stage:load.cycles,codeBytes:k.words.length*4};
  }
  function gpu(x,f,route='tile',image=kernel(f)){
    check(['tile','axi'].includes(route),'GPU interface');
    const {p}=x,{d,input}=f;
    x.power();
    const staged=program(x,f,image),at=X+d.y;
    x.tileUpload(at,new Uint32Array(d.words+4).fill(0xdeadbeef));
    let active=0,up=0,run=0,down=0,raw;
    const chunks=[0,0,0,0],hidden=new Uint8Array(f.hidden.length);
    const m=M.measure(x,()=>{
      up=x.measure(()=>{
        (route==='tile'?x.tileUpload:x.upload)(X,input);
        if(!d.digit)x.write(X+98304,0);
      }).cycles;
      run=x.measure(()=>{x.write(G+12,1);x.wait(G+16)}).cycles;
      down=x.measure(()=>{
        const data=(route==='tile'?x.tileDownload:x.download)(at,d.words);
        raw=new Int32Array(data.words.buffer);
      }).cycles;
    },{sample(p){
      if(!p.g7_busy)return;
      check(p.g7_events[0]===active++,'G7 events');
      if(!p.g7_pack)return;
      const flags=p.g7_events[2],id=flags>>>26&3,part=flags>>>22&15;
      const first=(id+Math.floor(chunks[id]/3)*f.waves)*8;
      check(chunks[id]++%3===part&&id<f.waves&&first*24<hidden.length,'G7 activation header');
      for(let i=0;i<64;i++){
        const pos=(first+(i>>3))*24+part*8+(i&7);
        const b=p.g7_bytes[i>>2]>>>(8*(i&3))&255;
        if(pos<hidden.length)hidden[pos]=b;
        else check(!b,'G7 row tail');
      }
    }});
    const status=x.read(G+16),cycles=x.read(G+48);
    const [issued,vectors,beats,reads,writes,wait,overlap,barriers,dots,stalls]=
      Array.from({length:10},(_,i)=>x.read(G+52+4*i));
    check(cycles===issued+stalls,'G7 schedule');
    const schedule={issued,vectors,beats,reads,writes,wait,overlap,barriers,dots,stalls};
    check((status&0xf03)===2&&active===cycles,'G7 status '+status.toString(16));
    check(chunks.reduce((a,b)=>a+b)===Math.ceil(hidden.length/192)*3,'G7 hidden count');
    R.verify(f,raw,hidden,cycles);
    check(x.download(at+4*d.words,4).words.every((v,i)=>v===(!d.digit&&!i?0:0xdeadbeef)),'G7 guard');
    x.write(G+12,2);x.write(G+12,16);
    return {...m,...staged,task:f.name,route,cycles,schedule,input:up,run,output:down,
            cold:staged.stage+m.clocks,raw,hidden,macs:d.macs};
  }
  // Fill the shared aperture with simultaneous producers that own disjoint
  // destinations. All of them use the SAME read-only input matrix. Check
  // every byte after the last response, including untouched padding.
  function concurrent(x){
    const {CTRL,COPY,DDR}=H,b=0x40006400,mat=R.fixture('matrix');
    const F=web?FabricRuns:require('./fabric-runs.js');
    let seed=765456;
    const data=n=>F.pattern(n,(seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>2);
    function eq(a,b,where){
      check(a.length===b.length,where+' length');
      for(let i=0;i<a.length;i++)if(a[i]!==b[i])check(false,where+' ['+i+']');
    }
    const {p}=x;
    x.power();
    const cpu=boot(x,'use fabric; void main(){ for(u32 j=0;j<48;j++){ if(shared_read((j & 7)*16)!=shared_read((j & 7)*16))trap(); } }');
    const dram=DD.create({latency:37,duplex:true,stalls:22}),U=16384;
    const flat=data(65536);
    flat.set(mat.input);
    x.tileUpload(X,flat);
    dram.words.set(data(U/4));
    x.target(dram);
    program(x,mat);
    const desc=mat.d.regs.slice();desc[6]=6*U;
    x.write(b+12,8);x.stage(b+24,desc);
    x.stage(DDR,[0,X+10*U,U,1,0,0]);x.stage(DDR+128,[65536,X,2*U,1,0,0]);
    for(const [i,q] of [COPY,CTRL+256,CTRL+512].entries())x.stage(q,[X,X+(11+i)*U,U,1,0,0,0]);
    const write=data(U/4-32),tile=data(U/4),read=new Uint32Array(write.length);
    let checks=0,workers=0,started=false,returned=0,off=0,back=0,served=0,previous=0;
    const m=M.measure(x,()=>{
      x.write(G+12,1);x.write(b+12,1);
      x.write(DDR+28,1);x.write(DDR+128+28,1);
      x.write(COPY+28,1);x.write(CTRL+284,2);x.write(CTRL+540,2);
      p.peer_valid=7;p.peer_word.set([0x40000,8]);
      p.acc_valid=3;p.acc_op=4;p.acc_word=65504<<16;
      p.acc_din.set([17,25,39,41],4);p.acc_be=0xffff0000;
      p.fire=1;started=true;
      x.axi({to:X+15*U,source:write,from:X,dest:read});
      x.wait(b+16);x.wait(G+16);
      for(const q of [DDR,DDR+128,COPY,CTRL+256,CTRL+512])x.wait(q+32);
      for(let i=0;i<6000&&(!p.halted||off<128||returned||p.acc_valid||p.peer_valid);i++)x.step();
      check(!p.fault&&p.halted&&p.retired>0&&off===128&&served===512,'concurrent progress');
      started=false;
    },{sample(p){
      if(!started)return;
      p.fire=0;
      if(p.npu_busy&&p.g7_busy&&p.running&&p.xbusy===3&&(p.m76_busy&7)===7)workers++;
      if(returned)for(let i=0;i<32;i++)if((returned>>(i>>2))&1)
        check(p.tile_value[i]===flat[32*previous+i],'concurrent tile');
      returned=p.tile_rgrant;previous=back;
      p.tile_rd&=~returned;p.tile_wr&=~p.tile_wgrant;
      if(!p.tile_rd&&returned)back++;
      if(!p.tile_wr&&p.tile_wgrant)off++;
      if(!p.tile_rd&&back<128){p.tile_ra=back;p.tile_rd=255}
      if(!p.tile_wr&&off<128){
        p.tile_wa=14*128+off;p.tile_be.fill(0xffffffff);p.tile_wr=255;
        p.tile_data.set(tile.subarray(32*off,32*off+32));
      }
      for(let i=0;i<3;i++)if(p.peer_ready>>i&1){
        check(p.peer_dout[i]===flat[4*i],'concurrent scalar');checks++;
      }
      if(checks>=2500)p.peer_valid&=~p.peer_ready;
      if(p.acc_rvalid&1)eq(p.acc_dout.subarray(0,4),flat.subarray(0,4),'acc');
      if(p.acc_ready&2)p.acc_valid&=1;
      if((p.acc_ready&1)&&++served===512)p.acc_valid&=2;
    }});
    check(back===128&&checks>=2500&&workers>50&&dram.idle()&&cpu.boot>0,'concurrent coverage');
    check((x.read(b+16)&0xf03)===2&&(x.read(G+16)&0xf03)===2,'concurrent status');
    eq(read,flat.subarray(0,write.length),'AXI full-duplex read');
    eq(dram.words.subarray(16384,24576),mat.input,'DDR co-run store');
    flat.set(mat.out,8192);flat.set(mat.out,24576);
    flat.set(dram.words.subarray(0,U/4),10*U/4);
    for(let i=11;i<=13;i++)flat.set(mat.input.subarray(0,U/4),i*U/4);
    flat.set(tile,14*U/4);flat.set(write,15*U/4);flat.set([17,25,39,41],65504);
    eq(x.tileDownload(X,65536).words,flat,'simultaneous producer output');
    x.target(null);
    return {...m,workers,checks,dram:dram.stats,verified:flat.byteLength};
  }
  return {boot,run,pipeline,kernel,program,gpu,concurrent};
})();
if(typeof module!=='undefined')module.exports=M76Programs;
