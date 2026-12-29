// One isolated copy of the actual RTL model. The scope inspects accepted
// requests, retries and atomic writebacks at the pre-edge sampling point.
const SocLab=(()=>{
  const box=$('#socLab'),el=id=>$('#s'+id),set=(id,v)=>{el(id).textContent=v};
  const X=XMem,R=FabricRuns,ref=JSON.parse(files['fabric.json']);
  const fmt=n=>n.toLocaleString('en-US'),hex=n=>'0x'+(n>>>0).toString(16).padStart(8,'0').toUpperCase();
  const sea='#67e1bf',blue='#83bffd',orange='#ffac70',pink='#da9efb',soft='#9db3bc';
  const color=op=>[sea,blue,pink,pink][op];
  const nav=all('[data-soc]');
  let x,mode='banks',pitch=80,split=false,size=1024,serial=false,seed=13;
  let trace,events,current=0,first=0,cols=1,origin=0,width=0,playTimer=0;
  let running=false,task=null,timer=0,exporter=null;
  const node=(tag,caption='',cls='')=>{
    const e=document.createElement(tag);e.className=cls;e.textContent=caption;return e;
  };
  function button(parent,id,label,action,pressed=null){
    const e=node('button',label);
    if(id)e.id='s'+id;
    if(pressed!==null)e.setAttribute('aria-pressed',String(pressed));
    e.onclick=()=>safely(action);parent.append(e);return e;
  }
  function save(name,bytes,type='text/csv;charset=utf-8'){
    const url=URL.createObjectURL(new Blob([bytes],{type}));
    const link=node('a');link.download='bitfox69-'+name;link.href=url;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1500);
  }
  const csv=(name,rows)=>save(name+'.csv',rows.map(a=>a.join(',')).join('\r\n')+'\r\n');
  function dump(){
    const lines=[['cycle','pc','lock','local','busy','irq','port','op','bank','addr','grant','owner','write','resp','be','txAddr','data']];
    for(const r of trace.rows){
      const t=r.tx;
      for(const q of r.requests.length?r.requests:[null]){
        lines.push([r.cycle,hex(r.pc),r.lock,r.local,r.busy,r.irq,
          ...q?[q.port,X.operations[q.op],q.bank,hex(q.addr),+q.accepted]:Array(5).fill(''),
          ...t?[t.owner,+t.write,t.response,t.be,hex(t.addr),hex(t.data)]:Array(6).fill('')]);
      }
    }
    csv(mode+'-'+trace.cycles,lines);
  }
  function stop(){
    clearTimeout(timer);running=false;
    clearInterval(playTimer);playTimer=0;set('Play','▶');
  }
  function safely(fn){
    try{fn()}catch(err){
      stop();set('Error',err.message);el('Error').hidden=false;
      set('Check','校验未通过');el('Save').disabled=true;
    }
  }
  function intro(title,hint,note){
    set('Name',title);set('Hint',hint);set('Note',note);
  }
  function metrics(values){
    el('Metrics').replaceChildren(...values.map(([title,value,unit])=>{
      const item=node('div');
      item.append(node('span',title,'sLabel'),node('b',fmt(value)),node('span',unit||'','sUnit'));
      return item;
    }));
  }
  const head=(name,small='')=>'<div class="sPanelHead">'+name+'<small>'+small+'</small></div>';
  const pair=(name,value,cls='')=>'<div class="sPair"><span>'+name+'</span><b class="'+cls+'">'+value+'</b></div>';
  const help=msg=>'<div class="sHelp">'+msg+'</div>';
  function table(labels,rows,focus=-1){
    const cells=(arr,tag)=>arr.map(s=>'<'+tag+'>'+s+'</'+tag+'>').join('');
    return '<table class="sSheet"><thead><tr>'+cells(labels,'th')+'</tr></thead><tbody>'+
      rows.map((a,i)=>'<tr class="'+(i===focus?'sFocus':'')+'">'+cells(a.map(fmt),'td')+'</tr>').join('')+'</tbody></table>';
  }
  function key(col,name){return '<span><i style="background:'+col+'"></i>'+name+'</span>'}
  function rail(value,max,col){
    return '<div class="sRail"><i style="width:'+100*value/max+'%;background:'+col+'"></i></div>';
  }
  function showTrace(t){
    trace=t;events=new Map(t.rows.map(row=>[row.cycle,row]));
    el('Cursor').max=t.cycles-1;
    const peak=Math.max(...t.rows.map(r=>r.requests.length));
    const a=t.rows.find(r=>r.requests.length===peak)?.cycle||0;
    el('Key').innerHTML=mode==='tickets'?key(pink,'取号')+key(blue,'回写')+key(orange,'等待'):
      key(sea,'读')+key(blue,'写')+key(orange,'等待');
    seek(Math.min(t.cycles-1,a+(mode==='copy'?9:6)));
    exporter=dump;
  }
  function redraw(){
    if(!box.open||!trace||el('Scope').hidden)return;
    const canvas=el('Plot'),w=canvas.clientWidth,h=canvas.clientHeight;
    if(w<130)return;
    const scale=window.devicePixelRatio||1;
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
    const g=canvas.getContext('2d');
    g.scale(scale,scale);
    const top=27,row=(h-top-3)/4;
    origin=w<420?44:62;
    cols=Math.min(trace.cycles,Math.max(8,Math.floor((w-origin-5)/(w<420?15:17))));
    width=(w-origin-5)/cols;
    first=Math.max(0,Math.min(trace.cycles-cols,current-Math.floor(cols*.4)));
    set('Window','CLK '+first+' – '+(first+cols-1));
    g.font='12px Consolas,monospace';g.textBaseline='middle';
    for(let b=0;b<4;b++){
      g.fillStyle='#aec4c9';g.textAlign='left';
      g.fillText((origin<50?'B':'BANK ')+b,1,top+row*(b+.44));
    }
    for(let j=0;j<cols;j++){
      const cycle=j+first,ev=events.get(cycle),left=origin+j*width;
      if(cycle%4===0&&Math.abs(cycle-current)>1||cycle===current){
        g.fillStyle=cycle===current?'#fff2d5':'#92a8b1';
        g.textAlign='center';g.fillText(cycle,left+width/2,13);
      }
      for(let b=0;b<4;b++){
        const y=top+row*b,wid=width-2,hei=row-8;
        const req=ev?.requests.filter(q=>q.bank===b)||[],a=req.find(q=>q.accepted);
        const lock=!!(ev?.lock&(1<<b)),waits=req.length-(a?1:0);
        g.fillStyle=lock?blue:a?color(a.op):cycle%4===0?'#2b3c45':'#223139';
        g.fillRect(left+1,y,wid,hei);
        if(a||lock){
          g.fillStyle='#0e2832';g.textAlign='center';
          g.fillText(lock?'W':a.port,left+width/2,y+hei/2);
        }
        g.fillStyle=orange;
        for(let k=0;k<waits;k++)g.fillRect(left+1+k*width/waits,y+hei+2,width/waits-1,3);
      }
    }
    g.strokeStyle='#fff2d5';g.lineWidth=1.5;
    g.strokeRect(origin+(current-first)*width,top-3,width,h-top);
  }
  function seek(cycle){
    current=Math.min(trace.cycles-1,Math.max(0,cycle));
    el('Cursor').value=current;set('Cycle',current+' / '+(trace.cycles-1));
    const ev=events.get(current);
    el('Inspector').replaceChildren(...Array.from({length:4},(_,b)=>{
      const e=node('div','','sBank'),req=ev?.requests.filter(q=>q.bank===b)||[];
      const a=req.find(q=>q.accepted),blocked=req.filter(q=>!q.accepted),lock=ev?.lock&(1<<b);
      const col=a?color(a.op):lock?blue:soft;
      e.append(node('span','BANK '+b),node('em',blocked.length?'  +'+blocked.length:''));
      const name=node('strong',a?'P'+a.port+' · '+X.operations[a.op]:lock?'原子回写':'空闲');
      name.style.color=col;e.style.borderColor=a||lock?col:'';
      e.append(name,node('small',a?hex(a.addr):blocked.length?'等待 '+blocked.map(q=>'P'+q.port).join('/'):'—'));
      e.title=req.map(q=>'P'+q.port+' '+X.labels[q.port]+' '+hex(q.addr)+(q.accepted?' 获准':' 等待')).join('\n');
      return e;
    }));
    redraw();
  }
  el('Play').onclick=()=>{
    if(playTimer){stop();return}
    if(current===trace.cycles-1)seek(0);
    set('Play','Ⅱ');
    playTimer=setInterval(()=>{seek(current+1);if(current===trace.cycles-1)stop()},85);
  };
  el('Cursor').oninput=e=>{stop();seek(+e.target.value)};
  el('Prev').onclick=()=>{stop();seek(current-1)};
  el('Next').onclick=()=>{stop();seek(current+1)};
  el('Plot').onclick=e=>{stop();seek(first+Math.floor((e.offsetX-origin)/width))};
  new ResizeObserver(redraw).observe(el('Plot'));
  const toggle=(id,label,flag,action)=>button(el('Controls'),id,label,()=>{action();openMode(mode)},flag);
  function banks(){
    intro('只改行距，冲突会少多少？','两个 DMA 各搬 128 行，每行 16 字节。切换行距，观察请求落在哪个存储体。','格内数字是端口号。橙色短线每条代表一个等待请求。');
    for(const v of [64,80])toggle('Pitch'+v,'行距 '+v+' B',pitch===v,()=>pitch=v);
    const both=[R.pair(x,64),R.pair(x,80)],one=both[+(pitch===80)];
    const {trace:t,counts:c,waits}=one;
    const ratio=both[0].trace.cycles/both[1].trace.cycles;
    metrics([['提交到完成轮询',t.cycles,'周期'],['端口等待总和',waits,'拍'],['有流量的存储体',c.banks.filter(Boolean).length,'/ 4'],['有效复制速度',(one.bytes/t.cycles).toFixed(2),'B / 周期']]);
    el('Side').innerHTML=head('各存储体服务次数','16 B / 次')+
      '<div class="sBars">'+c.banks.map((n,i)=>'<div class="sBar">BANK '+i+rail(n,Math.max(...c.banks),sea)+'<b>'+n+'</b></div>').join('')+'</div>'+
      '<div class="sRule">'+head('同样复制 4 KiB')+
      table(['行距','等待总和','周期'],both.map(r=>[r.pitch+' B',r.waits,r.trace.cycles]),+(pitch===80))+
      pair('80 B 相对 64 B',ratio.toFixed(2)+' ×','sGreen')+'</div>'+
      help(pitch===80?'每行跨过 5 个 16 B 块，下一行落在下一个存储体。P1 / P2 属于 DMA 0，P3 / P4 属于 DMA 1。':
        '每行跨过 4 个 16 B 块，地址位 [5:4] 不变。四个端口会争用 BANK 0，同一拍可能有多个请求等待。');
    set('Check','✓ 两种布局的 4 KiB 载荷和行间填充均已校验');
    showTrace(t);
  }
  function copy(){
    intro('同一份数据，两条搬运路径','旧版 32 位逐字搬运对比 128 位突发传输与队列 DMA。下方时间轴显示新 DMA 的读写。','复制耗时包含配置和轮询。全程另计输入、确认和输出，不含复位与性能计数配置。');
    const select=node('select');select.id='sSize';select.setAttribute('aria-label','复制长度');
    for(const bytes of [16,64,256,1024,2048])select.add(new Option(bytes+' B',bytes));
    select.value=size;select.onchange=()=>{size=+select.value;safely(()=>openMode(mode))};
    el('Controls').append(select);
    button(el('Controls'),'Again','重新测量',()=>openMode(mode));
    const old=R.copy(x,size,false),now=R.copy(x,size,true),a=old.timing,b=now.timing;
    metrics([['新 DMA 复制',b.run,'周期'],['旧 DMA 复制',a.run,'周期'],['复制加速',(a.run/b.run).toFixed(2),'×'],['含输入输出',(a.total/b.total).toFixed(2),'×']]);
    el('Side').innerHTML=head('全程拆分','单位 · 周期')+
      table(['阶段','旧路径','新路径'],[['写入源数据',a.input,b.input],['提交到轮询',a.run,b.run],
        ['完成确认',a.collect,b.collect],['读回副本',a.output,b.output],['合计',a.total,b.total]],4)+
      pair('新 DMA 引擎内部',now.completion.cycles+' 拍','sGreen')+
      help('P1 读源地址，P2 写目标地址。引擎内部时间已包含在提交到轮询阶段。两条路径都由主机驱动，结果逐字比较。');
    set('Check','✓ 已读回两份 '+size+' 字节副本，完成中断均已清除');
    showTrace(now.trace);
  }
  function tickets(){
    intro('两个端口，同时取号','两个测试发起端各做 32 次原子加一。先读旧值作为票号，下一拍锁住对应存储体并写回新值。','P6 和 P7 是测试端口。两个计数器各自独立编号，不能用于全局唯一分配。');
    for(const value of [false,true])toggle(value?'Split':'Single',value?'独立计数器':'共享计数器',split===value,()=>split=value);
    const both=[R.tickets(x),R.tickets(x,32,true)],one=both[+split],t=one.trace;
    metrics([['完成 64 次取号',t.cycles,'周期'],['原子写回',one.counts.locks.reduce((a,b)=>a+b),'拍合计'],
      ['P6 最后票号',one.received[0].at(-1)],['P7 最后票号',one.received[1].at(-1)]]);
    el('Side').innerHTML=head('最先返回的票号','按端口分组')+
      one.received.map((a,i)=>'<div class="sTicket">P'+(i+6)+a.slice(0,6).map(n=>'<span>'+n+'</span>').join('')+'</div>').join('')+
      '<div class="sRule">'+head('并行取号')+table(['计数器','最后计数','周期'],[['共享','64',both[0].trace.cycles],['独立','32 + 32',both[1].trace.cycles]],+split)+'</div>'+
      help(split?'放在两个不同存储体后，两个端口可以在同一拍取到相同票号。W 代表写回。':
        '两个端口轮流修改同一个值。用它分配矩阵行时，每张票只交给一个执行者。W 代表写回。');
    set('Check',split?'✓ 两组票号均为 0 到 31，各自无重复':'✓ 64 张票逐一核对，0 到 63 无遗漏、无重复');
    showTrace(t);
  }
  function matrix(){
    intro('96 KiB 矩阵，16 KiB 本地内存','B32 用 DOT8 算 128 × 128 乘法。DMA 每次送入一块，热图显示刚完成的 INT32 结果。','参考数据来自发布时的同一 RTL 模型。全程含输入、运行与读回，不计程序装载和暂停时间。');
    for(const value of [true,false])toggle(value?'Serial':'Ahead',value?'串行搬运':'双缓冲预取',serial===value,()=>serial=value);
    const change=node('select');change.id='sSeed';change.setAttribute('aria-label','输入种子');
    for(const v of [13,17,97])change.add(new Option('种子 '+v,v));
    change.value=seed;change.onchange=()=>{seed=+change.value;safely(()=>openMode(mode))};
    el('Controls').append(change);
    task=R.tiles(x,files['tiles.fox2'],{serial,seed});
    let stats=null,cycles=0,active=0;
    el('Visual').innerHTML=head('结果矩阵 C','128 × 128')+
      '<canvas id="sMap" width="256" height="256" aria-label="已计算的矩阵元素，橙色代表负数，绿色代表正数"></canvas>'+
      '<div id="sSample"></div><div class="sLegend" style="justify-content:center;margin-top:7px">−150k <span class="sRamp"></span> +150k</div>';
    const canvas=el('Map'),g=canvas.getContext('2d');
    g.fillStyle='#0b151c';g.fillRect(0,0,256,256);
    g.strokeStyle='#243840';
    for(let i=0;i<32;i++)g.strokeRect((i%4)*64+.5,(i>>2)*32+.5,63,31);
    function point(){
      const r=active>>7,c=active%128;
      const ready=4*(r>>4)+(c>>5)<task.timeline.length;
      set('Sample','C['+r+', '+c+'] = '+(ready?fmt(task.progress[active]):'等待计算'));
    }
    canvas.onpointermove=canvas.onclick=e=>{
      active=Math.min(127,Math.max(0,Math.floor(e.offsetY*128/canvas.clientHeight)))*128+
             Math.min(127,Math.max(0,Math.floor(e.offsetX*128/canvas.clientWidth)));point();
    };
    function paint(top,left){
      for(let i=top;i<top+16;i++)for(let j=left;j<left+32;j++){
        const v=task.progress[128*i+j],k=Math.min(1,Math.abs(v)/150000);
        const rgb=[21,36,44].map((n,index)=>Math.round(n+(v<0?[234,117,48]:[68,219,180])[index]*k));
        g.fillStyle='rgb('+rgb.join(',')+')';g.fillRect(j*2,i*2,2,2);
      }
    }
    el('Results').innerHTML=head('本次执行','B32 · Fox 2.0')+'<div id="sProgress"></div><div id="sActions" class="sAction"></div>'+
      '<div class="sRule">'+head('四组参考实验','种子 13 · CPU 周期')+
      table(['分块 H × W × K','串行','预取'],[['32 × 32 × 32',ref.tiles[0].cpu,ref.tiles[1].cpu],['16 × 32 × 128',ref.tiles[2].cpu,ref.tiles[3].cpu]],1)+
      help('一次算完 128 项，省掉四段部分和的合并。32 项一段时，开启预取反而多花 96 拍，DMA 和 CPU 会争用本地内存。')+'</div>';
    function update(){
      const n=task.timeline.length,last=task.timeline.at(-1);
      metrics([['CPU 已运行',cycles,'周期'],['已完成分块',n,'/ 32'],['已核对元素',n*512,'/ 16,384'],['本次全程',stats?stats.total:'—','周期']]);
      point();
      el('Progress').innerHTML=pair('矩阵乘法进度',n+' / 32','sGreen')+rail(n,32,sea)+
        pair('最近一块',last?'C['+last.top+'…'+(last.top+15)+', '+last.left+'…'+(last.left+31)+']':'—')+
        pair('最近一块 CPU 周期',last?fmt(last.cycles):'—')+
        pair('输入 / 运行 / 输出',stats?[stats.input,stats.run,stats.output].map(fmt).join(' / '):'等待最终读回');
      set('Check',stats?'✓ 16,384 个 INT32 结果经 AXI4 读回，全部与独立计算一致':
        running?'B32 正在运行 · 每块完成时暂停采样':'已暂停 · 可单步计算下一块');
      set('Run',stats?'重新运行':running?'暂停':'继续');
      el('Block').disabled=!!stats;el('Output').disabled=!stats;
    }
    function advance(){
      const r=task.next();
      if(!r.done){
        cycles+=r.cycles;paint(r.top,r.left);
        if(task.timeline.length===task.total){
          stats=task.next().stats;cycles=stats.cpu;stop();
        }
      }
      update();if(running)timer=setTimeout(()=>safely(advance),12);
    }
    const launch=()=>{running=true;update();timer=setTimeout(()=>safely(advance),60)};
    const actions=el('Actions');
    button(actions,'Run','暂停',()=>{
      if(stats)openMode(mode);else if(running){stop();update()}else launch();
    }).className='sMain';
    button(actions,'Block','下一块',()=>{stop();advance()});
    button(actions,'Output','↓ 结果',()=>save('C-'+seed+'.i32le.bin',task.progress,'application/octet-stream'));
    button(actions,'Source','↓ Fox',()=>save('tiles.fox2',files['tiles.fox2'],'text/plain'));
    set('Save','↓ 分块 CSV');
    exporter=()=>csv('tiles-'+seed,[['tile','top','left','cpuCycles','cumulativeRun','dmaReads'],
      ...task.timeline.map(a=>[a.job,a.top,a.left,a.cycles,a.clock,a.reads])]);
    launch();
  }
  function digits(){
    intro('用一次上传跑十张数字','把权重和 10 张 8 × 8 图片一起送入共享内存。B32 分批取数，完成 64 → 24 → 10 的 INT8 推理。','数字来自合成样本。分数是未归一化的 INT32 输出，负数向左，正数向右。');
    const m=JSON.parse(files['model.json']),images=m.examples;
    const b=R.batch(x,files['batch.fox2'],m,images),t=b.timing;
    metrics([['上传到读回',t.total,'周期'],['B32 执行',b.cpu,'周期'],['单张内核',b.list[0].kernel,'周期'],['输入 + 输出',t.bytes,'B']]);
    button(el('Controls'),'Again','重新推理',()=>openMode(mode)).className='sMain';
    button(el('Controls'),'Source','↓ Fox',()=>save('batch.fox2',files['batch.fox2'],'text/plain'));
    el('Visual').innerHTML=head('输入批次','点击查看每张图的结果')+'<div id="sGallery"></div>'+
      '<div class="sRule">'+head('AXI4 数据流','不含程序装载')+pair('上传权重与图片 · '+fmt(b.input.byteLength)+' B',t.input+' 拍')+
      pair('执行 · 含启动与恢复',fmt(t.run)+' 拍')+pair('读回 10 组结果 · '+b.raw.byteLength+' B',t.output+' 拍')+'</div>';
    function select(i){
      const r=b.list[i],top=Math.max(...r.scores.map(Math.abs),1);
      [...el('Gallery').children].forEach((e,n)=>e.setAttribute('aria-pressed',String(n===i)));
      el('Results').innerHTML=head('第 '+(i+1)+' 张　预测为 '+r.prediction,'类别 · 模型分数')+
        '<div class="sScores">'+r.scores.map((v,j)=>{
          const n=50*Math.abs(v)/top;
          const col=j===r.prediction?sea:v<0?orange:blue;
          return '<span>'+j+'</span><div class="sRail"><i style="width:'+n+'%;margin-left:'+(v<0?50-n:50)+'%;background:'+col+
            '"></i></div><b style="color:'+col+'">'+fmt(v)+'</b>';
        }).join('')+'</div><div class="sRule">'+pair('隐藏层逐项一致','24 / 24','sGreen')+
        pair('输出逐项一致','10 / 10','sGreen')+'</div>';
    }
    images.forEach((pixels,i)=>{
      const e=button(el('Gallery'),'Image'+i,'预测 '+b.list[i].prediction,()=>select(i));
      const c=node('canvas');c.width=c.height=8;
      const g=c.getContext('2d');e.prepend(c);
      pixels.forEach((v,p)=>{g.fillStyle='hsl(157,65%,'+(5+v*1.23)+'%)';g.fillRect(p%8,p>>3,1,1)});
    });
    select(0);
    set('Check','✓ 已验证全部 240 个隐藏层值和 100 个输出分数');
    set('Save','↓ 分数 CSV');
    exporter=()=>csv('digits',[['sample',...b.list[0].scores.map((_,i)=>'score'+i),'prediction','kernel'],
      ...b.list.map((r,i)=>[i,...r.scores,r.prediction,r.kernel])]);
  }
  function openMode(name){
    stop();task=null;trace=null;exporter=null;
    mode=nav.some(b=>b.dataset.soc===name)?name:'banks';
    nav.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.soc===mode)));
    el('Controls').replaceChildren();el('Error').hidden=true;el('Save').disabled=false;
    el('Scope').hidden=mode==='digits'||mode==='matrix';el('Work').hidden=!el('Scope').hidden;
    set('Save','↓ 轨迹 CSV');set('Check','正在核对');box.dataset.mode=mode;
    ({banks,copy,tickets,matrix,digits})[mode]();
  }
  el('Save').onclick=()=>safely(()=>exporter?.());
  nav.forEach(e=>e.onclick=()=>safely(()=>openMode(e.dataset.soc)));
  function open(name){
    clearKeys();box.showModal();box.scrollTop=0;
    safely(()=>{
      if(!x)x=X.attach(new WebAssembly.Instance(model).exports);
      openMode(name);nav.find(b=>b.dataset.soc===mode).focus({preventScroll:true});
    });
  }
  box.addEventListener('close',()=>{stop();task=trace=events=exporter=null});
  $('#openSoc').onclick=()=>open(mode);
  if(query.get('lab')==='soc'&&!$('dialog[open]')){
    if(query.get('pitch')==='64')pitch=64;
    if(query.get('serial')==='1')serial=true;
    open(query.get('mode'));
  }
  return {open};
})();
