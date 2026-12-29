// The front panel supplies six bits of input per dispatch. All readings,
// including logits and buffer addresses, come back via the real CPU SRAM.
function fox2RuntimeUI({el,set,node,fmt,metrics,hex,download,start,rewind,stop,locate,library,compare}){
  const examples=JSON.parse(files['digit-examples.json']);
  const times={heap:10,buffers:6,signal:129};
  const pad=el('Pad'),brush=pad.getContext('2d'),history=[];
  const colors=['#62dbc0','#8dbdff','#ffae71','#bea8ff','#f48e9c','#8add86'];
  let sketch=examples[7].slice(),input=sketch.slice(),sample=7,pen=null,focus=-1,unread=false;
  let view,kind,stock,chip,artifact,handle=0,block,phase=0,element=0,cells;
  function bind(d,build,example,pristine){
    chip=d;artifact=build;kind=example;stock=pristine;
    view=Fox2Inspect.attach(d,build);
    handle=element=phase=0;block=cells=null;
    if(kind==='digits'){
      input=sketch.slice();unread=false;paint();
    }
    el('RTLib').hidden=!view||!!build.recovered;
  }
  const pins=frame=>kind==='digits'?(frame===0?32:input[frame-1]||0):null;
  const limit=()=>stock?times[kind]||0:0;
  const delay=()=>kind==='heap'||kind==='buffers'?850:kind==='digits'?0:32;
  el('RTLib').onclick=library;
  el('CostCompare').onclick=compare;
  el('Prev').onclick=()=>rewind(Math.max(1,phase-1));
  el('Next').onclick=()=>rewind(Math.min(limit(),phase+1));
  const slider=el('Moment');
  slider.onpointerdown=stop;
  slider.oninput=()=>set('MomentLabel',slider.value+' / '+limit());
  slider.onchange=()=>rewind(Number(slider.value));

  // Input is frozen for an entire run, even while execution is paused.
  // A new sketch does not acquire a label until B32 has handled it.
  function paint(){
    brush.fillStyle='#080f18';brush.fillRect(0,0,448,448);
    sketch.forEach((p,i)=>{
      const x=(i%8)*56+3,y=Math.floor(i/8)*56+3;
      brush.fillStyle='rgb('+(23+Math.round(p*1.2))+','+(40+Math.round(p*3.1))+','+(56+Math.round(p*2.3))+')';
      brush.beginPath();brush.roundRect(x,y,50,50,7);brush.fill();
      if(i===focus){brush.strokeStyle='#ffba78';brush.lineWidth=4;brush.stroke()}
    });
    el('PadUndo').disabled=!history.length;
    for(const b of el('Examples').children)b.setAttribute('aria-pressed',String(+b.textContent===sample));
  }
  function save(){
    stop();history.push({sketch:sketch.slice(),sample});
    if(history.length>32)history.shift();
    sample=-1;
  }
  function pending(){
    unread=true;paint();
    set('Digit','—');set('Received','按「识别」送入 B32');
    scores([],[],10);set('DigitHint','拖动书写 · 松手后可以继续补笔');
    metrics('RTStats',[['推理周期','—'],['DOT8','—'],['总周期','—']]);
    set('RTSub','等待输入');
  }
  function choose(i,run=true){
    if(!Number.isInteger(i)||i<0||i>9)return;
    if(run)save();
    sample=i;sketch=examples[i].slice();focus=-1;paint();
    if(run)start();
  }
  for(let i=0;i<10;i++){
    const button=node('button',i);button.onclick=()=>choose(i);
    button.setAttribute('aria-label','输入数字 '+i+' 的例图');el('Examples').append(button);
  }
  el('PadClear').onclick=()=>{save();sketch.fill(0);focus=-1;pending()};
  el('PadUndo').onclick=()=>{
    if(!history.length)return;
    stop();({sketch,sample}=history.pop());pending();
  };
  el('Predict').onclick=start;
  el('KeyFile').onclick=()=>download('pixels.bin',new Uint8Array([32,...sketch]),'application/octet-stream');
  function pointer(e){
    const r=pad.getBoundingClientRect();
    return {x:8*(e.clientX-r.left)/r.width,y:8*(e.clientY-r.top)/r.height,id:e.pointerId};
  }
  function stroke(e){
    if(pen?.id!==e.pointerId)return;
    const q=pointer(e),dx=q.x-pen.x,dy=q.y-pen.y,n=dx*dx+dy*dy;
    for(let i=0;i<64;i++){
      const x=i%8+.5-pen.x,y=Math.floor(i/8)+.5-pen.y;
      const t=n?Math.min(1,Math.max(0,(x*dx+y*dy)/n)):0;
      const coverage=Math.min(1,1.13-Math.hypot(x-t*dx,y-t*dy));
      sketch[i]=Math.max(sketch[i],Math.round(coverage*63));
    }
    pen=q;paint();
  }
  pad.onpointerdown=e=>{
    if(pen||e.button!==0)return;
    e.preventDefault();pad.setPointerCapture(e.pointerId);save();focus=-1;
    if(history.at(-1).sample>=0)sketch.fill(0);
    pending();pen=pointer(e);stroke(e);
  };
  pad.onpointermove=stroke;
  pad.onpointerup=e=>{stroke(e);if(pen?.id===e.pointerId)pen=null};
  pad.onpointercancel=pad.onlostpointercapture=e=>{if(pen?.id===e.pointerId)pen=null};
  pad.onfocus=()=>{if(focus<0)focus=0;paint()};
  pad.onblur=()=>{focus=-1;paint()};
  pad.onkeydown=e=>{
    const move={ArrowLeft:-1,ArrowRight:1,ArrowUp:-8,ArrowDown:8}[e.key];
    if(move)focus=(focus+move+64)%64;
    else if([' ','Delete','Backspace'].includes(e.key)){
      save();sketch[focus]=e.key===' '?63:0;pending();
    }else if(e.key==='Enter')start();
    else return;
    paint();e.preventDefault();
  };
  function scores(values,hidden,winner){
    const rows=el('Logits'),bars=el('Activations');
    rows.replaceChildren();bars.replaceChildren();
    const peak=Math.max(1,...values.map(Math.abs));
    for(let i=0;i<10;i++){
      const value=values[i],row=node('div','',i===winner?'xBest':'');
      const track=node('span'),bar=node('i');
      bar.style.width=(value?Math.abs(value)*50/peak:0)+'%';
      if(value<0)bar.className='xMinus';
      track.append(bar);row.append(node('b',i),track,node('em',value===undefined?'—':fmt(value)));
      rows.append(row);
    }
    for(let i=0;i<24;i++){
      const n=hidden[i]||0,b=node('span');
      b.style.setProperty('--level',n*100/127+'%');b.title='hidden['+i+'] = '+n;bars.append(b);
    }
  }
  function digits(s,p,q){
    if(unread){pending();return}
    const n=view.first('received'),ready=n===64&&q.completed===2;
    const value=ready?view.first('prediction'):10;
    set('Digit',value<10?value:'—');
    set('Received',ready?(value===10?'空白输入':'B32 预测 · 得分 '+fmt(view.get('scores',10)[value])):'接收 '+n+' / 64');
    set('RTSub','KEY · '+n+' / 64　'+q.ticks+' tick');
    scores(ready&&value!==10?view.get('scores',10):[],ready?view.get('hidden',24):[],value);
    metrics('RTStats',[['推理周期',ready?fmt(view.first('elapsed')):'—'],['DOT8',fmt(p.dot8)],['总周期',fmt(s.cycles)]]);
    set('DigitHint','24 个隐藏单元 · 在例图上落笔即可重写');
    set('RTFoot','模型用自制合成笔画训练。条形图显示 B32 输出的整数分数，中心为零。');
  }

  function signal(){
    const n=Math.min(64,view.first('collected'));
    const cv=el('Wave'),g=cv.getContext('2d'),w=cv.width,h=cv.height;
    const x=i=>115+i*(w-145)/63,y=v=>h/2-v*(h/2-30)/32768;
    g.fillStyle='#0a131d';g.fillRect(0,0,w,h);
    g.font='21px monospace';g.textAlign='right';g.textBaseline='middle';
    for(let j=-2;j<=2;j++){
      g.fillStyle='#8ba1b7';g.fillText((j/2).toFixed(1),89,y(j*16384));
      g.fillStyle=j?'#233444':'#3e546b';g.fillRect(106,y(j*16384),w-126,j?1:2);
    }
    for(let i=0;i<=63;i+=7){g.fillStyle='#233444';g.fillRect(x(i),30,1,h-60)}
    for(const [name,color] of [['raw','#ffae71'],['filtered','#66ebc5']]){
      const samples=view.get(name,n);
      g.lineJoin='round';g.strokeStyle=g.fillStyle=color;g.lineWidth=4;g.beginPath();
      samples.forEach((v,i)=>g.lineTo(x(i),y(v)));g.stroke();
      if(n){g.beginPath();g.arc(x(n-1),y(samples.at(-1)),6,0,Math.PI*2);g.fill()}
    }
    set('Samples','采集 '+n+' / 64　峰值 '+fmt(view.first('peak')));
  }
  function tasks(q){
    set('TaskTitle','协作任务　'+q.completed+' / '+q.tasks.length+' 完成');
    set('Tick','tick '+q.ticks);
    const rows=el('Tasks');rows.replaceChildren();
    q.tasks.forEach((t,i)=>{
      const row=node('div'),status=t.done?'完成':q.current===i?'运行中':t.wait?'休眠 '+t.wait:'就绪';
      row.append(node('b',t.name),node('span',fmt(t.steps)+' 次调用'),node('em',status));
      if(t.done)row.className='xDone';
      rows.append(row);
    });
  }
  const heapSteps=[
    '从 1 KiB 空堆开始，分配器按地址顺序寻找第一个放得下的空隙。',
    '申请 A，写入 192 个 0x11。',
    '申请 B，写入 256 个 0x22。',
    '申请 C 和 D，堆尾还剩 128 B。',
    '释放 B。两个空隙被 C 和 D 隔开。',
    '申请 320 B 失败。空闲共 384 B，最大连续空间只有 256 B。',
    '释放 C。相邻空隙合并成 384 B，可以放下 320 B。',
    '申请 E，复用 B 的地址。前 192 B 来自 A，剩余字节为零。',
    '用 B 的旧句柄写入被拒绝，E 的首字仍是 0x11111111。',
    '释放 D，将 E 原地扩展到 704 B。新增加的区域清零。',
    '全部释放。现在可以再次申请一整块 1 KiB。'
  ];
  const matrixSteps=[
    '申请两块输入缓冲区和一块输出缓冲区。',
    'A 已就绪。每个有符号字节来自种子 13 的伪随机序列。',
    '继续同一个序列填充转置的 B。',
    'C 已分配并清零。下一步执行 32 × 32 矩阵乘法。',
    'C 已写入 1,024 个有符号 32 位整数。选择热图中的任意元素查看。',
    '输入缓冲区已释放，C 中的全部结果仍可读取。',
    '全部释放。首尾结果保存在全局变量 first 和 last。'
  ];
  function inspectBlock(b){
    block=b;handle=b.handle||0;
    set('BlockTitle',(b.slot?'#'+b.slot+' · 句柄 '+hex(b.handle):'空闲 · 原始字节')+'　'+hex(b.addr)+'　'+fmt(b.size)+' B');
    const bytes=view.bytes(b,64),lines=[];
    for(let i=0;i<bytes.length;i+=16){
      const data=bytes.slice(i,i+16).map(n=>n.toString(16).toUpperCase().padStart(2,'0')).join(' ');
      lines.push(hex(b.addr+i)+'  '+data);
    }
    set('Block',lines.join('\n'));
    for(const e of el('Blocks').children)e.setAttribute('aria-pressed',String(+e.dataset.addr===b.addr));
  }
  el('BlockGo').onclick=()=>{if(block)locate(block.addr)};
  function heap(h){
    const buffers=stock&&kind==='buffers';
    const desc=stock&&kind==='heap'?heapSteps:buffers?matrixSteps:null;
    const last=h.consistent?'状态 '+h.reason:'分配器正在更新描述符';
    set('HeapHeadline',h.consistent&&desc?desc[phase]||last:last);
    el('HeapHeadline').classList.toggle('xWarn',h.error!==0||!h.consistent||(stock&&kind==='heap'&&phase===8));
    metrics('HeapStats',[['已用 / B',fmt(h.used)],['空闲 / B',fmt(h.free)],['最大连续 / B',fmt(h.largest)]]);
    set('HeapTitle','堆 · '+fmt(h.capacity)+' B');
    set('HeapRange',hex(h.base)+' – '+hex(h.base+h.capacity-1)+'　峰值 '+fmt(h.peak)+' B');
    const area=el('Blocks');area.replaceChildren();
    const heat=buffers&&(phase===4||phase===5)&&h.consistent&&h.blocks.some(b=>b.handle===view.first('c')&&b.size===4096);
    el('BufferResult').hidden=!heat;
    el('HeapInspect').hidden=!h.consistent||heat||buffers&&phase===6;
    set('HeapLegend',h.live+' 块存活　'+h.gaps+' 段空闲　'+fmt(h.allocs)+' 次申请成功　'+fmt(h.errors)+' 次拒绝');
    if(!h.consistent)return;
    for(const b of h.regions){
      const label=b.slot?'#'+b.slot:'空闲';
      const btn=node('button',b.span/h.capacity>.17?label+' · '+b.span:b.span/h.capacity>.09?label:'');
      btn.style.width=b.span/h.capacity*100+'%';btn.dataset.addr=b.addr;
      if(b.slot)btn.style.setProperty('--swatch',colors[(b.slot-1)%colors.length]);
      else btn.className='xGap';
      btn.title=label+'　'+hex(b.addr)+'　'+b.size+' B';btn.setAttribute('aria-label',btn.title);
      btn.onclick=()=>{stop();el('BufferResult').hidden=true;el('HeapInspect').hidden=false;inspectBlock(b)};
      area.append(btn);
    }
    const focus=desc?phase===5&&kind==='heap'?h.regions.find(b=>!b.slot):
      h.blocks.find(b=>b.slot===2&&kind==='heap'&&phase>=7)||h.blocks.at(-1):h.blocks.find(b=>b.handle===handle);
    inspectBlock(focus||h.regions[0]);
    if(heat){
      const at=h.blocks.find(b=>b.handle===view.first('c')).addr;
      cells=Fox2Profile.read(chip,{type:'i32',addr:at,size:4,count:1024}).data;
      showMatrix();
    }else cells=null;
  }

  const heat=el('BufHeat');
  function showMatrix(){
    if(!cells)return;
    const g=heat.getContext('2d'),range=Math.max(...cells.map(Math.abs),1);
    g.fillStyle='#09121c';g.fillRect(0,0,384,384);
    cells.forEach((n,i)=>{
      const a=Math.pow(Math.abs(n)/range,.65),c=n>=0?[103,234,198]:[255,159,111];
      g.fillStyle='rgb('+c.map((v,j)=>Math.round([20,32,46][j]*(1-a)+v*a)).join(',')+')';
      g.fillRect(i%32*12,Math.floor(i/32)*12,11,11);
    });
    const row=Math.floor(element/32),col=element%32;
    g.strokeStyle='#fff';g.lineWidth=3;g.strokeRect(col*12+1,row*12+1,10,10);
    set('BufferTitle','C['+row+']['+col+']');
    set('BufferValue',fmt(cells[element]));
    set('BufferNote','matmul_i8　'+fmt(view.first('elapsed'))+' 周期。暖色为负值，绿色为正值。');
  }
  heat.onclick=e=>{
    if(!cells)return;
    const r=heat.getBoundingClientRect();
    const index=f=>Math.max(0,Math.min(31,Math.floor(f*32)));
    element=index((e.clientY-r.top)/r.height)*32+index((e.clientX-r.left)/r.width);showMatrix();
  };
  heat.onkeydown=e=>{
    const n={ArrowLeft:-1,ArrowRight:1,ArrowUp:-32,ArrowDown:32}[e.key];
    if(!n||!cells)return;
    e.preventDefault();element=(element+n+1024)%1024;showMatrix();
  };
  el('BufferCsv').onclick=()=>{
    if(!cells)return;
    const rows=Array.from({length:32},(_,r)=>cells.slice(r*32,r*32+32).join(','));
    download('buffer-c.csv',rows.join('\n')+'\n','text/csv');
  };
  el('BackHeat').onclick=()=>{el('HeapInspect').hidden=true;el('BufferResult').hidden=false;showMatrix()};
  function costs(state,profile){
    // No alloc or random_i8 calls occur in the timed matmul interval.
    const {alloc=0,random_i8=0}=profile.functionClocks;
    const elapsed=view.first('elapsed');
    const other=state.cycles-alloc-random_i8-elapsed;
    const track=el('CostTrack'),legend=el('CostKeys');
    track.replaceChildren();legend.replaceChildren();
    const chunks=[['分配清零',alloc],['生成输入',random_i8],['矩阵计算',elapsed],['其余',other]];
    chunks.forEach(([label,n],i)=>{
      const bar=node('span'),key=node('div',label);
      bar.style.width=n*100/state.cycles+'%';bar.style.background=colors[i];
      bar.title=label+' '+fmt(n);track.append(bar);
      key.style.setProperty('--color',colors[i]);key.append(node('b',fmt(n)));legend.append(key);
    });
  }
  function render(state,profile,frames){
    if(!view)return false;
    const {heap:h,scheduler:q}=view.snapshot();
    if(!h&&!q)return false;
    const digit=kind==='digits'&&q,wave=stock&&kind==='signal';
    const title={heap:'内存分配与碎片',buffers:'动态矩阵乘法',signal:'采样与低通滤波'};
    set('RTTitle',digit?'手写数字 · INT8　64 → 24 → 10':(stock&&title[kind])||'Fox 运行库');
    set('RTSub',artifact.runtime.modules.map(m=>m.name).join(' + '));
    const total=limit();
    phase=Math.min(total,frames);
    el('Digits').hidden=!digit;
    el('RTHeap').hidden=!h||wave;
    el('RTSignal').hidden=!wave;
    el('TaskBox').hidden=!q||!!digit;
    el('Seek').hidden=!total;
    el('Costs').hidden=!(stock&&kind==='buffers'&&phase>=4);
    if(!el('Costs').hidden)costs(state,profile);
    if(total){
      slider.max=total;slider.value=Math.max(1,phase);
      set('MomentLabel',phase+' / '+total);
      el('Prev').disabled=phase<2;el('Next').disabled=phase>=total;
    }
    if(digit)digits(state,profile,q);
    else{
      if(h&&!wave)heap(h);
      if(q)tasks(q);
      if(wave)signal();
      el('BackHeat').hidden=!cells;
      const stat=stock&&kind==='buffers'?['DOT8',fmt(profile.dot8)]:['提交指令',fmt(state.retired)];
      metrics('RTStats',[['总周期',fmt(state.cycles)],stat,['栈峰值 / B',fmt(profile.stackPeak)]]);
      const desc=wave?'单核轮流执行。8 槽环形缓冲区 · '+h.used+' B 存活。':
        h?'点色块检查前 64 字节。空闲区可能保留旧值，重新分配时清零。':'每轮协作调度后执行一次 SHOW。';
      set('RTFoot',desc+'　链接 '+artifact.runtime.linked.length+' 个库函数。');
    }
    return true;
  }
  return {bind,render,pins,delay,limit,choose,streaming:()=>kind==='digits'};
}
