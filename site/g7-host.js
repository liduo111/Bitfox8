// G7 host driver. No observer data can change register or SRAM contents.
const G7Host=(()=>{
  const browser=typeof module==='undefined',G=browser?G7:require('./g7.js');
  const X=browser?XMem:require('./xmem.js'),M=G.BASE;
  function check(ok,text){if(!ok)throw Error(text)}
  function attach(w){
    const x=X.attach(w),memory=w.memory.buffer;
    const read=i=>x.read(M+4*i);
    const write=(i,v)=>x.write(M+4*i,v);
    const command=v=>write(3,v);
    function power(){
      x.power();
      check((x.read(0x40002008)&128)&&read(0)===0x47373031&&read(1)===0x70000,'需要 V7.0 的 G7 模型');
    }
    function program(input,options={}){
      const image=typeof input==='string'?G.assemble(input):input;
      const {words,waves=image.waves,budget=image.budget}=Object.assign({},image,options);
      check(words?.length>0&&words.length<=256&&Number.isInteger(waves)&&waves>=1&&waves<=4,
            '程序长度或驻留组数量无效');
      check(Number.isInteger(budget)&&budget>=1&&budget<16777216,'G7 运行周期上限无效');
      const upload=x.measure(()=>{
        command(8);
        write(7,waves|(options.irq?256:0));write(8,budget);
        for(const word of words)write(6,word);
        check(read(5)===words.length,'G7 装载长度不符');
        for(let i=0;i<words.length;i++)check(read(256+i)===(words[i]>>>0),'G7 指令回读不一致 · '+i);
      },true);
      return {image,waves,budget,clocks:upload.cycles,codeBytes:words.length*4};
    }
    function trace(){
      const p=w.g7_capture(0),meta=new Uint32Array(memory,p,8);
      const [n,m,k,lost,missed,truncated]=meta;
      const timeline=new Uint32Array(memory,p+32,n*4).slice();
      const data=new Int32Array(memory,w.g7_vectors(),m*65).slice();
      const saved=new Uint8Array(memory,w.g7_packed(),k*72).slice();
      return view({length:n,count:m,packs:k,lost,missed,truncated,timeline,data,saved});
    }
    function profile(cycles){
      check(w.g7_profile,'当前模型不支持整段性能分析');
      const header=new Uint32Array(memory,w.g7_profile(),4+2048+12*128);
      check(header[0]===cycles&&!header[2],'性能记录与芯片计数不一致');
      const width=2**header[1],size=Math.ceil(cycles/width);
      check(size<=128,'性能时间窗尺寸无效');
      return {cycles,width,pcs:header.slice(4,2052),bins:header.slice(2052,2052+12*size)};
    }
    function counters(){
      const state=read(4);
      const [cycles,issued,vectors,beats,reads,writes,wait,overlap,barriers,dots,stalls,pc,...perWave]=
        Array.from({length:16},(_,i)=>read(12+i));
      check(cycles===issued+stalls&&issued===perWave.reduce((a,b)=>a+b,0),'G7 调度计数不符');
      // The only fetch outside a non-empty program whose low byte is
      // zero is a fallthrough past word 255. Branches target 0..255.
      const fault=(state>>>8)&15,lo=state>>>16&255;
      return {state,busy:!!(state&1),done:!!(state&2),irq:!!(state&4),prefetch:read(29),
              fault,faultPC:fault===1&&!lo?256:lo,faultWave:(state>>>24)&3,
              cycles,issued,vectors,beats,reads,writes,wait,overlap,barriers,dots,stalls,pc,perWave};
    }
    function execute({args=[],capture=7,traffic=false,allowFault=false}={}){
      check(args.length<=8&&args.every(n=>Number.isInteger(n)&&n>=0&&n<=0xffffffff),'参数需要 0 至 8 个无符号字');
      // Mode 0 disables sampling without clearing old rows. Arm an
      // unused bit to clear the buffer before an untraced launch.
      w.g7_capture(capture||8);
      let timing;
      try{
        timing=x.measure(()=>{
          args.forEach((arg,i)=>write(32+i,arg));
          command(1);
          for(let i=0;i<5600000;i++){
            const s=read(4);
            if(s&2)return s;
          }
          throw Error('G7 未返回完成状态');
        },!traffic);
      }finally{w.g7_capture(0)}
      const record=trace(),stats=counters();
      check(stats.done&&!stats.busy&&stats.state===timing.value,'G7 完成状态不稳定');
      if(stats.fault&&!allowFault){
        // A deadline can expire while all waves sleep or drain stores.
        const where=stats.fault<8?'W'+stats.faultWave+' PC '+stats.faultPC:'T '+stats.cycles;
        const err=Error('G7 · '+where+' · '+G.fault[stats.fault]);
        if(stats.fault<8)err.pc=stats.faultPC;
        err.stats=stats;err.record=record;throw err;
      }
      check(!(capture&1)||record.length+record.lost===stats.cycles,'G7 时钟轨迹不完整');
      if(capture&16)record.profile=profile(stats.cycles);
      return {stats,record,timing};
    }
    return {w,x,read,write,command,program,power,counters,execute,trace,profile};
  }
  function view({length:n,count:m,packs:k,lost,missed,truncated,timeline,data,saved}){
    const chunks=new DataView(saved.buffer);
    const writes=new Int32Array(n);writes.fill(-1);
    for(let j=0;j<m;j++)if(data[j*65]<n)writes[data[j*65]]=j;
    function at(cycle){
      if(cycle<0||cycle>=n||!Number.isInteger(cycle))throw RangeError('轨迹下标越界');
      const i=cycle*4,bits=timeline[i+2],extra=timeline[i+3],j=writes[cycle];
      return {clock:timeline[i],word:timeline[i+1],issue:!!(bits&2),mac:!!(bits&4),dot:!!(bits&8),
          read:!!(bits&16),store:!!(bits&32),reader:!!(bits&64),writer:!!(bits&128),
          stalled:!!(bits&256),write:!!(bits&512),pack:!!(bits&1024),bar:!!(bits&2048),
          mixed:!!(bits&0x40000000),fpFeed:!!(bits&0x10000000),fpWrite:!!(bits&0x20000000),op:bits>>>12&255,wave:bits>>>26&3,pc:extra>>>4&255,vd:extra>>>12&15,
          writeWave:extra>>>16&3,mathWave:extra>>>18&3,ready:extra>>>20&15,
          barrier:extra>>>24&15,active:extra>>>28,exception:extra&15,
          lanes:j<0?null:data.subarray(j*65+1,j*65+65)};
    }
    function packed(j){
      if(!Number.isInteger(j)||j<0||j>=k)throw RangeError('没有此分块');
      const bits=chunks.getUint32(j*72+4,true);
      return {clock:chunks.getUint32(j*72,true),wave:bits>>>26&3,part:bits>>>22&15,
              op:bits>>>12&255,bytes:saved.subarray(j*72+8,j*72+72)};
    }
    return {length:n,count:m,packs:k,lost,missed,truncated,at,packed,timeline,data,saved};
  }
  return {attach,view};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=G7Host;
