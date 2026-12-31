// Experiments shared by the browser and the command-line acceptance tests.
// All reported times come from the B32 model. Scalar oracles only check data.
const FabricRuns=(()=>{
  const browser=typeof module==='undefined';
  const X=browser?XMem:require('./xmem.js');
  const F=browser?Fox2:require('./fox2.js');
  const {BASE:M,CTRL:V}=X;
  function check(ok,reason){if(!ok)throw Error(reason)}
  function same(a,b){
    check(a.length===b.length,'读回长度不符');
    for(let i=0;i<a.length;i++)check(a[i]===b[i],'读回不符 · '+i+' · '+a[i]+' ≠ '+b[i]);
  }
  function pattern(n,seed=13){
    return Uint32Array.from({length:n},()=>seed=(Math.imul(seed,1664525)+1013904223)>>>0);
  }
  function verify(trace,counts){
    check(!trace.dropped,'采样缓存已满');
    const ports=counts.ports.map(()=>({beats:0,wait:0,writes:0,peak:0,last:-2,streak:0}));
    const banks=[0,0,0,0],locks=[0,0,0,0];
    let active=0,local=0;
    for(const row of trace.rows){
      let touched=0;
      if(row.local)local++;
      for(let i=0;i<4;i++)if(row.lock&(1<<i))locks[i]++;
      for(const req of row.requests){
        const p=ports[req.port];
        if(req.accepted){
          check(!((touched|row.lock)&(1<<req.bank)),'同一个存储体在一拍内重复服务');
          touched|=1<<req.bank;banks[req.bank]++;p.beats++;p.writes+=+(req.op===1);
        }else{
          p.wait++;
          p.streak=p.last===row.cycle-1?p.streak+1:1;p.last=row.cycle;
          p.peak=Math.max(p.peak,p.streak);
        }
      }
      if(touched)active++;
    }
    same(banks,counts.banks);same(locks,counts.locks);
    check(active===counts.active&&local===counts.local,'采样与性能计数不一致');
    for(let i=0;i<8;i++)for(const key of ['beats','wait','writes','peak'])
      check(counts.ports[i][key]===ports[i][key],'端口 '+i+' 计数不符 · '+key);
    return counts;
  }
  function monitor(x,work){
    x.write(V+20,3);
    const trace=x.measure(work);
    x.write(V+20,0);
    const counts=verify(trace,x.counters());
    return {trace,counts};
  }
  function stages(input,run,collect,output,bytes){
    return {bytes,input,run,collect,output,total:input+run+collect+output};
  }
  function copy(x,bytes,wide){
    check(bytes>0&&bytes<=2048&&bytes%4===0,'对照传输长度超限');
    x.power();
    const n=bytes/4,src=wide?M:0x10000000,dst=src+2048,dma=0x40001000;
    const words=pattern(n),out=new Uint32Array(n);
    const upload=x.measure(()=>{
      if(wide)x.upload(src,words);
      else words.forEach((data,i)=>x.write(src+4*i,data));
    });
    const {trace,counts}=monitor(x,()=>{
      if(wide){
        x.submit(0,{from:src,to:dst,bytes,irq:true});
        x.wait(0);
      }else{
        [src,dst,n,1].forEach((v,i)=>x.write(dma+4*i,v));
        let state=1;
        for(let i=0;i<4096&&(state&1);i++)state=x.read(dma+12);
        check(state===2,'旧 DMA 未完成');
      }
    });
    check(x.d.status().dma===1,'中断未送达');
    const collect=x.measure(()=>{
      if(wide){
        const c=x.completion(0);
        check(c.tag===1&&!c.error&&c.bytes===bytes,'DMA 副本长度不符');
        return c;
      }
      check(x.read(dma+16)===n,'旧 DMA 计数不符');
      x.write(dma+12,2);
    });
    check(!x.d.status().dma,'中断未清除');
    const output=x.measure(()=>{
      if(wide)out.set(x.download(dst,n).words);
      else for(let i=0;i<n;i++)out[i]=x.read(dst+i*4);
    });
    same(out,words);
    return {wide,trace,counts,completion:collect.value,words:out,
            timing:stages(upload.cycles,trace.cycles,collect.cycles,output.cycles,bytes)};
  }
  // Same two independent rectangles in both layouts. Row starts either
  // all hit bank 0 (64 B pitch) or rotate through all banks (80 B).
  function pair(x,pitch,rows=128){
    check(Number.isInteger(pitch)&&pitch>0&&pitch%16===0&&Number.isInteger(rows)&&
          rows>0&&rows<=512&&pitch*rows<=65536,'行距或行数无效');
    x.power();
    const cases=[0,1].map(ch=>{
      const src=M+ch*65536,to=src+131072;
      const n=pitch*rows/4,input=pattern(n,13+ch),expected=pattern(n,120+ch);
      x.upload(src,input);x.upload(to,expected);
      for(let j=0;j<rows;j++){
        const i=j*pitch/4;expected.set(input.subarray(i,i+4),i);
      }
      const q=X.reg(ch);
      [src,to,16,rows,pitch,pitch,0].forEach((v,i)=>x.write(q+i*4,v));
      return {src,to,expected,q};
    });
    const {trace,counts}=monitor(x,()=>{
      cases.forEach(({q},i)=>x.write(q+28,((i+1)<<16)|2));
      x.wait(0);x.wait(1);
    });
    const completions=cases.map(({to,expected},i)=>{
      const c=x.completion(i);
      check(c&&c.tag===i+1&&c.bytes===16*rows&&!c.error,'双通道任务异常');
      same(x.download(to,expected.length).words,expected);
      return c;
    });
    const waits=counts.ports.reduce((v,p)=>v+p.wait,0);
    return {pitch,trace,counts,completions,rows,bytes:32*rows,waits};
  }
  function tickets(x,n=32,separate=false){
    check(n>0&&n<=2048&&Number.isInteger(n),'请求数量无效');
    x.power();
    x.write(M+12,0);x.write(M+28,0);
    const p=x.pins,log=[],received=[[],[]],issued=[0,0];
    const {trace,counts}=monitor(x,()=>{
      p.fill(0);
      p[11]=3|((separate?7:3)<<16);p[13]=1;p[17]=1;
      for(let i=0;i<n*6+8&&log.length<2*n;i++){
        p[10]=+(issued[0]<n)|(+ (issued[1]<n)<<1)|(2<<2)|(2<<4);
        x.step();
        for(let j=0;j<2;j++){
          if(p[37]&(1<<j))issued[j]++;
          if(p[37]&(4<<j)){
            const ticket=p[41+j*4];
            log.push({cycle:i,port:j+6,ticket});received[j].push(ticket);
          }
        }
      }
      p.fill(0);
    });
    const verifySeries=values=>same(values.slice().sort((a,b)=>a-b),Array.from({length:values.length},(_,i)=>i));
    check(received.every(a=>a.length===n),'原子操作未完成');
    if(separate)received.forEach(verifySeries);else verifySeries(received.flat());
    same([x.read(M+12),x.read(M+28)],separate?[n,n]:[2*n,0]);
    return {separate,n,log,received,trace,counts};
  }
  // Emit the high byte of every LCG state, as in the cartridge.
  function inputs(seed=13){
    return Int8Array.from({length:32768},()=>{
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed>>24;
    });
  }
  function matrix(input){
    const output=new Int32Array(16384);
    for(let r=0;r<128;r++)for(let c=0;c<128;c++){
      let s=0;
      for(let k=0;k<128;k++)s+=input[r*128+k]*input[16384+c*128+k];
      output[r*128+c]=s;
    }
    return output;
  }
  function tiles(x,source,{serial=false,seed=13,quadrants=false,standalone=false}={}){
    x.power();
    const {d}=x,f=F.compile(source),input=inputs(seed),gold=matrix(input);
    check(!standalone||seed===13,'自启动程序的种子固定为 13');
    const h=quadrants?32:16,n=128/h*4;
    const progress=new Int32Array(16384),timeline=[];
    const boot=x.measure(()=>{d.load(f);d.launch()});
    const up=x.measure(()=>{
      if(!standalone){x.upload(M,new Uint32Array(input.buffer));x.write(M+98304,0)}
    });
    let cpu=0,clock=0,finished=false;
    x.write(V+20,3);
    function next(){
      const job=timeline.length;
      check(!finished,'矩阵已经完成');
      const take=()=>d.run({held:(standalone?0:32)|+serial,clocks:4194304,budget:4194304});
      const trace=x.measure(take),s=trace.value;
      check(!trace.dropped&&s.rc===(job===n?2:1),'B32 未完成分块 · '+s.reason+' '+s.pc);
      const cycles=s.cycles-cpu;
      cpu=s.cycles;clock+=trace.cycles;
      if(job<n){
        const left=(job%4)*32,top=(job>>2)*h;
        for(let i=0;i<h*32;i++){
          const at=(top+(i>>5))*128+left+(i%32);
          progress[at]=d.peek(4*i);
          check(progress[at]===gold[at],'分块结果不符 · '+at);
        }
        timeline.push({job,left,top,cycles,clock,reads:trace.rows.filter(r=>r.requests.some(q=>q.port===1&&q.accepted)).length});
        return {trace,job,cycles,clock,top,left,done:false};
      }
      finished=true;x.write(V+20,0);
      const counts=x.counters();
      const down=x.download(M+32768,16384),actual=new Int32Array(down.words.buffer);
      same(actual,gold);same(progress,actual);
      check(d.peek(12288)===n&&x.read(M+98304)===(quadrants?16:8),'任务分配错误');
      const timing=stages(up.cycles,clock,0,down.clocks,98304);
      return {trace,done:true,counts,actual,stats:{serial,quadrants,tiles:n,cpu,
              retired:s.retired,stalls:s.stalls,codeBytes:f.words.byteLength,boot:boot.cycles,
              ...timing,local:counts.local,localWait:counts.localWait,corner:actual[0]}};
    }
    return {next,input,total:n,progress,timeline,build:f};
  }
  function batchInput(model,images){
    const n=images.length;
    check(n>0&&n<=2000&&model.shift===9&&model.weights.length===1776&&model.bias.length===34,'模型或样本数量错误');
    const words=new Uint32Array(512+16*n),raw=new Uint8Array(words.buffer);
    words[0]=0x39465842;words[1]=n;
    raw.set(model.weights,16);words.set(model.bias,448);
    images.forEach((values,i)=>{
      check(values.length===64&&values.every(v=>v>=0&&v<=63&&Number.isInteger(v)),'像素需要 0 到 63 的整数');
      raw.set(values,2048+64*i);
    });
    return words;
  }
  function infer(model,pixels){
    const dot=(a,off,bias)=>a.reduce((v,x,i)=>v+x*model.weights[off+i],bias);
    if(!pixels.some(Boolean))return {hidden:Array(24).fill(0),scores:Array(10).fill(0),prediction:10};
    const hidden=Array.from({length:24},(_,i)=>
      Math.min(127,Math.max(0,Math.floor(dot(pixels,i*64,model.bias[i])/2**model.shift+.5))));
    const scores=Array.from({length:10},(_,i)=>dot(hidden,1536+24*i,model.bias[24+i]));
    return {hidden,scores,prediction:scores.indexOf(Math.max(...scores))};
  }
  function batch(x,source,model,images,onImage){
    x.power();
    const {d}=x,f=F.compile(source),input=batchInput(model,images);
    const addr=f.layout.find(v=>v.name==='hidden').addr;
    const boot=x.measure(()=>{d.load(f);d.launch()});
    const upload=x.upload(M,input);
    const list=[];
    let run=0,trace;
    x.write(V+20,3);
    for(const image of images){
      const part=x.measure(()=>d.run());run+=part.cycles;
      if(!trace)trace=part;
      check(part.value.rc===1&&!part.dropped,'批次异常 · '+part.value.reason);
      const ref=infer(model,image);
      const hidden=Array.from({length:24},(_,i)=>d.peek(addr+4*(i>>2))<<(24-8*(i%4))>>24);
      same(hidden,ref.hidden);
      list.push({clocks:part.cycles,hidden,ref});
      if(onImage)onImage(list.length);
    }
    const last=x.measure(()=>d.run());run+=last.cycles;
    check(last.value.rc===2,'批次未停机');x.write(V+20,0);
    const counts=x.counters(),down=x.download(M+131072,12*images.length);
    const raw=new Int32Array(down.words.buffer);
    for(const [i,item] of list.entries()){
      const start=i*12;
      item.scores=Array.from(raw.subarray(start,start+10));
      item.prediction=raw[start+10];item.kernel=raw[start+11];
      same(item.scores,item.ref.scores);
      check(item.prediction===item.ref.prediction,'预测不符 · '+i);
    }
    const timing=stages(upload.clocks,run,0,down.clocks,input.byteLength+raw.byteLength);
    return {counts,boot:boot.cycles,timing,cpu:last.value.cycles,trace,list,raw,input,build:f};
  }
  return {copy,pair,tickets,pattern,inputs,matrix,tiles,batchInput,batch,infer,verify};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=FabricRuns;
