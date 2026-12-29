// Thin AXI-Lite / AXI4 driver. All results are downloaded from XMEM.
// The optional trace is a read-only copy of the pre-edge RTL pins.
const N75Host=(()=>{
  const browser=typeof module==='undefined',D=browser?N75:require('./n75.js');
  const X=browser?XMem:require('./xmem.js'),M=X.BASE,C=D.command;
  function check(ok,text){if(!ok)throw Error('N75 · '+text)}
  // Register 30 advances only after the final stripe of a 64 B line.
  // BXF9 lines are contiguous. Dense jobs drain by panel then by row,
  // so a row is safe only once its LAST panel has committed. The last
  // block can have fewer rows than the physical array.
  function readyWords(d,rows,lines){
    check(Number.isInteger(lines)&&lines>=0&&lines<=Math.ceil(d.words/16),'commit count');
    if(d.digit)return Math.min(d.words,16*lines);
    const panels=d.pitch/16;
    const base=Math.floor(lines/(rows*panels))*rows;
    const height=Math.min(rows,d.m-base);
    return (base+Math.max(0,lines-base*panels-height*(panels-1)))*d.pitch;
  }
  // Independent of readyWords. Prove the observed P5 request for every
  // line follows its write on P1..P4, even when a stripe was stalled.
  function verifyReadback({descriptor:d,traffic:t,stats:s}){
    check(!t.dropped&&t.cycles===s.combined,'incomplete stream trace');
    const state=new Uint8Array(d.words/4);
    const writes=new Uint8Array(t.cycles),reads=new Uint8Array(t.cycles);
    let first=-1,last=-1,simultaneous=0,count=0;
    for(const row of t.rows){
      // Inspect P5 before P1..P4 so a store on the same clock cannot
      // accidentally validate an early read.
      for(let j=row.requests.length-1;j>=0;j--){
        const q=row.requests[j];
        const i=(q.addr-M-d.y)/16;
        if(q.port===5){
          check(q.op===0&&state[i]===1,'read before commit or duplicate read');
          if(q.accepted){
            if(first===-1)first=row.cycle;
            last=row.cycle;count++;
            reads[row.cycle]=1;state[i]=2;
          }
        }else if(q.port>=1&&q.port<=4&&q.op===1&&q.accepted){
          check(state[i]===0,'duplicate or stray output');
          writes[row.cycle]++;state[i]=1;
        }
      }
      if(reads[row.cycle]&&writes[row.cycle])simultaneous++;
    }
    check(count===state.length&&state.every(x=>x===2),'missing readback');
    return {first,last,count,simultaneous,writes,reads};
  }
  function attach(w){
    const x=X.attach(w),read=i=>x.read(D.BASE+4*i),write=(i,v)=>x.write(D.BASE+4*i,v);
    const command=op=>write(3,op);
    function power(){
      x.power();
      check(read(0)===D.ID&&read(1)===0x70500,'ABI');
      const rows=read(2)>>>24,peak=read(5);
      check(rows*64===peak,'array geometry');
      return {rows,peak};
    }
    function configure(d,reuse=false){
      return x.measure(()=>{
        if(!reuse)command(C.claim);
        else{
          const s=read(4);
          check((s&0x39)===0x38,'resident weights unavailable');
          if(s&2)command(C.ack);
        }
        d.regs.forEach((v,i)=>write(i+6,v));
      },true).cycles;
    }
    function counters(){
      const state=read(4),stats={state,busy:!!(state&1),done:!!(state&2),irq:!!(state&4),
        fault:state>>>8&15,resident:!!(state&32),reused:!!(state&64),rows:read(2)>>>24,peak:read(5)};
      D.fields.forEach((key,i)=>stats[key]=read(16+i));
      return stats;
    }
    function trace(){
      const memory=w.memory.buffer,p=w.n75_capture(0);
      const [length,count,lost,dropped]=new Uint32Array(memory,p,4);
      return {length,count,lost,dropped,events:new Uint32Array(memory,p+16,length*4).slice(),
        values:new Uint32Array(memory,w.n75_values(),count*9).slice()};
    }
    function execute({reuse=false,capture=3,traffic=false,allowFault=false}={},drain){
      w.n75_capture(capture||4);
      let timing;
      try{
        timing=x.measure(()=>{
          command(reuse?C.reuse:C.start);
          for(let i=0;i<5600000;i++){
            const s=read(4);
            if(s&2){
              if(drain&&!(s&0xf00))drain(true);
              return s;
            }
            if(drain)drain(false);
          }
          throw Error('N75 · timeout');
        },!traffic);
      }finally{w.n75_capture(0)}
      const record=trace(),stats=counters();
      check(stats.done&&!stats.busy&&stats.state===timing.value,'completion');
      if(stats.fault&&!allowFault)throw Object.assign(Error('N75 · fault '+stats.fault),{stats,record});
      check(!(capture&1)||record.length+record.lost===stats.cycles,'clock trace');
      check(!(capture&2)||record.count+record.dropped===stats.quantized,'epilogue trace');
      return {stats,record,timing};
    }
    function run(d,input,opts={}){
      const {reuse=false,ticket=false,guard=true,capture=3}=opts;
      check(input instanceof Uint32Array&&input.byteLength===d.inputBytes,'upload size');
      // Internal tensor-plan fast path. The immediately preceding job
      // left exactly these A rows at offset zero. Its output and model
      // begin after A, and the device must not be reset in between.
      const kept=opts.reuseInput?d.m*d.kp:0;
      if(kept)check(opts.resetDevice===false&&!reuse&&!ticket&&!d.digit&&
                    d.a===0&&d.w===kept&&kept<input.byteLength,'input residency');
      const geometry=!reuse&&opts.resetDevice!==false?power():null;
      const stream=!!opts.stream&&d.words>256;
      const rows=stream?(geometry?.rows??(read(2)>>>24)):0;
      const boot=configure(d,reuse),after=d.y+4*d.words;
      const extra=Math.min(4,(262144-after)/4);
      if(ticket)check(after===98304&&d.y===32768,'matrix ticket');
      if(guard)x.upload(M+d.y,new Uint32Array(d.words+extra).fill(0xdeadbeef));
      const up=x.measure(()=>{
        if(reuse){
          if(d.digit)x.upload(M,input.subarray(0,16));
          x.upload(M+d.a,input.subarray(d.a/4,(d.a+d.m*d.kp)/4));
        }else if(kept)x.upload(M+kept,input.subarray(kept/4));
        else x.upload(M,input);
        if(ticket)x.write(M+98304,0);
      },true);
      // Overlap AXI4 download with the still-running NPU. Poll only
      // public registers. Collect at least 1 KiB per early read and
      // finish on a page boundary when possible to avoid small tails.
      const partial=stream?{words:new Uint32Array(d.words),clocks:0,blocks:0}:null;
      let position=0,early=0;
      function drain(done){
        let end=done?d.words:readyWords(d,rows,read(30));
        if(!done){
          if(end-position<256)return;
          const page=(d.y/4+end)%1024;
          if(end-page>position)end-=page;
          early+=end-position;
        }
        if(end===position)return;
        check(end>position&&end<=d.words,'unsafe readback');
        const part=x.download(M+d.y+4*position,end-position);
        partial.words.set(part.words,position);position=end;
        partial.clocks+=part.clocks;partial.blocks+=part.blocks;
      }
      const {stats:s,record,timing}=execute({...opts,capture},stream?drain:null);
      check(!stream||position===d.words,'incomplete readback');
      const down=partial||x.download(M+d.y,d.words);
      if(guard&&extra)check(x.download(M+after,extra).words.every((v,i)=>v===(ticket&&!i?0:0xdeadbeef)),'output guard');
      const raw=new Int32Array(down.words.buffer);
      check(s.resident&&s.reused===reuse,'cache state');
      check(!record.lost&&!record.dropped,'observer capacity');
      const counts=D.estimate(d,s.rows,reuse);
      for(const [key,value] of Object.entries(counts))check(s[key]===value,key+' '+s[key]+' / '+value);
      // Disjoint host intervals. For streamed jobs "run" excludes the
      // concurrent download clocks. "cycles" always comes from the RTL.
      const run=timing.cycles-(stream?down.clocks:0),total=up.cycles+run+down.clocks;
      const stats={...s,boot,codeBytes:d.regs.length*4,input:up.cycles,run,
        output:down.clocks,total,cold:boot+total,macs:d.macs,macPerCycle:d.macs/s.cycles,
        useful:d.macs/(s.peak*s.cycles),occupancy:s.issues/s.cycles};
      if(opts.stream)Object.assign(stats,{earlyBytes:4*early,bursts:down.blocks,combined:run+down.clocks});
      if(kept)stats.retainedBytes=kept;
      const hidden=capture&2?activations(d,record):null;
      return {stats,record,raw,hidden,descriptor:d,traffic:timing};
    }
    return {w,x,read,write,command,power,configure,counters,execute,trace,run};
  }
  function activations(d,record){
    const out=new Uint8Array(d.m*d.h),seen=new Uint8Array(d.m*(d.hp/8));
    const bytes=new Uint8Array(record.values.buffer,record.values.byteOffset,record.values.byteLength);
    for(let i=0;i<record.count;i++){
      const tag=record.values[i*9],base=tag&8191,col=tag>>>13&7;
      check((tag>>>31)&&!(base&3)&&col*8<d.h,'hidden tag');
      for(let r=0;r<4;r++){
        if(base+r>=d.m){
          const off=i*36+4+r*8;
          check(bytes.subarray(off,off+8).every(v=>v===0),'hidden row padding');
          continue;
        }
        const pos=(base+r)*(d.hp/8)+col;
        check(!seen[pos],'duplicate hidden row');seen[pos]=1;
        const at=i*36+4+r*8;
        out.set(bytes.subarray(at,at+Math.min(8,d.h-col*8)),(base+r)*d.h+col*8);
      }
    }
    check(seen.every(Boolean),'missing hidden row');
    return out;
  }
  // Reconcile all accepted lines and active clocks with the independent
  // register counters. A partial bank acceptance is never a full beat.
  function verifyTrace({stats:s,record:r}){
    check(!r.lost&&r.length===s.cycles,'incomplete trace');
    const measured=Object.fromEntries(D.fields.slice(1).map(k=>[k,0]));
    let finals=0;
    for(let t=0;t<r.length;t++){
      const p=4*t,a=r.events[p+1],b=r.events[p+2],c=r.events[p+3];
      check(r.events[p]===t&&(a&0x800000),'clock order');
      const req=b>>>12&15,take=b>>>16&15,store=b>>>28&1;
      check(!(take&~req)&&!!(req&~take)===!!(b>>>31),'bank protocol');
      const issue=a>>>31;
      measured.issues+=issue;measured.tiles+=a>>>28&1;
      measured.second+=issue&(a>>>29);measured.quantized+=c>>>31;
      measured.waits+=b>>>31;measured.overlap+=issue*+!!take;
      measured.preload+=a>>>24&1;measured.starved+=a>>>27&1;measured.blocked+=a>>>26&1;
      measured.highWater=Math.max(measured.highWater,b>>>23&31);
      measured.busReads+=b>>>30&1;measured.busWrites+=b>>>29&1;
      for(let i=0;i<4;i++)measured[store?'writes':'reads']+=take>>>i&1;
      finals+=c>>>27&1;
    }
    for(const [key,value] of Object.entries(measured))check(value===s[key],'trace '+key);
    check(finals===1&&(r.events[r.events.length-1]&0x8000000),'last write');
    return measured;
  }
  return {attach,activations,verifyTrace,readyWords,verifyReadback};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=N75Host;
