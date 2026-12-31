// Measurements from actual pre-edge pins. The scalar oracle and DDR
// target are outside the model. No host-side estimate supplies a clock.
const M76Runs=(()=>{
  const web=typeof module==='undefined';
  const H=web?M76Host:require('./m76-host.js'),DD=web?M76DDR:require('./m76-ddr.js');
  const F=web?FabricRuns:require('./fabric-runs.js'),N=web?N75:require('./n75.js');
  const R=web?N75Runs:require('./n75-runs.js'),NH=web?N75Host:require('./n75-host.js');
  const {X,CTRL,COPY,pop,check}=H,FLOW=CTRL+0x700,BASE=N.BASE;
  const same=(a,b,label)=>{
    check(a.length===b.length,label+' length');
    for(let i=0;i<a.length;i++)check(a[i]===b[i],label+' ['+i+']');
  };
  function measure(x,work,{limit=65536,sample=null}={}){
    let trace=new Uint32Array(Math.min(2048,limit)*8),length=0;
    const activity=new Uint16Array(limit);
    const total=new Array(16).fill(0),banks=new Array(16).fill(0);
    let both=0,saturated=0,active=0,peak=0;
    x.write(CTRL+20,3);
    x.observe((p,clock)=>{
      const e=p.m76_events;
      if(length<limit){
        if(length*8===trace.length){
          const next=new Uint32Array(Math.min(limit*8,trace.length*2));next.set(trace);trace=next;
        }
        trace.set(e,length*8);
        activity[length]=p.running|p.g7_busy<<1|p.npu_busy<<2|p.xbusy<<3|p.m76_busy<<5|
          (p.m_ddr_rvalid&p.m_ddr_rready)<<9|(p.m_ddr_wvalid&p.m_ddr_wready)<<10|
          (p.npu_busy&(p.npu_events[1]>>>31))<<11|p.g7_mac<<12|p.commit<<13|
          (p.s_mem_rvalid&p.s_mem_rready)<<14|(p.s_mem_wvalid&p.s_mem_wready)<<15;
      }
      const [m,c,a,v,t]=e;
      const r=m&255,w=m>>>8&255;
      const masks=[r,w,m>>>16,m>>>24,c&15,c>>4&15,c>>8&15,(c>>20)&~(c>>16)&15,
        a>>12&63,a>>18&63,v>>16&15,v>>24&15,v>>20&15,v>>28&15,t>>16,t>>>24];
      for(let i=0;i<16;i++){total[i]+=pop(masks[i]);banks[i]+=m>>i&1}
      both+=+(!!r&&!!w);saturated+=+(r===255&&w===255);active+=+!!(m&0xffffff);
      peak=Math.max(peak,16*(pop(r)+pop(w)));
      if(sample)sample(p,clock,length);
      length++;
    });
    let timing;
    try{timing=x.measure(work)}finally{x.observe(null)}
    x.write(CTRL+20,0);
    const counts=x.counters();
    check(timing.cycles===length,'clock window');
    same(total,counts.total,'MMIO totals');same(banks,counts.reads.concat(counts.writes),'bank counters');
    same([both,saturated,active],[counts.both,counts.saturated,counts.active],'utilization counters');
    return {trace:trace.slice(0,length*8),activity:activity.slice(0,length),dropped:Math.max(0,length-limit),
      clocks:length,counts,peak,readBytes:total[0]*16,writeBytes:total[1]*16,
      value:timing.value};
  }
  function pair(x,pitch,rows=128,paired=false){
    check(Number.isInteger(pitch)&&pitch>0&&pitch%16===0&&Number.isInteger(rows)&&
          rows>0&&pitch*rows<=65536,'rectangle');
    x.power();
    const cases=[0,1].map(ch=>{
      const from=X+ch*65536,to=from+131072,q=CTRL+256*(ch+1);
      const input=F.pattern(pitch*rows/4,13+ch),expected=F.pattern(input.length,120+ch);
      x.tileUpload(from,input);x.tileUpload(to,expected);
      for(let j=0;j<rows;j++){
        const i=j*pitch/4;expected.set(input.subarray(i,i+4),i);
      }
      x.stage(q,[from,to,16,rows,pitch,pitch,0]);
      return {to,q,expected};
    });
    const m=measure(x,()=>{
      if(paired)x.write(H.PAIR,(10<<16)|6);
      else cases.forEach(({q},i)=>x.write(q+28,((i+1)<<16)|2));
      cases.forEach(({q})=>x.wait(q+32));
    });
    let lost=0;
    const engines=cases.map(({to,q,expected},i)=>{
      const v=x.read(q+36),bytes=x.read(q+40),cycles=x.read(q+44);
      const readWait=x.read(q+48),writeWait=x.read(q+52);
      check(v>>>16===i+1&&!(v&240)&&bytes===16*rows,'DMA result');
      x.write(q+56,1);
      lost+=readWait+writeWait;
      same(x.tileDownload(to,expected.length).words,expected,'DMA rectangle / guards');
      return {bytes,cycles,readWait,writeWait};
    });
    check(m.readBytes===rows*32&&m.writeBytes===rows*32,'DMA traffic');
    return {...m,pitch,rows,engines,lost,paired,bytes:rows*32};
  }

  function copy(x,bytes=131072,wide=true){
    check(Number.isInteger(bytes)&&bytes>=1&&bytes<=131072,'copy size');
    x.power();
    const base=wide?COPY:CTRL+256,to=X+131072,n=Math.ceil(bytes/128)*32;
    const source=F.pattern(n),dest=F.pattern(n,909);
    x.tileUpload(X,source);x.tileUpload(to,dest);
    x.stage(base,[X,to,bytes,1,0,0,0]);
    const m=measure(x,()=>{
      x.write(base+28,65536+(wide?1:2));x.wait(base+32);
    });
    const tag=x.read(base+36),moved=x.read(base+40),engine=x.read(base+44);
    const readWait=x.read(base+48),writeWait=x.read(base+52);
    check(tag>>>16===1&&!(tag&240)&&bytes===moved,'copy result');
    x.write(base+56,1);
    new Uint8Array(dest.buffer).set(new Uint8Array(source.buffer,0,bytes));
    same(x.tileDownload(to,n).words,dest,'copy payload / guards');
    return {...m,bytes,wide,engine,readWait,writeWait,rate:bytes/engine};
  }

  function full(x,bytes=131072,tile=true){
    check(Number.isInteger(bytes)&&bytes>=128&&bytes<=131072&&!(bytes%128),'duplex size');
    x.power();
    const n=bytes/4,source=F.pattern(n,175),input=F.pattern(n,701),dest=new Uint32Array(n);
    x.tileUpload(X,input);x.tileUpload(X+131072,new Uint32Array(n));
    const m=measure(x,()=>(tile?x.tile:x.axi)({from:X,to:X+131072,source,dest}).clocks);
    same(dest,input,'duplex read');
    same(x.tileDownload(X+131072,n).words,source,'duplex write');
    check(m.readBytes===bytes&&m.writeBytes===bytes&&m.clocks===m.value,'duplex counters');
    return {...m,bytes,tile,rate:2*bytes/m.clocks};
  }

  // Three independent blocking scalar drivers. Revisit the same region
  // with a one-word rotation, forcing both shared and private reuse.
  function peers(x,lines=128,steps=1024,traffic=false){
    check([16,128,512].includes(lines)&&Number.isInteger(steps)&&steps>0&&steps<=8192,'working set');
    const {p}=x;
    x.power();
    const src=F.pattern(4*lines,357),load=F.pattern(8192,451);
    x.tileUpload(X,src);if(traffic)x.tileUpload(X+131072,load);
    const served=[0,0,0],indices=[0,0,0],finished=[0,0,0];
    let row=0,returning=0,previous=0;
    function drive(){
      if(traffic&&!p.tile_rd){p.tile_ra=1024+(row&255);p.tile_rd=255}
      x.step();
      if(returning)for(let i=0;i<32;i++)if((returning>>>(i>>2))&1)
        check(p.tile_value[i]===load[32*(previous&255)+i],'competing read');
      returning=p.tile_rgrant;previous=row;
      p.tile_rd&=~returning;
      if(returning&&!p.tile_rd)row++;
    }
    const m=measure(x,()=>{
      const start=x.now;
      while(served.some(v=>v<steps)){
        check(x.now-start<steps*40,'core liveness');
        for(let i=0;i<3;i++)if(served[i]<steps&&!(p.peer_valid>>i&1)){
          const j=served[i],idx=((j+4*i)%lines)*4+((j/lines+i)&3);
          indices[i]=idx;
          p.peer_word[i>>1]=p.peer_word[i>>1]&~(65535<<(16*(i&1)))|idx<<(16*(i&1));
          p.peer_valid|=1<<i;
        }
        drive();
        for(let i=0;i<3;i++)if(p.peer_ready>>i&1){
          check(p.peer_dout[i]===src[indices[i]],'peer data '+i);
          p.peer_valid&=~(1<<i);served[i]++;finished[i]=x.now-start;
        }
      }
      // Drain the accepted vector replies and the last partial request.
      while(p.tile_rd)drive();
      if(returning){
        x.step();
        for(let i=0;i<32;i++)if(returning>>>(i>>2)&1)
          check(p.tile_value[i]===load[32*(previous&255)+i],'last competing read');
      }
    });
    const [,,,,l1,l2,requests]=m.counts.total;
    check(requests===3*steps,'peer count');
    return {...m,steps,traffic,lines,finished,scalar:Math.max(...finished),l1,l2,requests};
  }
  function ddr(x,bytes=65536,options={}){
    check(Number.isInteger(bytes)&&bytes>0&&bytes<=131072,'DDR size');
    x.power();
    const target=DD.create(options);
    const n=Math.ceil(bytes/128)*32,source=F.pattern(n,1305),input=F.pattern(n,118);
    const to=X+131072,dram=0x40000;
    target.words.set(input);target.bytes.fill(170,dram,dram+n*4);
    x.target(target);x.tileUpload(X,source);x.tileUpload(to,new Uint32Array(n).fill(0xdddddddd));
    x.stage(H.DDR,[0,to,bytes,1,0,0]);x.stage(H.DDR+128,[dram,X,bytes,1,0,0]);
    const m=measure(x,()=>{
      x.write(H.DDR+28,65537);x.write(H.DDR+128+28,131073);
      x.wait(H.DDR+32);x.wait(H.DDR+128+32);
    });
    const engines=[x.completion(H.DDR),x.completion(H.DDR+128)];
    check(target.idle()&&engines.every((a,i)=>a&&!a.error&&a.tag===i+1&&a.bytes===bytes),'DDR result');
    const dest=x.tileDownload(to,n).words;
    const src=new Uint8Array(source.buffer),dst=new Uint8Array(dest.buffer);
    for(let j=0;j<dst.length;j++){
      check(dst[j]===(j<bytes?target.bytes[j]:221),'DDR ingress '+j);
      check(target.bytes[dram+j]===(j<bytes?src[j]:170),'DDR egress '+j);
    }
    x.target(null);
    return {...m,engines,bytes,axi:target.stats,rate:2*bytes/m.clocks};
  }
  // Keep the existing V7.5 program, tensor layout and scalar oracle.
  // Staging, a sequential transfer and a concurrent flow have distinct
  // clock windows. With a flow, no overlapping phases are added together.
  function neural(x,f,route='flow',options={}){
    const {d,input}=f,stream=route==='flow',external=stream||route==='ddr';
    check(['axi','tile','ddr','flow'].includes(route),'path');
    const to=options.to??262144,from=options.from??0,at=X+d.y;
    x.power();
    const rows=x.read(BASE+8)>>>24;
    const dram=external?DD.create(options):null;
    if(external){
      x.target(dram);
      dram.words.set(input,from/4);dram.bytes.fill(173,to,to+d.words*4+128);
    }
    const control=v=>x.write(BASE+12,v);
    const stage=x.measure(()=>{
      control(8);x.stage(BASE+24,d.regs);
      if(stream)x.stage(FLOW,[from,to]);
      else if(external){
        x.stage(H.DDR,[from,X,input.byteLength,1,0,0]);
        x.stage(H.DDR+128,[to,at,d.words*4,1,0,0]);
      }
    });
    const sentinel=Math.min(32,(262144-d.y)/4-d.words);
    (d.y%128?x.upload:x.tileUpload)(at,new Uint32Array(d.words+sentinel).fill(0xdeadbeef));
    const quant=[],resident=new Uint8Array(16384);
    let up=0,down=0,run=0,raw,active=0,parallel=0,waiting=0,steps=0,overlap=0;
    let firstIssue=-1,lastIssue=-1,firstStore=-1,lastStore=-1;
    function sample(p,clock,i){
      const e=p.m76_events,z=e[3],r=z>>16&15,w=z>>24&15;
      if(stream){
        // Consumers inspect yesterday's state BEFORE committing either
        // producer. Track all 16 B stripes separately, even on stalls.
        for(let j=0;j<4;j++){
          if(r>>j&1)check(resident[(e[5]&4095)*4+j]===1,'N75 ahead of DMA');
          if(z>>>(20+j)&1)check(resident[(e[6]&4095)*4+j]===2,'DMA ahead of N75');
        }
        for(let j=0;j<4;j++){
          if(z>>>(28+j)&1)resident[(e[6]>>>12&4095)*4+j]=1;
          if(w>>j&1)resident[(e[5]>>>12&4095)*4+j]=2;
        }
      }
      if(!p.npu_busy)return;
      check(p.npu_events[0]===active++,'N75 clock order');
      if(p.npu_events[1]>>>31){
        if(firstIssue<0)firstIssue=i;
        lastIssue=i;steps++;
        if(z&0xf0f00000)overlap++;
      }
      if(w){
        if(firstStore<0)firstStore=i;
        lastStore=i;
      }
      if(r&&w)parallel++;
      if(p.npu_events[2]>>>31)waiting++;
      if(p.npu_quant)quant.push(p.npu_events[3],...p.npu_hidden);
    }
    const m=measure(x,()=>{
      if(stream){
        x.write(FLOW+8,5);
        const status=x.wait(FLOW+12);
        check(!(status&0xfff00)&&(status&7)===6,'flow status '+status.toString(16));
      }else{
        up=x.measure(()=>{
          if(external){x.write(H.DDR+28,65537);x.wait(H.DDR+32)}
          else{
            (route==='tile'?x.tileUpload:x.upload)(X,input);
            if(f.name==='matrix')x.write(X+98304,0); // V7.5 B32 ticket
          }
        }).cycles;
        run=x.measure(()=>{control(1);x.wait(BASE+16)}).cycles;
        down=x.measure(()=>{
          if(external){x.write(H.DDR+128+28,131073);x.wait(H.DDR+128+32)}
          else{
          const data=(route==='tile'&&at%128===0?x.tileDownload:x.download)(at,d.words);
            raw=new Int32Array(data.words.buffer);
          }
        }).cycles;
      }
    },{sample});
    const state=x.read(BASE+16);
    const n=Object.fromEntries(N.fields.map((key,i)=>[key,x.read(BASE+64+i*4)]));
    check((state&0xf03)===2&&n.cycles===active&&n.issues===steps&&n.waits===waiting,'N75 retirement');
    check(m.counts.total[10]===n.reads&&m.counts.total[11]===n.writes,'N75 grant count');
    let flow=null;
    if(stream){
      const [cycles,blocked,both,first,loaded,frontier,issued,inBytes,outBytes]=
        Array.from({length:9},(_,i)=>x.read(FLOW+16+i*4));
      check(issued===steps&&both===overlap&&loaded*64===input.byteLength&&
            frontier===Math.ceil((d.y+4*d.words)/64)&&inBytes===input.byteLength&&outBytes===4*d.words,
            'flow progress');
      flow={cycles,blocked,overlap,first,loaded,frontier};
      x.write(FLOW+8,2);
    }else if(external){
      for(let j=0;j<2;j++){
        const a=x.completion(H.DDR+128*j);
        check(a&&!a.error&&a.tag===j+1&&a.bytes===(j?d.words*4:input.byteLength),'DDR retire');
      }
    }
    if(external){
      check(dram.idle(),'DDR drain');
      raw=new Int32Array(dram.words.buffer,to,d.words).slice();
      check(dram.bytes.subarray(to+d.words*4,to+d.words*4+128).every(v=>v===173),'external guard');
      x.target(null);
    }
    if(sentinel){
      const words=x.download(at+d.words*4,sentinel).words;
      check(words.every((v,i)=>v===(!external&&f.name==='matrix'&&!i?0:0xdeadbeef)),'XRAM guard');
    }
    const hidden=NH.activations(d,{count:quant.length/9,values:Uint32Array.from(quant)});
    R.verify(f,raw,hidden,n.cycles);
    control(2);control(16);
    return {...m,route,task:f.name,rows,n,raw,hidden,flow,dram:dram?.stats??null,parallel,
      firstIssue,lastIssue,firstStore,lastStore,stage:stage.cycles,cold:stage.cycles+m.clocks,
      input:stream?null:up,run:stream?null:run,output:stream?null:down,
      bytes:input.byteLength+d.words*4,macs:d.macs};
  }
  return {measure,pair,copy,full,peers,ddr,neural,FLOW};
})();
if(typeof module!=='undefined')module.exports=M76Runs;
