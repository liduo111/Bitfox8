// Fox Compute workbench. The canvases below visualize AXI readback only.
const Fox3Lab=(()=>{
  const el=id=>$('#fc'+id),box=el('Lab'),src=el('Source'),preset=el('Preset');
  const txt=(id,text)=>{el(id).textContent=text};
  const fmt=n=>n.toLocaleString('en-US');
  const make=(tag,text='',cls='')=>{const q=document.createElement(tag);q.textContent=text;q.className=cls;return q};
  const drafts=new Map(),extras=['fox-parse','b32','b32-host','fox2-check','fox2-regs','fox2-loops',
    'fox2-link','fox2','xmem','fabric-runs','g7','g7-host','g7-runs','fox3-ir','fox3','fox-compute','fp-runs','half','mixed-runs','fox-profile','fox-blas','fox-nn','fox-gallery','fox-offload','fox3-worker'];
  const libs=Object.fromEntries(Object.entries(files).filter(([k])=>k.startsWith('lib/')));
  let url,active,data,trace,name,tab='asm',lane=0,timeout;
  const tabs=all('[data-fc]');
  const isFP=()=>['float','polynomial'].includes(name);
  const mixed=()=>name==='mixed'||name==='bfloat';
  const library=()=>Object.hasOwn(FoxGallery.presets,name);
  const configurable=()=>name==='dense'||name==='mlp';
  const classifier=()=>name==='digits'||name==='classify';
  const floating=()=>isFP()||mixed()||!!data?.floatOutput;
  const shapes=new Map();
  let shape,digitPixels;
  const draftKey=()=>configurable()?[name,shape.type,shape.m,shape.n,shape.k,shape.h,shape.algorithm].join('/'):name;
  const defaults={dense:'全连接 · 偏置与 ReLU',mlp:'第二层 · 输出分数',classify:'2,000 张合成图片 · 每格一张',
    mixed:'FP16 输入 · FP32 累加',bfloat:'BF16 输入 · FP32 累加',float:'FP32 · 乘加后取正值',polynomial:'FP32 · 五次多项式',panels:'矩阵 · 点击热图查看元素',digits:'数字分类 · 每格一张图片',
    vector:'向量 · 256 个输出值',fractal:'Julia · 点击查看像素',dispatch:'第二次 DMA 读回'};
  function state(text,kind='ok'){
    txt('State',text);el('State').dataset.kind=kind;
    box.dataset.ready=kind==='ok'?'true':'false';
  }
  function line(i){
    const lines=src.value.split('\n'),a=lines.slice(0,i-1).reduce((n,s)=>n+s.length+1,0);
    src.focus({preventScroll:true});src.setSelectionRange(a,a+(lines[i-1]?.length||0));
    src.scrollTop=Math.max(0,(i-4)*21);src.scrollLeft=0;cursor();
  }
  function cursor(){
    const q=src.value.slice(0,src.selectionStart).split('\n');
    txt('Cursor','行 '+q.length+' · 列 '+(q.at(-1).length+1));
    if(data&&tab==='asm'){
      const rows=el('Asm').children;
      for(let i=0;i<rows.length;i++)rows[i].setAttribute('aria-pressed',data.k.map[i].line===q.length?'true':'false');
    }
  }
  function inspect(mode){
    tab=mode;
    for(const t of tabs){
      const on=t.dataset.fc===tab;t.setAttribute('aria-pressed',on);
      el(t.dataset.fc[0].toUpperCase()+t.dataset.fc.slice(1)).hidden=!on;
    }
    if(!data)return;
    const {k,record:r,stats:s}=data;
    txt('Badge',mode==='asm'?k.words.length+' / 256 字 · S'+k.pressure.s+' V'+k.pressure.v:
      mode==='lanes'?r.count+' 次写回'+(r.missed?' · 节选':''):fmt(s.issued)+' 次发射');
    cursor();
  }
  function listing(){
    const {k}=data;
    el('Asm').replaceChildren(...k.records.map((r,i)=>{
      const button=make('button','','fcInsn'),start=k.map[i].line;
      for(const v of [String(i).padStart(3,'0'),G7.hex(k.words[i]).slice(2),r.text,'L'+start])button.append(make('span',v));
      button.title='定位源码第 '+start+' 行';button.onclick=()=>line(start);return button;
    }));
    el('Asm').scrollTop=0;
  }
  function lanes(){
    const index=+el('Write').value,words=trace.data.subarray(index*65+1,index*65+65);
    const clock=trace.data[index*65],e=clock<trace.length?trace.at(clock):null;
    const val=v=>floating()?FPRuns.number(v):v;
    const fmtValue=v=>floating()?val(v).toPrecision(4):String(v);
    const max=Math.max(1e-30,...Array.from(words,v=>Number.isFinite(val(v))?Math.abs(val(v)):0));
    el('Grid').replaceChildren(...Array.from(words,(v,i)=>{
      const b=make('button',fmtValue(v));
      b.title='Lane '+i+' · '+fmtValue(v)+' · '+G7.hex(v);
      b.onclick=()=>{lane=i;lanes()};
      b.setAttribute('aria-pressed',lane===i);
      const t=Number.isFinite(val(v)) ? .16+.51*Math.sqrt(Math.abs(val(v))/max) : .2;
      b.style.backgroundColor=(val(v)<0?'rgba(142,108,242,':'rgba(28,166,144,')+t+')';return b;
    }));
    el('Prev').disabled=!index;el('Next').disabled=index===trace.count-1;
    txt('Lane',words.length?'T'+fmt(clock)+(e?'　W'+e.writeWave+' / v'+e.vd:'')+'　Lane '+lane+' = '+fmtValue(words[lane])+'　'+G7.hex(words[lane]):'本次没有向量写回');
  }
  function profile(){
    const {stats:s,control:c}=data,node=el('Profile');node.replaceChildren();
    function bar(title,value,max,other){
      if(!Number.isFinite(value))return;
      const row=make('div','','fcRow');
      row.append(make('span',title),make('b',fmt(value)+' 拍'));node.append(row);
      const b=make('i');b.style.width=100*value/Math.max(1,max)+'%';if(other)b.style.background='var(--accent)';node.append(b);
    }
    if(data.profile)FoxScope.render(node,data,line);
    if(c){
      for(const [k,title] of [['cycles','核心执行'],['total','含输入与读回'],['cold','含程序装载']]){
        const peak=Math.max(c[k],s[k]);
        bar((library()||isFP()?'当前 · ':'Fox · ')+title,s[k],peak);bar((library()?'写回再读 · ':isFP()?'分开乘加 · ':'汇编 · ')+title,c[k],peak,true);
      }
    }
    if(mixed()){
      bar('含输入与读回',s.total,s.cold);
      bar('含程序装载',s.cold,s.cold,true);
      bar('矩阵运算',s.fp.mixed,s.cycles);
      bar('与运算重叠的读请求',s.fp.overlap,s.reads,true);
      node.append(make('p',fmt(s.fp.tiles)+' 个 8×8 分块 · '+fmt(s.reads*16)+' B 读 · '+fmt(s.writes*16)+' B 写'));
    }
    bar('指令发射',s.issued,s.cycles);bar('未发射（含运算）',s.stalls,s.cycles,true);
    if(s.fp){
      bar('FP32 流水线输入',s.fp.beats,s.cycles);
      node.append(make('p',s.fp.lanes+' 条物理流水线 · '+s.fp.depth+' 级 · '+fmt(s.fp.fmas*64+s.fp.mixed*s.fp.lanes)+' 次融合乘加 · '+fmt(s.fp.writes)+' 次向量写回'));
    }else bar('INT8 乘加',s.beats,s.cycles);
    node.append(make('p','乘加、读写和发射可以重叠。未发射新指令时，之前的计算可以继续。计时来自 RTL 仿真。'));
    node.scrollTop=0;
  }
  function plot(diff=false,selected=0){
    const {raw,width,height}=data,canvas=el('Plot'),ctx=canvas.getContext('2d');
    const vector=isFP()||['vector','dispatch'].includes(name),digits=classifier();
    const w=width||(digits?50:256),h=height||(digits?40:144);
    canvas.width=w;canvas.height=h;const img=ctx.createImageData(w,h),pixels=new Uint32Array(img.data.buffer);
    const color=(r,g,b)=>r|(g<<8)|(b<<16)|0xff000000;
    const plotted=floating()?Array.from(raw,(x,i)=>FPRuns.number(x)-(diff?data.reference[i]:0)):raw;
    const show=el('Diff');
    show.hidden=!mixed();show.setAttribute('aria-pressed',String(diff));
    show.textContent=diff?'显示输出':'显示误差';
    show.onclick=()=>plot(!diff,+el('Index').value);
    const peak=plotted.reduce((m,v)=>Number.isFinite(v)?Math.max(m,Math.abs(v)):m,1e-30);
    if(vector){
      pixels.fill(color(10,23,36));
      plotted.forEach((x,i)=>{
        if(!Number.isFinite(x))return;
        const level=Math.round(Math.abs(x)*(h-5)/peak);
        for(let j=0;j<=level;j++)pixels[(h-1-j)*w+i]=x<0?color(159,133,250):color(53,212,179);
      });
    }else if(digits){
      for(let i=0;i<2000;i++){
        const c=raw[i*12+10],t=c*2*Math.PI/10;
        pixels[i]=color(123+84*Math.cos(t),145+79*Math.cos(t+2.1),164+74*Math.cos(t+4.2));
      }
    }else plotted.forEach((v,i)=>{
      if(!Number.isFinite(v)){pixels[i]=color(255,80,128);return}
      const t=Math.sqrt(Math.abs(v)/peak);
      pixels[i]=diff?(v<0?color(30+83*t,22+102*t,39+197*t):color(30+220*t,22+157*t,39+46*t)):name==='fractal'?v|0xff000000:v<0?color(12+163*t,21+120*t,36+219*t):color(12+63*t,21+224*t,36+171*t);
    });
    ctx.putImageData(img,0,0);
    el('Scores').hidden=!digits;
    txt('Caption',diff?'误差 · 橙色偏高，蓝色偏低':defaults[name]);el('Index').max=(digits?2000:raw.length)-1;
    el('Index').value=vector&&!isFP()?27:selected;
    function read(){
      const i=+el('Index').value,v=raw[i];
      if(configurable()){
        const cast=x=>data.floatOutput?FPRuns.number(x).toPrecision(7):fmt(x);
        txt('Value','Y['+Math.floor(i/w)+', '+i%w+'] = '+cast(v)+'\n写回再读 '+cast(data.reference[i])+'\n'+G7.hex(v));
        return;
      }
      if(mixed()){
        const cpu=data.reference[i],gpu=FPRuns.number(v),delta=gpu-cpu;
        txt('Value','C['+Math.floor(i/w)+', '+i%w+'] = '+gpu.toPrecision(8)+'\n参考 '+cpu.toPrecision(8)+'\n差值 '+(delta>=0?'+':'')+delta.toPrecision(5)+' · '+G7.hex(v));
        return;
      }
      if(isFP()){
        const before=data.reference[i],exp=(v>>>23)&255;
        txt('Value','y['+i+'] = '+FPRuns.number(v).toPrecision(8)+' · '+G7.hex(v)+'\n分开乘加 '+FPRuns.number(before).toPrecision(8)+' · '+G7.hex(before)+'\nS '+(v>>>31)+'  E '+exp+'  M '+G7.hex(v&0x7fffff).slice(-6));
        return;
      }
      if(digits){
        const actual=Math.floor(i/200),pred=raw[12*i+10];
        txt('Value','第 '+fmt(i+1)+' 张 · 标签 '+actual+' · 预测 '+pred+' · T'+fmt(raw[12*i+11]));
        const ctx=el('Digit').getContext('2d');
        for(let j=0;j<64;j++){
          const v=digitPixels[64*i+j]/63;
          ctx.fillStyle='rgb('+Math.floor(11+205*v)+','+Math.floor(25+224*v)+','+Math.floor(37+212*v)+')';
          ctx.fillRect(j%8,j>>3,1,1);
        }
        const scores=Array.from(raw.slice(12*i,12*i+10)),max=Math.max(...scores),min=Math.min(...scores);
        el('Logits').replaceChildren(...scores.map((v,j)=>{
          const q=make('span',j);q.title='类别 '+j+' · 原始分数 '+v;
          q.setAttribute('aria-label',q.title);
          q.style.setProperty('--score',Math.round((v-min)/Math.max(1,max-min)*27)+'px');
          if(j===pred)q.className=j===actual?'good':'miss';
          else if(j===actual)q.className='target';
          return q;
        }));
        let next=i;
        for(let j=1;j<2000;j++){
          const candidate=(i+j)%2000;
          if(raw[candidate*12+10]!==Math.floor(candidate/200)){next=candidate;break}
        }
        el('Wrong').disabled=next===i;
        el('Wrong').onclick=()=>{el('Index').value=next;read()};
        return;
      }
      txt('Value',
        name==='fractal'?'('+i%w+', '+Math.floor(i/w)+')　RGB '+(v&255)+' / '+(v>>8&255)+' / '+(v>>16&255)+'　迭代 '+(v>>>24):
        vector?'y['+i+'] = '+v:'C['+Math.floor(i/w)+', '+i%w+'] = '+fmt(v));
    }
    canvas.onclick=e=>{
      const r=canvas.getBoundingClientRect(),scale=Math.min(r.width/w,r.height/h);
      const x=Math.floor((e.clientX-r.left-r.width/2)/scale+w/2),y=Math.floor((e.clientY-r.top-r.height/2)/scale+h/2);
      if(x<0||x>=w||y<0||y>=h)return;
      el('Index').value=vector?x:y*w+x;read();
    };
    el('Index').oninput=read;read();
  }
  function render(){
    const {stats:s,control:c,k,errors,compared,extra}=data;
    trace=G7Host.view(data.record);
    const items=library()?[['当前核心周期',fmt(s.cycles)],['写回再读周期',fmt(c.cycles)],['核心加速比',(c.cycles/s.cycles).toFixed(3)+'×']]:mixed()?[['核心周期',fmt(s.cycles)],['含数据搬运',fmt(s.total)],['矩阵单元利用率',(100*s.fp.mixed/s.cycles).toFixed(2)+'%']]:c?[[isFP()?'当前核心周期':'Fox 核心周期',fmt(s.cycles)],[isFP()?'分开乘加周期':'汇编核心周期',fmt(c.cycles)],['相对吞吐',(100*c.cycles/s.cycles).toFixed(2)+'%']]:
      [['G7 执行周期',fmt(s.cycles)],['B32 程序',fmt(data.cpu.length)+' B'],['输出数',fmt(compared)]];
    el('Metrics').replaceChildren(...items.map(([key,v])=>{
      const node=make('div');node.append(make('span',key),make('b',v));return node;
    }));
    el('Data').hidden=false;
    txt('Notes',extra||(name==='panels'?'绿色为正值，紫色为负值。点击机器码定位对应的 Fox 源码。':
      '核心计时不含装载和传输。可在性能分析中查看完整开销。'));
    const bad=errors||extra.includes('超出');
    state(errors?fmt(errors)+' / '+fmt(compared)+' 个值与基准不同，已显示实际输出':bad?extra:
      '✓ '+fmt(compared)+(mixed()?' 个 FP32 输出逐位匹配':isFP()?' 个 FP32 输出 · 原始内核':' 个输出与基准一致')+'　·　'+k.waves+' 组 × 64 路',bad?'pending':'ok');
    box.dataset.ready='true';
    el('Write').max=Math.max(0,trace.count-1);el('Write').value=el('Write').max;
    el('Write').disabled=!trace.count;
    listing();lanes();profile();plot();inspect(tab);
  }
  function stop(){
    clearTimeout(timeout);
    if(active)active.terminate();
    active=null;txt('Run','▶ 编译运行');
  }
  function reset(){
    stop();data=trace=null;el('Data').hidden=true;
    state('源码已修改，请重新编译。','pending');
  }
  function start(tune=false,hostRun=false){
    tune=tune===true;
    reset();txt('Run','■ 停止');
    state(hostRun?'B32 正在上传并连续调度两次，核对每个输出…':tune?'正在对标准内核逐组实测，选择含传输周期最少的配置…':'正在编译 Fox 并在独立电路实例上运行…','pending');
    if(!url)url=URL.createObjectURL(new Blob([extras.map(k=>files[k+'.js']).join('\n')],{type:'text/javascript'}));
    const w=active=new Worker(url);
    const error=(message,i)=>{
      if(w!==active)return;stop();state(message,'error');if(i)line(i);
    };
    w.onerror=e=>{e.preventDefault();error(e.message||'无法启动运行线程')};
    w.onmessage=e=>{
      if(w!==active)return;
      if(e.data.error)return error(e.data.error,e.data.line);
      if(e.data.trial){
        const {trial:t,index}=e.data;
        state('已测 '+index+' 组配置 · '+t.waves+' 个驻留组 · 含搬运 '+fmt(t.total)+' 拍','pending');
        return;
      }
      if(e.data.tuning){
        shape=e.data.tuning.shape;shapes.set(name,shape);setInputs();
        el('Waves').value=e.data.k.waves;
        src.value=e.data.tuning.source;src.scrollTop=0;src.setSelectionRange(0,0);update();
        tab='profile';
      }
      if(e.data.host)tab='profile';
      stop();data=e.data;render();
    };
    timeout=setTimeout(()=>error('运行超时，请检查循环与同步'),tune?480000:120000);
    const test=classifier()?Uint8Array.from(atob(DIGIT_TEST),c=>c.charCodeAt(0)):null;
    digitPixels=test;
    w.postMessage({libs,chip:model,tune,hostRun,source:src.value,name,hand:files[name+(isFP()?'.fox3':'.g7')],waves:+el('Waves').value,
       shape,test,model:classifier()?JSON.parse(files['model.json']):null});
  }
  function update(){
    txt('Nums',src.value.split('\n').map((_,i)=>i+1).join('\n'));
    cursor();drafts.set(draftKey(),src.value);src.onscroll();
  }
  function setInputs(){
    el('Host').hidden=!library();
    el('Options').hidden=!configurable();
    if(!configurable())return;
    el('Hidden').hidden=name!=='mlp';
    el('H').disabled=name!=='mlp';
    for(const key of ['M','N','K','H'])el(key).value=shape[key.toLowerCase()]??8;
    el('Precision').value=shape.type;limits();
  }
  function limits(){
    const mlp=name==='mlp';
    el('K').max=mlp?(el('Precision').value==='i8'?128:64):256;
    el('N').max=mlp?128-Math.ceil(+el('H').value/8)*8:128;
  }
  function choose(fresh=false,apply=false){
    name=preset.value;txt('Name',name+'.fox3');
    shape=library()?{...(shapes.get(name)||FoxGallery.presets[name])}:null;
    setInputs();
    el('Waves').disabled=isFP()||['vector','dispatch'].includes(name);
    if(!apply)el('Waves').value=el('Waves').disabled?4:initialWaves|| (mixed()?3:4);
    initialWaves=null;
    const key=draftKey();
    src.value=!fresh&&drafts.has(key)?drafts.get(key):library()?
      FoxGallery.build(name,{...shape,waves:+el('Waves').value}).source:files[name+'.fox3'];
    src.setSelectionRange(0,0);src.scrollTop=src.scrollLeft=0;update();
    start();
  }
  el('Precision').onchange=limits;el('H').oninput=limits;
  el('Options').onsubmit=e=>{
    e.preventDefault();
    const next={m:+el('M').value,n:+el('N').value,k:+el('K').value,type:el('Precision').value};
    if(name==='mlp')next.h=+el('H').value;
    try{FoxGallery.build(name,{...next,waves:+el('Waves').value})}
    catch(error){reset();state(error.message,'error');return}
    shapes.set(name,next);
    if(e.submitter?.id==='fcTune'){
      shape=next;start(true);
    }else choose(false,true);
  };
  function open(){
    clearKeys();box.showModal();box.scrollTop=0;choose();
  }
  src.onscroll=()=>el('Nums').scrollTop=src.scrollTop;
  src.oninput=()=>{reset();update()};src.onselect=src.onclick=src.onkeyup=cursor;
  src.onkeydown=e=>{
    if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();start()}
  };
  el('Host').onclick=()=>start(false,true);
  el('Run').onclick=()=>{
    if(active){stop();state('已停止','pending')}else start();
  };
  el('Reset').onclick=()=>choose(true);preset.onchange=()=>choose();el('Waves').onchange=start;
  el('Write').oninput=lanes;
  el('Prev').onclick=()=>{el('Write').stepDown();lanes()};
  el('Next').onclick=()=>{el('Write').stepUp();lanes()};
  tabs.forEach(t=>t.onclick=()=>inspect(t.dataset.fc));
  el('File').onchange=async e=>{
    const f=e.target.files?.[0],old=name;e.target.value='';
    if(!f)return;
    if(f.size>262144){state('文件超过 256 KiB','error');return}
    const text=await f.text();
    if(!box.open||old!==name)return;
    src.value=text;update();start();
  };
  el('Export').onchange=e=>{
    const ext=e.target.value;e.target.value='';
    if(!ext)return;
    const value=ext==='fox3'?src.value:data&&({g7:data.k.asm,bfg7:G7.pack(data.k),bfx2:data.cpu,bin:data.raw,csv:FoxProfile.csv(data.profile),
      json:JSON.stringify({stats:data.stats,control:data.control,shape,sourceMap:data.k.map,profile:data.profile,tuning:data.tuning,host:data.host},null,2)})[ext];
    if(!value){state(ext==='bfx2'?'当前程序没有 host 块':'请先成功编译','pending');return}
    const a=make('a'),link=URL.createObjectURL(new Blob([value],{type:'application/octet-stream'}));
    a.download=name+'.'+ext;a.href=link;a.click();setTimeout(()=>URL.revokeObjectURL(link),1500);
  };
  box.addEventListener('close',()=>{stop();if(url)URL.revokeObjectURL(url);url=null});
  $('#g7Fox').onclick=open;
  let initialWaves=null;
  if(query.get('lab')==='compute'&&!$('dialog[open]')){
    const n=query.get('kernel');
    if(Object.hasOwn(defaults,n))preset.value=n;
    if(['1','2','3','4'].includes(query.get('waves')))initialWaves=query.get('waves');
    if(tabs.some(t=>t.dataset.fc===query.get('tab')))tab=query.get('tab');
    else if(Object.hasOwn(FoxGallery.presets,preset.value))tab='profile';
    open();
  }
  return {open};
})();
