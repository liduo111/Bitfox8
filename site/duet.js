// Motion and an unrelated sample stream arrive in the same boot.
// One binary and one input except for policy word 10. The filter
// references never enter XRAM. No decisions are made by a host timer.
const Duet=(()=>{
  const placements=['serial','shared','split','stripe'];
  const check=(ok,what)=>{if(!ok)throw Error('Duet · '+what)};
  function link(motion,entry){
    const parts=motion.trim().split('void main() {');
    check(parts.length===2,'Motion entry');
    return parts.join('void video_task() {')+'\n\n'+entry;
  }
  function prepare(model,gpu,{samples=320,placement='stripe',seed=813}={}){
    const web=typeof module==='undefined';
    const N=web?MotionNet:require('./motion-net.js'),M=web?Motion:require('./motion.js');
    const policy=placements.indexOf(placement);
    check(Number.isInteger(samples)&&samples>=16&&samples<=432&&samples%16===0,'16..432 samples in multiples of 16');
    check(policy>=0,'serial, shared, split or stripe');
    check(Number.isInteger(seed)&&seed>=0&&seed<=4095,'seed 0..4095');
    const {pixels,labels}=M.batch(144,{scene:'street',seed});
    const {words:input}=N.input(model,gpu,pixels);
    input.set([policy,samples],10);
    const sensor=new Int32Array(input.buffer,26880,samples+4);
    let x=seed;
    for(let i=0;i<sensor.length;i++){
      x=(Math.imul(x,1664525)+1013904223)>>>0;
      // Triangular wave, independent noise and occasional impulses.
      const v=(Math.abs((i%96)-48)-24)*53+(x>>>23)-256+(i%41===20?1024:0);
      sensor[i]=Math.max(-2048,Math.min(2047,v));
    }
    check(sensor.byteOffset+sensor.byteLength<=N.map.pixels,'sample bounds');
    return {input,pixels,labels,sensor,policy,samples,placement,seed,
      readback:[N.map.out,2896+samples],gpu:{...gpu,waves:2,budget:1000000}};
  }
  function run(rt,{source,model,cores=4,quantum=2048,...options}){
    const N=typeof module==='undefined'?MotionNet:require('./motion-net.js');
    check(cores===4,'four CPUs required');
    const {input,pixels,labels,sensor,policy,samples,placement,seed,readback}=prepare(model,rt.gpu,options);
    const a=rt.application({...options,source,quantum,cores,input,keys:3,publication:true,readback});
    const {state,raw,clocks}=a,d=raw.subarray(2880,2896);
    const [videoEnd,size,mode,magic]=d;
    check(size===samples&&mode===policy&&magic===0x44554554,'completion record');
    check(videoEnd>0&&videoEnd<clocks.execution&&state[2]===144,'video completion');
    const intervals=[],filtered=new Int32Array(raw.slice(2896).buffer);
    let next=0;
    for(let h=1;h<=3;h++){
      const [start,end,lo,hi]=d.subarray(h*4,h*4+4);
      if(h<3&&policy!==3){check(!(start||end||lo||hi),'inactive filter');continue}
      check(lo===next&&lo<hi&&hi<=samples&&!(hi%4),'coverage');
      check(start>0&&start<end&&end<clocks.execution,'sensor time');
      intervals.push({h,start,end,lo,hi});next=hi;
    }
    check(next===samples,'missing samples');
    const sensorStart=Math.min(...intervals.map(t=>t.start)),sensorEnd=Math.max(...intervals.map(t=>t.end));
    if(!policy)check(sensorStart>=videoEnd,'serial ordering');
    for(let i=0;i<samples;i++){
      let sum=0;
      for(const [j,w] of [1,4,6,4,1].entries())sum+=sensor[i+j]*w;
      check(filtered[i]===Math.floor((sum+8)/16),'sample '+i);
    }
    const expected=N.infer(model,pixels),predictions=new Uint32Array(144),jobs=new Uint32Array(4);
    for(let i=0;i<144;i++){
      const r=raw.subarray(i*20,i*20+20);
      for(let j=0;j<16;j++)check((r[j]|0)===expected.scores[16*i+j],'video score '+i+'/'+j);
      predictions[i]=r[16];
      check(r[16]===expected.prediction[i]&&r[17]<(policy===2?3:4)&&r[18]===i,'clip '+i);
      check(r[19]>0&&r[19]<videoEnd,'clip timestamp');
      jobs[r[17]]++;
    }
    check(jobs.every((n,i)=>n===state[8+i]),'per-CPU totals');
    check(!rt.device.p.g7_irq&&!rt.device.p.npu_irq&&!rt.device.p.m76_irq,'unacknowledged IRQ');
    return {...a,mode:'duet',keys:3,deviceWords:rt.gpu.words.length,seed,placement,samples,intervals,
      sensor:new Int32Array(sensor),filtered,videoEnd,sensorStart,sensorEnd,jobs,count:144,verified:true,
      accuracy:N.score(predictions,labels)};
  }
  return {placements,link,prepare,run};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Duet;
