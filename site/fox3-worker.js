// The editor runs in a disposable worker. New RTL state for every submission.
let files;
self.onmessage=event=>{
  let k;
  try{
    const {libs,chip,source,name,hand,waves,model,test}=event.data;
    files=libs;
    const compiled=Fox3.compile(source,{waves});
    k=compiled.gpu;
    const g=G7Host.attach(new WebAssembly.Instance(chip).exports);
    const Z=G7Runs;
    let result,control,reference,splitDiff=0,errors=0,compared=0,extra='',width=0,height=0;
    if(name==='mixed'||name==='bfloat'){
      result=MixedRuns.run(g,k,name==='bfloat');
      width=height=128;reference=result.reference;
      compared=result.raw.length;errors=result.errors;
      extra='对原始输入的双精度参考，相对 L2 误差 '+(100*result.relative).toFixed(4)+'%，最大绝对误差 '+result.peak.toPrecision(4)+'。';
    }else if(name==='float'||name==='polynomial'){
      const original=Fox3.compile(hand).gpu;
      control=FPRuns.run(g,Fox3.compile(FPRuns.split(hand)).gpu,name);
      const baseline=original.words.length===k.words.length&&original.words.every((v,i)=>v===k.words[i])?null:FPRuns.run(g,original,name);
      result=FPRuns.run(g,k,name);reference=control.raw;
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
      const durations=[];
      for(let i=0;i<2;i++){
        g.w.g7_capture(3);
        const r=d.run();
        if(r.rc!==1)throw Error('B32 未在第 '+(i+1)+' 次 SHOW 停下 · '+r.rc);
        const record=g.trace(),stats=g.counters();
        const raw=new Int32Array(g.x.download(XMem.BASE+2048*i+1024,256).words.buffer);
        durations.push(r.cycles);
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
      const options={waves,capture:7,budget:Math.min(k.budget,500000)};
      let at,count,input,args=[];
      if(name==='panels'){
        control=Z.matrix(g,hand,{waves,capture:0});at=32768;count=16384;width=height=128;
      }else if(name==='digits'){
        const images=Array.from({length:test.length/64},(_,i)=>test.subarray(i*64,i*64+64));
        control=Z.digits(g,hand,model,images,{waves,capture:4});at=131072;count=12*images.length;
      }else if(name==='fractal'){
        control=Z.fractal(g,hand,{waves,view:'julia'});at=16384;
        ({width,height,args}=control);count=width*height;
      }else if(name==='vector'){
        control=Z.vector(g,hand,{waves,capture:0});at=1024;count=256;
      }else throw Error('未知的输入布局');
      input=control.input;
      result=Z.run(g,k,{...options,args},input,at,count,name==='panels');
      result.raw.forEach((x,i)=>{
        if(name==='digits'&&i%12===11)return;
        if(x!==control.raw[i])errors++;
        compared++;
      });
      if(name==='digits'){
        const stamps=result.raw.filter((_,i)=>i%12===11);
        const expected=control.raw.filter((_,i)=>i%12===11);
        if(stamps.some((v,i)=>expected[i]?(v<=0||v>=result.stats.cycles):v!==0))extra='时间戳超出有效范围';
        else extra='比较每张图片的十个分数和类别，末字时间戳单独检查';
      }
    }
    const {record,raw,stats}=result;
    const {at,packed,...payload}=record;
    self.postMessage({record:payload,raw,stats,control:control?.stats,errors,compared,extra,
      width,height,k,reference,splitDiff,cpu:compiled.cpu?B32.pack(compiled.cpu):null});
  }catch(e){
    self.postMessage({error:e.message,line:e.line||k?.map[e.pc]?.line});
  }
};
