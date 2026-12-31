// Pin-level harness for the full Q8 / M76 / G7 / N75 system profile.
// A host uploads an image and input tensors, starts the team once, then
// only samples output pins until every task exits. Verification readback
// and the independent reference are outside all reported clock windows.
const FoxRuntime=(()=>{
  const web=typeof module==='undefined';
  const H=web?Q8Host:require('./q8-host.js'),OS=web?FoxOS:require('./foxos.js');
  const T=web?FoxTrace:require('./foxos-trace.js'),N=web?MotionNet:require('./motion-net.js');
  const M=web?Motion:require('./motion.js'),G=web?G7:require('./g7.js');
  const Transport=web?FoxTransport:require('./fox-transport.js');
  const {check,map}=N,bytes=a=>new Uint8Array(a.buffer,a.byteOffset,a.byteLength);
  function match(a,b,label){
    check(a.length===b.length,label+' size');
    for(let i=0;i<a.length;i++)if(a[i]!==b[i])
      throw Error(label+' ['+i+'] got '+a[i]+', expected '+b[i]);
  }
  // Capture the two on-chip hidden layers that never touch XRAM. Row
  // tags come from N75. G7 packs are tagged by wave and column number.
  function taps(pack){
    const {physical,waves}=pack;
    const h1=new Uint8Array(physical*256),h3=new Uint8Array(physical*64);
    const seen1=new Uint8Array(physical*8),seen3=new Uint8Array(physical);
    let first=0;
    const args=new Uint32Array(8);
    let places=[],cursors=[];
    function sample(p){
      if(p.device_write){
        const a=p.reg_offset,v=p.reg_value;
        if(a===0x424)first=(v-map.pixels)/256;
        if(a>=0x880&&a<0x8a0)args[(a-0x880)/4]=v;
        if(a===0x80c&&v===1){
          const offset=(args[0]-map.feature)/256,length=args[3],tile=args[6]||length;
          check(Number.isInteger(offset)&&offset>=0&&length>0&&offset+length<=physical&&
            !(length&7)&&!(tile&7),'G7 work window');
          places=Array.from({length:waves},()=>[]);cursors=Array(waves).fill(0);
          for(let i=0;i<length;i+=tile)
            for(let j=0;j<tile&&i+j<length;j+=8)places[(j/8)%waves].push(offset+i+j);
        }
      }
      if(p.npu_quant){
        const tag=p.npu_events[3],row=first+(tag&8191),part=tag>>>13&7;
        check((tag>>>31)&&row%4===0&&row>=0&&row+4<=physical*4,'N75 row tag');
        const i=row*2+part;
        check(!seen1[i],'duplicate N75 pack');seen1[i]=1;
        const packet=bytes(p.npu_hidden);
        for(let j=0;j<4;j++)h1.set(packet.subarray(8*j,8*j+8),(row+j)*64+part*8);
      }
      if(p.g7_pack){
        const meta=p.g7_events[2],wave=(meta>>>26)&3,part=(meta>>>22)&15;
        const row=places[wave]?.[Math.floor(cursors[wave]/8)];
        check(Number.isInteger(row)&&((meta>>>12)&255)===0x4c&&part===(cursors[wave]&7),'G7 pack tag');
        cursors[wave]++;
        check(!seen3[row+part],'duplicate G7 pack');seen3[row+part]=1;
        const packet=bytes(p.g7_bytes);
        for(let j=0;j<8;j++)h3.set(packet.subarray(8*j,8*j+8),(row+j)*64+part*8);
      }
    }
    function finish(){
      check(seen1.every(Boolean)&&seen3.every(Boolean),'missing hidden activations');
      return {h1,h3};
    }
    return {sample,finish};
  }
  function setup(resources){
    const {circuit,source,kernel,task,model}=resources;
    const device=H.attach(circuit),gpu=G.assemble(kernel),cache=new Map();
    const bus=Transport.attach(device);
    let loaded=null;
    function compile(kind,quantum=kind==='motion'?2048:512){
      check(kind==='motion'||kind==='task','compile target');
      const key=kind+'-'+quantum;
      if(!cache.has(key))cache.set(key,OS.compile(kind==='motion'?source:task,{quantum}));
      return cache.get(key);
    }
    function run(program,cores,keys,options,extra){
      const {audit=true,record=true,sample,limit=3000000,progress}=options;
      const monitor=T.attach(program,cores,{audit,record});
      const stats=device.run(cores,{keys,limit,progress,sample(p){
        monitor.sample(p);
        if(extra)extra.sample(p);
        if(sample)sample(p);
      }});
      const trace=monitor.finish(stats);
      check(!device.p.g7_busy&&!device.p.npu_busy&&!device.p.m76_busy&&!device.p.xbusy,'device left running');
      return {stats,trace};
    }
    function motion(options={}){
      const {cores=4,mode='stream',batch=16,quantum=2048,resident=false,reset=!resident,guard=true,
        port='dual',waves:requested=2,
        verify=true,capture=true,expectFailure=0,snapshot=false,seed=M.testSeed,scene='street',first=0}=options;
      const key=N.modes.indexOf(mode);
      check(key>=0,'mode');
      check(Number.isInteger(cores)&&cores>=1&&cores<=4,'1..4 workers');
      check(!snapshot||key,'DMA snapshot requires the accelerator driver');
      const program=compile('motion',quantum);
      const {pixels,labels}=options.pixels?options:M.batch(options.count??144,{seed,first,scene,order:options.order});
      check(['line','tile','dual'].includes(port),'transport');
      const pack=N.input(model,gpu,pixels,{...options,waves:requested,batch}),{count,physical,waves,words}=pack;
      // The resident path is explicit. It can only reuse a matching,
      // successfully completed image and the exact static device data.
      const constants=words.subarray(32,map.pixels/4);
      if(resident){
        check(!reset&&loaded&&device.p.published,'resident image unavailable');
        match(loaded.code,program.words,'resident BFX2');
        match(loaded.data,constants,'resident constants');
      }
      loaded=null;
      const extra=key&&capture?taps(pack):null;
      // Initialize canaries and poison destinations before starting the
      // timed transfer. None of these writes provide an expected result.
      if(reset)device.reset();
      const poison=0xa511ce5a;
      if(guard)bus.upload(map.feature,new Uint32Array((262144-map.feature)/4).fill(poison));
      const input=bus.submit(program,words,port,resident?map.pixels:0);
      const {load,upload,overlap}=input;
      const {stats,trace}=run(program,cores,key,options,extra);
      const mailbox=input.read(64,16),state=mailbox.words;
      const failure=state[3];
      check(failure===expectFailure,'device code 0x'+failure.toString(16)+', expected 0x'+expectFailure.toString(16));
      check(state[4]===(failure?0:0x4d344f4b),'publication marker');
      check(!device.p.g7_irq&&!device.p.npu_irq&&!device.p.m76_irq,'completion not acknowledged');
      const base=snapshot?map.snapshot:map.out;
      const result=failure?{words:new Uint32Array(),ticks:0}:input.read(base,count*20);
      const read=mailbox.ticks+result.ticks,execution=stats.clocks;
      const total=load+upload-overlap+stats.launch+execution+stats.drain+read;
      const clocks={load,upload,overlap,launch:stats.launch,execution,drain:stats.drain,read,total,
        cold:resident?null:total,warm:resident?total:null};
      const common={mode,cores,count,physical,batch,waves,clocks,state,stats,trace,failure,quantum,port,resident,
        words:program.words.length,snapshot,pixels,labels,verified:false,raw:result.words};
      if(failure)return common;
      const raw=result.words,scores=new Int32Array(count*16),predictions=new Uint32Array(count);
      const owners=new Uint8Array(count),times=new Uint32Array(count),jobs=new Uint32Array(4);
      for(let i=0;i<count;i++){
        const record=raw.subarray(20*i,20*i+20);
        scores.set(record.subarray(0,16),16*i);
        predictions[i]=record[16];owners[i]=record[17];times[i]=record[19];
        check(record[17]<cores&&record[18]===i&&record[19]>0&&record[19]<execution,'output tag '+i);
        jobs[owners[i]]++;
      }
      const paid=key?physical:count,c=trace.counts;
      match(jobs,state.subarray(8,12),'per-core output count');
      check(state[2]===count,'team completion count');
      const launches=key===0?0:key===3?1:Math.ceil(physical/batch);
      check(state[6]===launches&&state[7]===launches,'dispatch count');
      check(c.cpuDots===(key?32:4768)*count,'Q8 dot count');
      check(c.gpuMAC===(key?24*paid:0)&&c.npuIssue===(key?68*paid:0),'device MAC count');
      if(key===1)check(!c.both,'unexpected device overlap in serial schedule');
      if(key===3){
        check(c.waitRows===state[13]&&c.posts===state[14]&&c.posts===Math.ceil(physical/batch),'timeline counts');
        check(state[15]===map.feature+256*physical&&state[0]===physical,'timeline end');
      }
      const layers=extra?extra.finish():{};
      if(guard){
        const canary=addr=>check(device.read(addr,4).words.every(v=>v===poison),'output overrun at '+addr);
        canary(map.out+count*80);
        if(snapshot)canary(map.snapshot+count*80);
        if(key){
          if(physical<144){canary(map.feature+physical*256);canary(map.packed+physical*64)}
          canary(map.h4+physical*32);
        }
      }
      if(snapshot)match(raw,bus.read(map.out,count*20).words,'copy source');
      if(verify||capture){
        if(key){
          layers.feature=new Int32Array(bus.read(map.feature,physical*64).words.buffer);
          layers.packed=bytes(bus.read(map.packed,physical*16).words);
          const h4=bytes(bus.read(map.h4,physical*8).words);
          layers.h4=Uint8Array.from(h4,(_,i)=>h4[(i&~31)+N.physicalIndex(i%32)]);
        }
        if(verify){
          // Recompute from the pixel bytes sent to the chip, including
          // the padding of a final partial eight-row G7 wave.
          const expected=N.infer(model,bytes(words).subarray(map.pixels));
          match(scores,expected.scores.subarray(0,count*16),'scores');
          match(predictions,expected.prediction.subarray(0,count),'prediction');
          for(const [name,a] of Object.entries(layers))match(a,expected[name],name);
          common.verified=true;
        }
      }
      const accuracy=N.score(predictions,labels);
      loaded={code:program.words.slice(),data:constants.slice()};
      return {...common,accuracy,scores,predictions,
        times,owners,jobs,layers,usefulMAC:76288*count,issuedMAC:75776*paid+512*count};
    }
    function application(options={}){
      const {cores=4,quantum=512,source,keys=0,input=new Uint32Array(64),
        readback=[0,64],port='dual'}=options;
      check(Number.isInteger(cores)&&cores>=1&&cores<=4,'1..4 workers');
      check(Number.isInteger(keys)&&keys>=0&&keys<=0xffffffff,'keys');
      check(['line','tile','dual'].includes(port),'transport');
      check(input instanceof Uint32Array&&!(input.length%4)&&input.length<=65536,'XRAM image');
      const [start,size]=readback;
      check(Number.isInteger(start)&&start>=0&&!(start%16)&&Number.isInteger(size)&&
        size>=0&&!(size%4)&&start+size*4<=262144,'readback range');
      check(!(options.binary&&source!==undefined),'choose one program source');
      const program=options.binary?OS.restore(options.binary,{quantum}):
        source===undefined?compile('task',quantum):OS.compile(source,{quantum});
      loaded=null;
      device.reset();
      const x=bus.submit(program,input,port),{load,upload,overlap}=x;
      const {stats,trace}=run(program,cores,keys,options);
      const mail=options.publication?x.read(64,16):null;
      if(mail)check(mail.words[3]===0&&mail.words[4]===0x4d344f4b,'publication marker');
      const {words:raw,ticks}=x.read(start,size);
      const read=ticks+(mail?.ticks??0);
      const execution=stats.clocks;
      const total=load+upload-overlap+stats.launch+execution+stats.drain+read;
      return {mode:'tasks',port,cores,quantum,stats,trace,raw,state:mail?.words,words:program.words.length,
        clocks:{load,upload,overlap,launch:stats.launch,execution,drain:stats.drain,read,total,cold:total}};
    }
    const tasks=(options={})=>application({port:'line',...options});
    return {motion,tasks,application,compile,gpu,device,bus};
  }
  return {setup,match};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=FoxRuntime;
