// Relay tests independent clients of the shared FoxRT queues with
// one XRAM image. Only the target writes tickets, device arguments,
// timestamps, completions and results. The caller checks them afterward.
const Relay=(()=>{
  const web=typeof module==='undefined',F=web?Fox3:require('./fox3.js');
  const {check}=web?MotionNet:require('./motion-net.js');
  function prepare(kernel,{seed=81,rounds=5,retry=false}={}){
    check(Number.isInteger(seed)&&seed>=0&&seed<=0xffffffff,'Relay seed');
    check(Number.isInteger(rounds)&&rounds>0&&rounds<=16,'Relay rounds 1..16');
    const gpu=F.compile(kernel).gpu,input=new Uint32Array(81920/4);
    input.set([gpu.words.length,rounds,Number(!!retry)]);
    input.set(gpu.words,256);
    const a=new Int8Array(input.buffer,16384,49152),w=new Int8Array(input.buffer,8192,4096);
    const filter=new Int32Array(input.buffer,65536,3072);
    let state=seed;
    const next=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state>>>24};
    for(let i=0;i<a.length;i++)a[i]=next()-128;
    for(let i=0;i<w.length;i++)w[i]=(next()&31)-16;
    for(let i=0;i<filter.length;i++)filter[i]=next()*128+next()-8192;
    return {input,gpu,a,w,filter};
  }
  function run(rt,{source,kernel,seed=81,rounds=5,width=3,retry=false,placement='auto',...options}){
    check(Number.isInteger(width)&&width>=1&&width<=3,'Relay width 1..3');
    const {input,gpu,a,w,filter}=prepare(kernel,{seed,rounds,retry});
    const all=(options.cores??4)===4;
    if(placement==='auto')placement=all?'split':'shared';
    const policy=['shared','split','grouped'].indexOf(placement);
    check(policy===0||all&&policy>0,'Relay placement requires 4 cores for split or grouped');
    const keys=width|(policy<<2);
    const r=rt.application({...options,source,keys,input,record:true,readback:[0,4096]});
    const {raw,cores,trace:{spans,counts:c}}=r;
    check(raw[7]===0x524c4159&&raw[1888]===3*cores,'queue retirement');
    check(!r.trace.cut,'Relay trace limit');
    check(!rt.device.p.g7_irq&&!rt.device.p.npu_irq&&!rt.device.p.m76_irq,'Relay interrupt leak');
    const commands=[],timeline=[],n=cores*rounds;
    for(let d=0;d<3;d++){
      const expected=n+Number(d===1&&retry),base=(7168+128*d)/4;
      const intervals=spans[4+d],used=new Set();
      check(intervals.length===expected&&raw[4+d]===expected&&raw[base]===expected&&
        raw[1889+d]===expected,'queue issue count '+d);
      check(raw.subarray(base+16,base+32).every(x=>!x),'ring not empty');
      const owner=h=>policy===2?{hart:d+1,client:h}:policy===1?
        {hart:1+((3*h+d)>>2),client:(3*h+d)&3}:{hart:h,client:d+1};
      function receipt(h,round,at,failed=false){
        const [ticket,posted,dispatch,complete]=raw.subarray(at,at+4);
        const order=(ticket-1)>>>2;
        check(order<expected&&!used.has(ticket)&&((ticket-1)&3)===d,'FIFO ticket '+ticket);
        used.add(ticket);
        const [begin,end]=intervals[order];
        // The broker may be preempted anywhere in the submission path.
        check(posted<=dispatch&&dispatch<=begin&&begin<end&&end<=complete&&
          complete<r.clocks.execution,'request timing '+ticket);
        timeline.push([begin,1],[end,-1]);
        commands.push({device:d,stream:h,...owner(h),round,order,ticket,posted,dispatch,begin,end,complete,failed});
        return ticket;
      }
      const failure=d===1&&retry?receipt(0,0,15360/4,true):0;
      for(let h=0;h<cores;h++){
        const {hart,client}=owner(h),slot=4*hart+client;
        const ix=32+d*16+h*4,desc=(4096+d*1024+slot*64)/4;
        let last=h===0?failure:0;
        for(let j=0;j<rounds;j++){
          const ticket=receipt(h,j,3072+256*d+16*j+4*h);
          check(ticket>last,'per-client order');last=ticket;
        }
        check(raw[ix]===last&&raw[ix+1]>0&&raw[ix+2]===Number(h===0&&!!failure)&&raw[ix+3]===rounds,
              'client receipt '+ix);
        check(!raw[desc]&&raw[desc+1]===last&&!raw[desc+2]&&raw[1920+slot]===1,'client retire '+ix);
      }
    }
    let peak=0,inFlight=0;
    for(const [,delta] of timeline.sort(([a,x],[b,y])=>a-b||x-y)){
      inFlight+=delta;peak=Math.max(peak,inFlight);
    }
    check(peak<=width&&!inFlight&&((peak===3)===(c.dmaBoth>0)),'issue width');
    commands.sort((a,b)=>a.begin-b.begin);
    // Verification reads are outside the timed 16 KiB receipt transaction.
    const expected=new Int32Array(3072);
    for(let i=0;i<192;i++)for(let j=0;j<16;j++){
      let x=0;
      for(let k=0;k<256;k++)x+=a[256*i+k]*w[256*j+k];
      expected[16*i+j]=x;
    }
    for(let h=0;h<cores;h++){
      const linear=rt.bus.read(81920+h*12288,3072).words;
      const scores=rt.bus.read(131072+h*12288,3072).words;
      const backup=rt.bus.read(180224+h*20480,5120).words;
      for(let i=0;i<3072;i++){
        check((linear[i]|0)===expected[i],'Relay projection '+i);
        check(scores[i]===Math.max(0,Math.min(127,(filter[i]+64)>>7)),'Relay GPU '+i);
      }
      check(raw[128+h*4]===12288&&backup.every((x,i)=>x===input[4096+h*32+i]),'Relay copy '+h);
    }
    return {...r,mode:'relay',seed,rounds,width,placement,keys,retry,peak,commands,deviceWords:gpu.words.length,verified:true};
  }
  return {prepare,run};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Relay;
