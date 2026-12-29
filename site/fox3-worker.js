// The editor runs in a disposable worker. New RTL state for every submission.
let files;
self.onmessage=event=>{
  let k;
  try{
    const {libs,chip,name,hand,model,test,tune}=event.data;
    let {source,waves,shape}=event.data;
    files=libs;
    const g=G7Host.attach(new WebAssembly.Instance(chip).exports);
    let tuning;
    if(tune){
      const chosen=FoxGallery.tune(g,name,shape,(trial,index)=>self.postMessage({trial,index}));
      const {plan,metrics,trials,objective}=chosen;
      source=plan.source;waves=plan.waves;
      if(name==='dense')shape.algorithm=plan.algorithm;
      tuning={metrics,trials,objective,source,shape};
    }
    const compiled=Fox3.compile(source,{waves});
    k=compiled.gpu;
    const Z=G7Runs;
    let result,control,reference,splitDiff=0,errors=0,compared=0,extra='',width=0,height=0;
    let floatOutput=false,plan;
    if(name==='dense'||name==='mlp'){
      const a=FoxGallery.build(name,{...shape,waves}),b=FoxGallery.build(name,{...shape,waves},false);
      plan=a;
      const input=FoxGallery.data(a);
      control=FoxBLAS.measure(g,b,input,{capture:0});
      result=FoxBLAS.measure(g,a,input,{kernel:k,capture:23});
      width=a.n;height=a.m;floatOutput=a.type!=='i8';
      result.raw=new Int32Array(result.values.buffer);
      reference=new Int32Array(control.values.buffer);
      result.raw.forEach((x,i)=>{if(x!==reference[i])errors++;compared++});
      const traffic=s=>16*(s.reads+s.writes),saved=traffic(control.stats)-traffic(result.stats);
      extra=(floatOutput?'FP32':'INT32')+' 输出。与写回再读的版本相比，共享内存流量'+
        (saved>=0?'减少 ':'增加 ')+Math.abs(saved).toLocaleString('en-US')+' B。';
    }else if(name==='mixed'||name==='bfloat'){
      result=MixedRuns.run(g,k,name==='bfloat',19);
      width=height=128;reference=result.reference;
      compared=result.raw.length;errors=result.errors;
      extra='对原始输入的双精度参考，相对 L2 误差 '+(100*result.relative).toFixed(4)+'%，最大绝对误差 '+result.peak.toPrecision(4)+'。';
    }else if(name==='float'||name==='polynomial'){
      const original=Fox3.compile(hand).gpu;
      control=FPRuns.run(g,Fox3.compile(FPRuns.split(hand)).gpu,name);
      const baseline=original.words.length===k.words.length&&original.words.every((v,i)=>v===k.words[i])?null:FPRuns.run(g,original,name);
      result=FPRuns.run(g,k,name,19);reference=control.raw;
      result.raw.forEach((value,i)=>{
        if(baseline&&value!==baseline.raw[i])errors++;
        if(value!==reference[i])splitDiff++;
        compared++;
      });
      extra='分开乘加的示例与当前输出有 '+splitDiff+' 个位模式不同。'+(name==='float'?'前两项接近抵消，保留低位会影响结果。':'使用 Horner 法从高阶到低阶计算。');
    }else if(name==='dispatch'){
      if(!compiled.cpu)throw Error('此示例需要 host 块');
      g.power();
      const d=g.x.d;
      d.load(compiled.cpu);d.launch();
      const durations=[];let previous=0;
      for(let i=0;i<2;i++){
        g.w.g7_capture(19);
        const r=d.run();
        if(r.rc!==1)throw Error('B32 未在第 '+(i+1)+' 次 SHOW 停下 · '+r.rc);
        const record=g.trace(),stats=g.counters();
        record.profile=g.profile(stats.cycles);
        const raw=new Int32Array(g.x.download(XMem.BASE+2048*i+1024,256).words.buffer);
        durations.push(r.cycles-previous);previous=r.cycles;
        for(let j=0;j<256;j++){
          const value=Math.max(0,(3*((j-i)*17-1275)+7)^(j&63));
          if(raw[j]!==value)errors++;
          compared++;
        }
        result={record,stats:{...stats,cycles:d.peek(0)},raw};
      }
      if(d.run().rc!==2)throw Error('B32 未正常释放内核并停机');
      extra='B32 两次调用共用一份程序，含 DMA 和校验分别用 '+durations.join(' / ')+' 拍';
    }else{
      const options={waves,capture:23,budget:Math.min(k.budget,500000)};
      let at,count,input,args=[];
      if(name==='panels'){
        control=Z.matrix(g,hand,{waves,capture:0});at=32768;count=16384;width=height=128;
      }else if(name==='digits'||name==='classify'){
        const images=Array.from({length:test.length/64},(_,i)=>test.subarray(i*64,i*64+64));
        control=name==='classify'?FoxNN.classify(g,FoxNN.classifier({aligned:true,fused:false,waves}),model,images,{capture:4}):
          Z.digits(g,hand,model,images,{waves,capture:4});at=131072;count=12*images.length;
      }else if(name==='fractal'){
        control=Z.fractal(g,hand,{waves,view:'julia'});at=16384;
        ({width,height,args}=control);count=width*height;
      }else if(name==='vector'){
        control=Z.vector(g,hand,{waves,capture:0});at=1024;count=256;
      }else throw Error('未知的输入布局');
      input=control.input;
      result=Z.run(g,k,{...options,args},input,at,count,name==='panels');
      result.raw.forEach((x,i)=>{
        if((name==='digits'||name==='classify')&&i%12===11)return;
        if(x!==control.raw[i])errors++;
        compared++;
      });
      if(name==='digits'||name==='classify'){
        const stamps=result.raw.filter((_,i)=>i%12===11);
        const expected=control.raw.filter((_,i)=>i%12===11);
        if(stamps.some((v,i)=>expected[i]?(v<=0||v>=result.stats.cycles):v!==0))extra='时间戳超出有效范围';
        else if(name==='classify'){
          const used=s=>16*(s.reads+s.writes);
          const good=result.raw.filter((v,i)=>i%12===10&&v===Math.floor(i/2400)).length;
          extra='合成样本 '+good.toLocaleString('en-US')+' / 2,000 分类正确。共享内存读写 '+used(result.stats).toLocaleString('en-US')+' B，对照 '+used(control.stats).toLocaleString('en-US')+' B。';
        }else extra='比较每张图片的十个分数和类别，末字时间戳单独检查';
      }
    }
    const {record,raw,stats}=result;
    const {at,packed,profile:rawProfile,...payload}=record;
    const profile=FoxProfile.analyze(k,stats,rawProfile);
    let cpu=compiled.cpu,host;
    if(event.data.hostRun){
      if(cpu)throw Error('此功能自动生成主机程序，请使用仅含 GPU 内核的示例。');
      if(name!=='classify'&&!plan)throw Error('请选择计算库示例。');
      const layout=plan||{kind:'digits'};
      const r=FoxOffload.run(g,{...layout,kernel:k,source},result.input,{onRead:words=>{
        const values=plan?new Int32Array(plan.unpack(words).buffer):words;
        if(!values.every((v,i)=>v===raw[i]))throw Error('B32 调度结果与直接运行不同');
      }});
      cpu=r.code.cpu;
      host={launches:r.launches,load:r.load,release:r.release};
    }else if(!cpu&&(plan||name==='classify')){
      cpu=FoxOffload.compile({...plan,kind:plan?.kind||'digits',kernel:k,source}).cpu;
    }
    self.postMessage({record:payload,raw,stats,host,control:control?.stats,errors,compared,extra,
      width,height,k,reference,splitDiff,profile,floatOutput,tuning,cpu:cpu?B32.pack(cpu):null});
  }catch(e){
    self.postMessage({error:e.message,line:e.line||k?.map[e.pc]?.line});
  }
};
