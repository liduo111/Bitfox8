// The live worker and measurement tables are separate data sources.
// Exported results retain the selected program and recorded cycle window.
(()=>{
  'use strict';
  const $=id=>document.getElementById(id),all=s=>Array.from(document.querySelectorAll(s));
  const embedded=window!==window.top&&document.documentElement.hasAttribute('data-query');
  const params=new URLSearchParams(embedded?decodeURIComponent(document.documentElement.dataset.query):location.search);
  const options={matrix:['矩阵乘法','Matrix','128³'],digits:['数字识别','Digits','× 2,000'],
    latency:['单图分层','One image','24 → 10'],signal:['四路信号','Signals','DSP'],
    fractal:['分形渲染','Fractal','Q12'],team:['原子协作','Atomics','31'],custom:['自编程序','Custom','Fox 4']};
  const views=['live','trace','code','results'];
  let english=params.get('lang')==='en';
  const t=(zh,en)=>english?en:zh;
  const label=k=>options[k][+english];
  const fmt=(n,k=0)=>Number(n).toLocaleString('en-US',{minimumFractionDigits:k,maximumFractionDigits:k});
  const hex=(n,w=4)=>'0x'+(n>>>0).toString(16).toUpperCase().padStart(w,'0');
  const byte=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  const part=(key,def,max,lo=0)=>{
    const name=params.get(key),v=Number(name);return name&&Number.isInteger(v)&&v>=lo&&v<=max?v:def;
  };
  const make=(tag,text='',cls='')=>{const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;return el};
  const txt=(id,value)=>$(id).textContent=value;
  const pressed=(el,v)=>el.setAttribute('aria-pressed',String(!!v));
  const bind=(id,action)=>$(id).addEventListener('click',action);
  const tip=(id,text)=>{txt(id,text);$(id).hidden=!text};
  const add=(root,...nodes)=>{root.append(...nodes);return root};
  const p=(zh,en)=>make('p',t(zh,en));
  const colors=Q8Screen.colors,programs=Q8Runs.programs;
  const tables=Object.fromEntries(Object.entries(DATA.tables).map(([k,x])=>[k,Q8Plan.parse(x)]));
  const getFile=name=>files[name];
  const bench=DATA.bench;
  const initial=Object.hasOwn(options,params.get('task'))?params.get('task'):'matrix';
  const customExample=`use threads;
void main() {
    // Each thread accumulates a private subtotal, then publishes it.
    single { shared_set(0,0); }
    u32 sum = 0;
    parallel for (u32 i = 0; i < 100; i++) sum += i+1;
    shared_set(16 + thread_id()*4, sum);
    atomic_add(0,sum);
    barrier();
    shared_set(32 + thread_id()*4, shared_get(0));
}`;
  let view=views.includes(params.get('view'))?params.get('view'):'live',task=initial;
  let physical=part('physical',4,4,1);
  let wide=physical<4?physical:part('wide',4,4),cores=part('cores',physical,physical,1),count=part('count',2000,2000,1),seed=part('seed',13,0xffffffff);
  let example=part('image',0,9),plan=params.get('plan')||'source',desc='source';
  let source='',drafts={},pristine='',mode=['values','owners','time'].includes(params.get('mode'))?params.get('mode'):null;
  let worker=null,r=null,build=null,lastOne=null,runSource='',oneKind='',selected=0,cycle=0,playing=0,hit=null,dirty=false;
  let traceIndex=0,traceHit=null,metric='clocks',trial='matrix',action='',failure='',stateKind='idle',stateClock=0;
  const localized=all('[data-en]').map(e=>[e,e.textContent,e.dataset.en]);
  function download(name,data,type='application/octet-stream'){
    const blob=new Blob([data],{type}),a=make('a');a.href=URL.createObjectURL(blob);a.download=name;
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1500);
  }
  const downloads=(name,text)=>download(name,text,'text/plain;charset=utf-8');
  const asJSON=obj=>JSON.stringify(obj,(_,v)=>ArrayBuffer.isView(v)?Array.from(v):v)+'\n';
  const dataCSV=(k)=>downloads('q8-'+k+'.csv',DATA.tables[k]);
  function selectList(id,pairs,value){
    const el=$(id);
    el.replaceChildren(...pairs.map(([v,label])=>{const o=make('option',label);o.value=String(v);return o}));
    el.value=String(value);
  }
  function led(kind='idle',n=0){
    stateKind=kind;stateClock=n;
    const node=$('state');node.dataset.type=kind;
    node.textContent=({idle:t('就绪','Ready'),fail:t('运行中断','Interrupted'),changed:t('等待重新运行','Changes pending'),
      running:(action==='compare'?t('单核对照','Single core'):action==='compile'?t('编译','Compiling'):t('正在运行','Running'))+' · '+(n?fmt(n):'…'),
      done:task==='custom'?t('程序已停机','Halted'):t('结果校验通过','Verified'),compiled:t('已编译','Compiled')})[kind];
    $('run').textContent=worker?t('■ 停止','■ Stop'):t('▶ 运行','▶ Run');
    $('progress').firstElementChild.style.width=kind==='running'?Math.min(96,5+90*(1-Math.exp(-n/200000)))+'%':'0';
  }
  function controls(){
    const pending=!!worker,busy=noResult()||pending;
    for(const id of ['compare','save','play','capture','dump','hot','dot','wait','memory','prev','next'])$(id).disabled=busy;
    $('compare').disabled=busy||cores===1;
    for(const id of ['wide','param','plan','seed','compile','resetCode','openSource','from'])$(id).disabled=pending;
    all('#team button').forEach((btn,i)=>btn.disabled=pending||i>=physical);
    $('source').readOnly=pending;
    $('binary').disabled=!build||dirty||pending;
    $('cursor').disabled=busy;
    $('at').disabled=busy||!r?.frames.length;
  }
  function noResult(){return !r||source!==runSource||dirty}
  function table(head,body,good=()=>false){
    const out=make('table'),thead=make('thead'),tbody=make('tbody'),title=make('tr');
    for(const h of head)title.append(make('th',h));
    thead.append(title);
    body.forEach((row,i)=>{
      const tr=make('tr','',''+(good(i)?'good':''));
      for(const item of row){
        const td=make('td');
        if(item instanceof Node)td.append(item);else td.textContent=item;
        tr.append(td);
      }
      tbody.append(tr);
    });
    return add(make('div','','table'),add(out,thead,tbody));
  }
  function metricRail(frac,col){
    const el=make('div','','rail'),mark=make('i');
    mark.style.width=Math.min(100,100*frac)+'%';
    if(col)mark.style.setProperty('--tone',col);
    return add(el,mark);
  }
  function configure(){
    txt('chipLabel',t(physical+' 颗独立 CPU 核心 · M76 共享内存',
      physical+(physical===1?' CPU core':' independent CPU cores')+' · shared M76 memory'));
    $('tasks').replaceChildren(...Object.keys(options).map(k=>{
      const b=make('button',label(k));b.dataset.task=k;pressed(b,task===k);
      const detail=k==='digits'?'× '+fmt(count):options[k][2];b.append(make('small',detail));
      b.onclick=()=>{if(k!==task)choose(k)};return b;
    }));
    const optionsHW=[4,3,2,1,0].map(v=>[v,v+'P + '+(4-v)+'E · '+(32+v*12)+' DSP']);
    for(const n of [3,2,1])optionsHW.push(['h'+n,n+'P · '+(20*n)+' DSP']);
    selectList('wide',optionsHW,Q8Runs.target(physical,wide).key);
    all('#team button').forEach((b,i)=>{pressed(b,i+1===cores);b.title=t('启动前 '+(i+1)+' 颗核心','Launch '+(i+1)+' cores')});
    const canTune=!!Q8Plan.methods[task]&&cores===physical&&(task!=='matrix'||seed===13)&&(task!=='digits'||count===2000);
    if(!canTune||!['clocks','source','cold'].includes(plan))plan='source';
    $('planField').hidden=!canTune;$('seedField').hidden=task!=='matrix';$('seed').value=seed;
    desc=plan==='source'?'source':Q8Plan.best(tables.design,task,wide,plan,physical).schedule;
    selectList('plan',[['source',t('默认程序','Default program')],['clocks',t('执行优先','Fastest execution')],['cold',t('冷启动优先','Fastest cold run')]],plan);
    $('paramField').hidden=!['digits','latency'].includes(task);
    if(task==='digits'){
      const counts=Array.from(new Set([1,10,64,256,2000,count])).sort((a,b)=>a-b);
      txt('paramLabel',t('图片数','Images'));selectList('param',counts.map(x=>[x,fmt(x)]),count);
    }else if(task==='latency'){
      txt('paramLabel',t('示例图','Example'));selectList('param',Array.from({length:10},(_,i)=>[i,'#'+i]),example);
    }
    $('filename').textContent=task==='custom'?'custom.fox4':(desc.startsWith('stripe:')?'stripes':programs[task])+'.fox4';
    txt('editorHint',task==='custom'?t('自由编辑。程序启动前清零共享内存开头 256 字节，停机后读回这 64 个字。Ctrl + Enter 运行。','Free-form program. The first 256 shared bytes are zeroed, then read back on halt. Ctrl + Enter runs.'):
      t('示例保留输入与输出校验。更改算法时，切换到“自编程序”可自由读写共享内存。Ctrl + Enter 运行。','Examples keep their original I/O checks. Use Custom for arbitrary code. Ctrl + Enter to run.'));
    all('#render button').forEach(b=>pressed(b,b.dataset.mode===mode));
    $('scopeTitle').textContent=label(task)+'   /   '+(task==='matrix'?'INT8 × INT8':task==='digits'||task==='latency'?'BXF9':task==='signal'?'4 CH':task==='fractal'?'Q12':'XRAM');
  }
  function clean(){
    if(playing)cancelAnimationFrame(playing);playing=0;
    txt('play',t('▶ 回放','▶ Replay'));
  }
  function stop(){
    if(worker)worker.terminate();worker=null;
    clean();controls();led(noResult()?'idle':'done');
  }
  function clearResult(){
    clean();r=null;lastOne=null;hit=null;runSource='';traceHit=null;traceIndex=0;
    for(const k of ['summary','cores','method','phases','probe','key','decode','when','clock','traceInfo'])$(k).replaceChildren();
    for(const k of ['screen','wave']){
      const {w,h,text}=Q8Screen.prepare($(k));
      text(t('等待电路输出','Waiting for circuit output'),w/2,h/2,'#b3d7d6','center',13);
    }
    txt('clock','—');$('cursor').value=0;$('at').value=0;
  }
  function loadSource(reference=false){
    pristine=task==='custom'?customExample:Q8Plan.source(getFile,task,desc);
    source=reference?pristine:drafts[task+'|'+desc]??pristine;$('source').value=source;dirty=true;build=null;
    $('listing').textContent='';txt('compileInfo','');
  }
  function choose(k,params={}){
    stop();task=k;plan=params.plan||'source';
    if(params.wide!==undefined){wide=params.wide;physical=params.physical||4}
    if(params.cores)cores=params.cores;
    if(params.count)count=params.count;if(params.seed!==undefined)seed=params.seed;
    mode=params.mode||(task==='matrix'||task==='team'||task==='custom'?'owners':'values');
    $('from').value=1;configure();loadSource(view==='results');clearResult();
    if(view==='results')showView('live');
    if(view==='code')launch('compile');else launch('run');
  }
  function refresh(){
    $('from').value=1;
    const old=desc;configure();if(desc!==old)loadSource();
    clearResult();
    if(view==='code'){controls();led('changed')}else launch('run');
  }
  function showBuild(b){
    build=b;dirty=false;
    const code=b.asm.split('\n').map((line,i)=>!i?line:hex((i-1)*4)+'  '+line+'  · L'+b.lines[i-1]).join('\n');
    txt('listing',code);
    txt('compileInfo',fmt(b.words)+' / 16,384 '+t('指令字','words')+'   ·   '+b.threads.barriers+' BAR   ·   '+
      b.stats.spillSlots+' '+t('溢出槽','spill slots')+'   ·   '+(b.threads.regions.map(x=>x.schedule).join(' / ')||'SPMD'));
  }
  function applyControl(){
    const name=task==='digits'&&count===1?'one':task;
    const reference=bench[name]?.runs[0];
    const common=wide>0&&reference&&source===pristine&&(desc==='source'||desc===Q8Plan.methods[task]?.[0])&&
      (task!=='matrix'||seed===13)&&(task!=='digits'||[1,2000].includes(count))&&(task!=='latency'||example===0);
    if(cores===1){lastOne=r.stats;oneKind='live'}
    else if(common){lastOne=reference;oneKind='reference'}
    else {lastOne=null;oneKind=''}
  }
  function displayError(e){
    const message=String(e);failure=message;
    stop();tip('notice',message);led('fail');
    if(!build)txt('listing',message);
    const line=message.match(/第 (\d+) 行/);
    if(line&&view!=='code')showView('code');
    if(line){
      const parts=source.split('\n'),start=parts.slice(0,Number(line[1])-1).reduce((n,s)=>n+s.length+1,0);
      $('source').focus();$('source').setSelectionRange(start,start+(parts[Number(line[1])-1]||'').length);
    }
  }
  let blobURL='';
  function launch(kind='run'){
    if(worker)return;
    action=kind;failure='';tip('notice','');clean();
    if(kind==='run')clearResult();
    try{
      const bootstrap='const files='+JSON.stringify(files)+';\n';
      if(!blobURL)blobURL=URL.createObjectURL(new Blob([bootstrap,$('logic').textContent,'\n',$('engine').textContent],{type:'text/javascript'}));
      const w=worker=new Worker(blobURL);
      led('running');controls();
      w.onmessage=({data})=>{
        if(worker!==w)return;
        if(data.error){displayError(data.error);return}
        if(data.clock){led('running',data.clock);return}
        w.terminate();worker=null;
        if(data.build)showBuild(data.build);
        if(data.result){
          r=data.result;runSource=source;applyControl();
          selected=task==='matrix'?8256:task==='fractal'?5160:task==='signal'?123:0;
          $('cursor').max=r.stats.clocks;cycle=r.stats.clocks;
          $('from').max=Math.max(1,r.stats.clocks-1);
          $('at').max=Math.max(0,r.frames.length-1);traceIndex=0;
          if(!r.frames.length)tip('notice',t('起始拍晚于程序结束，请改小后重新采样。','Window starts after halt. Choose an earlier cycle.'));
          present();led('done');
        }else if(data.control){lastOne=data.control;oneKind='live';summary();led('done')}
        else led('compiled');
        controls();
      };
      w.onerror=e=>{if(w===worker)displayError(e.message||'Worker stopped')};
      w.postMessage({action:kind,task,wide,cores:kind==='compare'?1:cores,seed,count,index:example,
        from:Math.max(1,Math.floor(+$('from').value||1)),source,
        circuit:kind==='compile'?null:byte(DATA.models[physical===4?wide:4+physical]),model:DATA.model,
        test:task==='digits'?byte(DATA.test):null});
    }catch(e){displayError(e.message)}
  }
  const names={
    matrix:['结果字','outputs'],digits:['图片','images'],latency:['类别分数','scores'],
    fractal:['像素','pixels'],team:['任务','jobs'],signal:['采样点','samples'],custom:['写操作','writes']
  };
  function summary(){
    if(noResult())return;
    const s=r.stats,ratio=lastOne?lastOne.clocks/s.clocks:null;
    const info=(a,b,c)=>add(make('div'),make('span',a),make('b',b),make('small',c));
    const note=oneKind==='reference'?t('基准表中的 1P','Recorded 1P control'):lastOne?t('本机单核对照','Local control'):t('请实跑单核对照','Run the control');
    $('summary').replaceChildren(add(make('div','','pair'),
      info(t('执行拍数','Execution clocks'),fmt(s.clocks),t('全程 ','Cold ')+fmt(s.total)),
      info(t('相对单核加速','Speedup vs 1 core'),ratio?fmt(ratio,3)+'×':'—',note)));
    const retired=s.rows.reduce((v,x)=>v+x.retired,0);
    const line=fmt(retired/s.clocks,3)+' IPC   ·   '+fmt(100*s.parallel[cores]/s.clocks,1)+'% '+t('全员同拍提交','all retiring');
    const extra=s.correct!==null&&s.correct!==undefined?'   ·   '+fmt(s.correct/20,1)+'% '+t('准确率','accuracy'):
      s.macs?'   ·   '+fmt(s.macs/s.clocks,2)+' MAC/'+t('拍','clk'):'';
    $('summary').append(make('p',line+extra));
    $('cores').replaceChildren();
    for(let i=0;i<4;i++){
      const row=s.rows[i],item=make('div','','core'+(!row?' off':''));
      item.style.setProperty('--tone',colors[i]);
      const name=add(make('div','H'+i,'icon'),make('small',i>=physical?'–':i<wide?'P':'E'));
      const head=make('div','','corehead'),foot=make('div','','corefoot');
      head.append(make('b',row?fmt(row.retired)+' '+t('提交','retired'):i>=physical?t('未配置','Absent'):t('未启动','Inactive')),
        make('span',row?fmt(s.workers[i])+' '+t(...names[task]):'—'));
      const rail=metricRail(row?row.retired/s.clocks:0);
      if(row)foot.append(make('span',t('访存等待 ','Memory wait ')+fmt(row.memoryWait)),
        make('span',t('屏障等待 ','Barrier wait ')+fmt(row.barrierWait)));
      item.append(name,add(make('div'),head,rail,foot));$('cores').append(item);
    }
    const meta=make('div','','line');
    const total=lastOne?t('全程加速 ','Cold speedup ')+fmt(lastOne.total/s.total,3)+'×':'';
    meta.append(make('h2',t('从程序装载到读回','From upload to readback')),make('b',total));
    const phases=make('div','','stages'),legend=make('div','','legend');
    const stages=[['code','程序','Code','#9784cc'],['input','输入','Input','#507cd0'],['launch','启动','Start','#f3b84b'],
      ['clocks','执行','Execute','#17947c'],['drain','结束','Status','#e76235'],['output','读回','Read','#628e9c']];
    for(const [key,zh,en,tone] of stages){
      if(s[key]){
        const span=make('i');span.style.setProperty('--tone',tone);span.style.flex=String(s[key]);phases.append(span);
      }
      const a=make('i','','dot');a.style.setProperty('--tone',tone);legend.append(add(make('span'),a,t(zh,en)+' '+fmt(s[key])));
    }
    $('phases').replaceChildren(meta,phases,legend,p(
      '计数从加载 BFX2 开始，包含片上存储器传输和状态确认。执行拍数从第一次取指计到最后一核停机。编译、浏览器耗时和动画播放均不计入。',
      'Cold runs count BFX2 upload, on-chip transfers, launch, execution and status. Execution spans first fetch through the last halt. Compilation and browser time are excluded.'));
    const text={
      matrix:t('带符号 INT8 输入，32 位累加。每个结果需要 128 次乘加。核分工图按实际写回着色，可切换数值或时间。',
        'Signed INT8 inputs, 32-bit accumulation and 128 MACs per output. Ownership comes from accepted stores.'),
      digits:t('按图片并行，每张图由一个核完成。完整测试集有 2,000 张合成数字。校验对比全部激活、分数和预测，识别准确率另计。',
        'One core handles each image. The full test uses 2,000 synthetic digits. We check every activation, score and prediction separately from label accuracy.'),
      latency:t('四个一组分配 24 个隐藏神经元，同步后再分配 10 个输出。试试“数字识别”只输入一张图，比较两种分工。',
        'Split 24 hidden neurons into groups of four, join, then share ten outputs. Compare with a single image under Digits.'),
      signal:t('从同一段 12 位合成采样计算平滑、斜率、包络和触发。每个 section 运行不同函数。切到逐拍追踪看四个 PC 分开。',
        'Four functions compute smoothing, slope, envelope and trigger from a single synthetic 12-bit stream. Inspect diverging PCs in Clock trace.'),
      fractal:t('CPU 用 Q12 定点数计算每个像素的逃逸迭代次数，最长 48 次。不同像素耗时不同，动态任务队列可减少等待。',
        'The CPU computes Q12 escape counts up to 48. Pixel costs vary, so a dynamic work queue can cut idle time.'),
      team:t('31 个任务领取原子票号，各自累加平方和。主核核对结果 10,416 后通知同伴。方格中的数字是实际拿到的票号。',
        '31 jobs claim atomic tickets and sum squares. The leader checks 10,416 and signals its peers. Cells show actual ticket numbers.'),
      custom:t('显示共享内存最前面的 64 个字，格中数值为低 16 位十六进制。查看右侧完整读数。自编程序只检查正常停机。',
        'View the first 64 words of shared RAM. Cells show the low 16 bits, the probe the full value. Custom programs are checked for normal halt only.')
    };
    const method=desc==='source'?build.threads.regions.map(x=>x.schedule).filter((v,i,a)=>i===a.indexOf(v)).join(' / '):desc;
    const edit=make('button',t('查看 Fox 4 →','View Fox 4 →'));edit.onclick=()=>showView('code');
    $('method').replaceChildren(make('h3',source===pristine?method||'SPMD':t('已编辑','Edited')),make('p',text[task]),edit);
  }
  function draw(){
    if(noResult()||view!=='live')return;
    $('cursor').value=cycle;txt('clock',fmt(cycle)+' / '+fmt(r.stats.clocks));
    hit=Q8Screen.output($('screen'),$('probe'),r,{t,mode,cycle,fmt,selected,hex,index:example,pick:i=>{selected=i;draw()}});
  }
  function play(){
    if(noResult()||worker)return;
    if(playing){clean();return}
    const end=r.stats.clocks;
    if(cycle>=end)cycle=0;
    const start=performance.now(),a=cycle;
    txt('play',t('Ⅱ 暂停','Ⅱ Pause'));
    function step(now){
      cycle=Math.min(end,a+Math.floor((now-start)*end/6000));draw();
      if(cycle>=end)clean();else playing=requestAnimationFrame(step);
    }
    playing=requestAnimationFrame(step);
  }
  function trace(){
    if(noResult()||view!=='trace'||!r.frames.length)return;
    const list=r.frames,frame=list[traceIndex],{w,h,text,rect}=Q8Screen.prepare($('wave'));
    const size=Math.min(Math.max(8,Math.floor((w-66)/7)),list.length);
    const start=Math.min(list.length-size,Math.max(0,traceIndex-Math.floor(size/2)));
    const dx=(w-58)/size,dy=(h-35)/5;
    const tags=[['#61d9b5','提交','Retire'],['#ffbb66','点积','Dot'],['#94adfc','装载','Fill'],
      ['#f67a60','访存等待','Memory wait'],['#bb97fe','屏障','Barrier'],['#334955','停顿或空闲','No commit']];
    for(let j=0;j<5;j++)text(j===4?'M76':'H'+j,14,32+dy*(j+.5),j===4?'#b3c5cc':colors[j]);
    for(let i=0;i<size;i++){
      const a=list[start+i],x=46+i*dx;
      if(i%Math.max(1,Math.floor(50/dx))===0&&x<w-44)text(a.t,x,16);
      for(let j=0;j<4;j++){
        const bit=1<<j;
        const k=a.dot&bit?1:a.load&bit?2:a.bar&bit?4:(a.req&~a.ready)&bit?3:a.commit&bit?0:5;
        rect(x,32+dy*j,Math.max(1,dx-1),dy-5,j>=cores?'#1a323b':tags[k][0]);
      }
      const y=32+4*dy;
      rect(x,y,Math.max(1,dx-1),dy*.43,a.rd?'#7dd1ee':'#2e454b');
      rect(x,y+dy*.46,Math.max(1,dx-1),dy*.43,a.wr?'#eea967':'#2e454b');
    }
    const marker=46+(traceIndex-start)*dx;rect(marker,25,dx,3,'#f9f4d4');rect(marker,25,1.4,h-25,'#fff');
    traceHit=x=>Math.max(0,Math.min(size-1,Math.floor((x-46)/dx)))+start;
    $('at').value=traceIndex;txt('when','T '+fmt(frame.t));
    $('key').replaceChildren(...[...tags,['#7dd1ee','M76 读','M76 R'],['#eea967','M76 写','M76 W']].map(([c,z,e])=>{
      const mark=make('i','','dot');mark.style.background=c;return add(make('span'),mark,t(z,e));
    }));
    const rows=[];
    for(let j=0;j<4;j++){
      const bit=1<<j,pc=frame.pc[j],has=j<cores&&frame.valid&bit;
      const decoded=has?B32.quad.disassemble(frame.words[j],pc,build.words*4):'—';
      const op=frame.op>>(2*j)&3;
      const mem=frame.req&bit?['R','W','ADD','SWAP'][op]+' '+hex(frame.addr[j],5)+(frame.l1&bit?' L1':frame.l2&bit?' L2':''):'—';
      const event=j>=cores?'—':frame.halted&bit?'HLT':frame.irq&bit?'IRQ':frame.commit&bit?t('提交','Retire'):frame.bar&bit?t('等待同步','Join'):has?t('停顿','Stall'):t('取指','Fetch');
      rows.push(['H'+j+' · '+(j>=physical?'–':j<wide?'P':'E'),j<cores?hex(pc):'—',has?'L'+(build.lines[pc>>>2]||'?'):'—',
        has?hex(frame.words[j],8):'—',decoded,mem,event]);
    }
    $('decode').replaceChildren(table([t('核','Core'),'PC','Fox',t('机器码','Word'),t('指令','Instruction'),'M76',t('状态','State')],rows));
    txt('traceInfo',t('采样窗口 ','Window ')+fmt(list[0].t)+' – '+fmt(list.at(-1).t)+'   ·   '+t('程序执行 ','Execution ')+fmt(r.stats.clocks)+
      t(' 拍。一次最多 2,048 拍，修改起始拍可查看其他区段。',' clocks. Up to 2,048 clocks per window. Change the first clock to explore another window.'));
  }
  function seek(test){
    if(!r?.frames.length)return;
    for(let i=1;i<=r.frames.length;i++){
      const n=(traceIndex+i)%r.frames.length;
      if(test(r.frames[n])){traceIndex=n;trace();return}
    }
    txt('traceInfo',t('当前窗口里没有该事件，可修改起始拍重新采样。','No match in this window. Try an earlier or later start.'));
  }
  function present(){summary();draw();trace()}
  function report(){
    const k=metric==='clocks'?'clocks':'total';
    all('#metric button').forEach(b=>pressed(b,b.dataset.metric===metric));
    selectList('trial',['matrix','digits','fractal'].map(n=>[n,label(n)]),trial);
    const items=['matrix','digits','one','latency','signal','fractal','team'];
    const control=key=>key==='one'?t('单图 · 按图','1 image · by image'):key==='latency'?t('单图 · 按神经元','1 image · by neuron'):label(key);
    function testButton(fn){
      const b=make('button',t('复跑 →','Run →'));b.onclick=()=>{fn();window.scrollTo(0,0)};return b;
    }
    const head=[t('程序','Program'),'1P','2P','3P','4P',t('加速比','Speedup'),t('并行效率','Efficiency'),''];
    $('scale').replaceChildren(table(head,items.map(name=>{
      const b=bench[name],runs=b.runs.map(r=>r[k]),speed=runs[0]/runs[3];
      const bar=add(make('div',fmt(speed,3)+'×'),metricRail(speed/4));
      return [control(name),...runs.map(x=>fmt(x)),bar,fmt(speed*25,2)+'%',testButton(()=>{
        example=0;choose(b.task,{cores:4,wide:4,count:name==='one'?1:2000,seed:13});
      })];
    })));
    txt('scaleFoot',t('同一块 4P 设计上依次启动 1、2、3、4 个核，再用物理删核版本逐一复测，28 组周期与结果完全一致。每行只编译一次，按真实经过的时钟计数，效率为单核拍数除以四核拍数再除以 4。此处的数字来自已验证基准，可点复跑。',
      'Each row uses one binary on a 4P design with 1–4 active cores. All 28 rows match separate hardware builds with 1–4 processors. Efficiency is wall-clock speedup divided by four. These are verified reference runs. Select Run to reproduce.'));
    function limit(id){
      const node=$(id);
      return !node.validity.valid?-1:node.value===''?Infinity:node.valueAsNumber;
    }
    const limits={dsp:limit('maxDSP'),bram:limit('maxBRAM'),lc:limit('maxLC')};
    const {items:designs,winner}=Q8Plan.designs(tables.design,tables.area,trial,metric,limits);
    designs.sort((a,b)=>b.physical-a.physical||b.wide-a.wide);
    const tag=d=>d.wide+'P'+(d.physical===d.wide?'':' + '+(d.physical-d.wide)+'E');
    const replay=d=>testButton(()=>choose(trial,{cores:d.physical,physical:d.physical,wide:d.wide,seed:13,count:2000,plan:metric}));
    $('fit').replaceChildren();
    if(winner)$('fit').append(make('b',tag(winner)+' · '+fmt(winner.tuned[metric])+t(' 拍',' clocks')),replay(winner));
    else txt('fit',t('没有符合上限的配置','No measured configuration fits'));
    const rows=designs.map(d=>{
      const {area:a,common:c,tuned:b}=d;
      return [tag(d),fmt(a.estimated_lc),a.ramb36,a.dsp48,fmt(c[metric]),fmt(b[metric]),b.schedule,
        fmt(b[metric]*a.estimated_lc/1e6,1),replay(d)];
    });
    $('layouts').replaceChildren(table([t('集群','Cluster'),'LC','BRAM36','DSP',t('同程序','Common'),t('调优后','Tuned'),
      t('分工','Schedule'),t('百万 LC·拍','M LC·clk'),''],rows,n=>designs[n]===winner));
    all('#layouts tbody tr').forEach((row,i)=>row.classList.toggle('tooBig',!designs[i].fits));
    txt('layoutFoot',t(
      '按上限挑选用时最短的已测组合。灰色行超出预算。资源包含程序与各核私有存储，共享 M76、GPU 和 NPU 另计。每种配置使用相同的候选程序。P 核有 16 路 INT8 乘法器，E 核用 4 路分四拍完成。LC·拍仅衡量逻辑与拍数的乘积，未计入 DSP、频率和功耗。',
      'The fastest measured choice within the limits is highlighted. Gray rows exceed the budget. Cluster costs include instruction and private memories. M76, GPU and NPU are separate. Each build tests the same candidates. P has 16 INT8 lanes. E uses four passes of four lanes. LC × clocks excludes DSPs, frequency and power.'));
    const compiler=table(['CPU','Fox',t('指令字','Words'),t('内核拍数','Kernel'),t('程序总拍','Execution')],
      tables.compiler.map(c=>[c.core,c.compiler,fmt(c.words),fmt(c.kernel),fmt(c.program)]));
    $('compiler').replaceChildren(compiler,p(
      '同一份旧版 32³ 矩阵源码。前两行使用完全相同的 Fox 2 机器码。后三行用 Fox 4 重新编译。默认版循环复用两行的计算代码，指令字从 4,255 降到 361，内核多用 51 拍。所有行都核对了 1,024 个输出。',
      'Unchanged 32³ matrix source. The first two rows execute identical Fox 2 words. The last three recompile with Fox 4. Reusing a two-row kernel cuts the image from 4,255 to 361 words for 51 extra clocks. All 1,024 outputs match.'));
    const area=table([t('设计','Design'),'LC','LUT','FF','BRAM36','DSP'],tables.area.filter(a=>!a.design.startsWith('cluster')||a.design==='cluster-4p')
      .map(a=>[a.design,...['estimated_lc','lut1_to_6','ff','ramb36','dsp48'].map(k=>fmt(a[k]))]));
    $('area').replaceChildren(area,p(
      '每行独立综合，资源已包含下级模块。memory-4p 含片上存储与缓存，soc-4p 再加入 G7、N75、DMA 和 AXI。XC7 映射未做布局布线。',
      'Each mapping includes its children. memory-4p adds on-chip RAM and caches. soc-4p also includes G7, N75, DMA and AXI. XC7 estimates are before placement and routing.'));
    $('proof').replaceChildren(p('在线运行的电路包含 1 至 4 个 CPU 核、M76 和存储。带 GPU 和 NPU 的完整系统通过独立 Verilator 进行交叉验证。下列记录来自项目测试。',
      'The live circuit includes one to four CPU cores and M76 memory. Independent Verilator runs cross-check it against the full system with GPU and NPU. The following are project test records.'));
    for(const [k,title] of [['native','Verilator · Q8 + G7 + N75'],['pins','Icarus · '+t('四态仿真','four-state simulation')],['proof','Yosys SAT']]){
      $('proof').append(add(make('details'),make('summary',title),make('pre',DATA.logs[k])));
    }
  }
  function showView(next){
    clean();view=next;
    $('demo').hidden=view==='results';$('results').hidden=view!=='results';
    for(const v of views.slice(0,3))$(v).hidden=view!==v;
    all('[data-view]').forEach(b=>pressed(b,b.dataset.view===view));
    if(view==='results'){report();return}
    if(!noResult())present();
    else if(!worker&&!failure&&(view==='trace'||view==='live'))launch();
    else if(!build&&!worker&&!failure&&view==='code')launch('compile');
  }
  function language(){
    document.documentElement.lang=english?'en':'zh-CN';
    document.title=t('Q8 四核实验台','Q8 Quad Core Lab')+' · Bitfox 8 V8.1';
    for(const [el,z,e] of localized)el.textContent=t(z,e);
    txt('locale',t('EN','中文'));
    const syntax=[
      ['use threads;   thread_id()   thread_count()   wide_mask()',t('每核运行 main，普通变量、数组和调用栈均为核私有。','Every hart enters main. Variables, arrays and the stack are private.')],
      ['single { ... }   barrier();   fence();',t('仅主核执行 single。所有活动核必须按相同顺序到达屏障。','Only hart 0 executes single. All active harts must reach joins in the same order.')],
      ['parallel for (u32 i=0; i<n; i++) { ... }',t('还可使用 parallel block、parallel weighted、parallel dynamic(262128,16)。动态队列需要独占一个对齐共享字。','Also supports block, weighted or dynamic(262128,16) before for. Reserve one aligned shared word for each active dynamic queue.')],
      ['parallel sections { section { f(); } section { g(); } }',t('按段号循环分配给各核，完成后同步。','Assign sections round-robin and synchronize at the end.')],
      ['shared_get(offset)   shared_set(offset,value)   atomic_add(offset,n)   atomic_swap(offset,x)',t('共享内存为 256 KiB，字节偏移必须 4 对齐。原子操作返回旧值。','256 KiB shared memory with 4-aligned byte offsets. Atomic operations return the old value.')],
      ['signal_threads(mask)   wait_signal()   signal_pending()',t('每核只有一位通知标志。连续通知可以合并。','One sticky event bit per hart. Multiple posts can coalesce.')]
    ];
    $('syntax').replaceChildren(...syntax.map(([code,note])=>add(make('div'),make('pre',code),make('p',note))));
    configure();led(stateKind,stateClock);controls();
  }
  function changed(){
    source=$('source').value;drafts[task+'|'+desc]=source;dirty=true;
    build=null;clearResult();txt('listing','');txt('compileInfo','');led('changed');controls();tip('notice','');failure='';
  }
  function changeIndex(event){
    const el=event.currentTarget,box=el.getBoundingClientRect();
    if(el===$('screen')&&hit){
      const next=hit(event.clientX-box.left,event.clientY-box.top);
      if(next!==null&&next!==selected){selected=next;draw()}
    }else if(el===$('wave')&&traceHit){
      traceIndex=traceHit(event.clientX-box.left);trace();
    }
  }
  for(const a of all('[data-view]'))a.onclick=()=>showView(a.dataset.view);
  $('exit').hidden=!embedded;
  bind('exit',()=>parent.postMessage('q8-close','*'));
  if(embedded)window.addEventListener('message',e=>{
    if(e.source===parent&&e.data==='q8-pause')stop();
  });
  bind('locale',()=>{clean();english=!english;language();showView(view)});
  $('wide').onchange=()=>{
    const next=Q8Runs.targets.find(q=>q.key===$('wide').value);
    cores=cores===physical?next.physical:Math.min(cores,next.physical);
    physical=next.physical;wide=next.wide;refresh();
  };
  $('param').onchange=()=>{if(task==='digits')count=+$('param').value;else example=+$('param').value;refresh()};
  $('seed').onchange=()=>{
    if(!$('seed').value||!$('seed').checkValidity()){$('seed').value=seed;return}
    seed=+$('seed').value;refresh();
  };
  $('plan').onchange=()=>{plan=$('plan').value;refresh()};
  all('#team button').forEach((b,j)=>b.onclick=()=>{if(cores!==j+1){cores=j+1;refresh()}});
  for(const b of all('#render button'))b.onclick=()=>{mode=b.dataset.mode;configure();draw()};
  bind('run',()=>{if(worker)stop();else {launch();if(view==='code')showView('live')}});
  bind('compare',()=>launch('compare'));
  bind('save',()=>downloads('q8-'+task+'-'+cores+'.json',asJSON({version:'8.1.0',physical,wide,cores,task,seed,count,example,plan,desc,
    source:runSource,control:lastOne,controlOrigin:oneKind,stats:r.stats,raw:r.raw,owners:r.owners,ticks:r.ticks,
    hidden:r.hidden,hiddenOwners:r.hiddenOwners,hiddenTicks:r.hiddenTicks,input:r.input})));
  bind('play',play);$('cursor').oninput=()=>{clean();cycle=+$('cursor').value;draw()};
  $('screen').addEventListener('pointermove',changeIndex);$('screen').addEventListener('pointerdown',changeIndex);
  $('screen').onkeydown=e=>{
    if(noResult()||!e.key.startsWith('Arrow'))return;
    const n=task==='digits'?count===1?34:count:task==='latency'?34:task==='team'?31:r.raw.length;
    const cols=task==='digits'?count>=50?50:5:task==='matrix'||task==='fractal'?128:task==='signal'?1024:8;
    const delta={ArrowRight:1,ArrowLeft:-1,ArrowUp:-cols,ArrowDown:cols}[e.key];
    e.preventDefault();selected=Math.max(0,Math.min(n-1,selected+delta));draw();
  };
  bind('capture',()=>launch());bind('dump',()=>downloads('q8-clock-trace.json',asJSON({source,physical,wide,cores,frames:r.frames})));
  $('at').oninput=()=>{traceIndex=+$('at').value;trace()};
  $('wave').onpointerdown=changeIndex;
  $('wave').onpointermove=e=>{if(e.buttons===1)changeIndex(e)};
  bind('prev',()=>{traceIndex=Math.max(0,traceIndex-1);trace()});
  bind('next',()=>{traceIndex=Math.min(r.frames.length-1,traceIndex+1);trace()});
  bind('hot',()=>seek(a=>new Set(a.pc.slice(0,cores).filter((_,j)=>a.valid&(1<<j))).size>1));
  bind('dot',()=>seek(a=>a.dot));bind('wait',()=>seek(a=>a.bar));bind('memory',()=>seek(a=>a.req));
  $('source').oninput=changed;
  $('source').onkeydown=e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();$('run').click()}};
  bind('resetCode',()=>{if(!worker){delete drafts[task+'|'+desc];loadSource();clearResult();launch('compile')}});
  bind('openSource',()=>$('upload').click());
  $('upload').onchange=async()=>{
    const file=$('upload').files[0];$('upload').value='';
    if(!file)return;
    if(file.size>512*1024){tip('notice',t('源码超过 512 KiB','Source exceeds 512 KiB'));return}
    const text=await file.text();
    stop();task='custom';plan='source';configure();loadSource();$('source').value=text;changed();
  };
  bind('saveFox',()=>downloads($('filename').textContent,source));
  bind('compile',()=>launch('compile'));
  bind('binary',()=>download($('filename').textContent.replace(/\.fox4$/,'.bfx2'),build.binary));
  for(const b of all('#metric button'))b.onclick=()=>{metric=b.dataset.metric;report()};
  $('trial').onchange=()=>{trial=$('trial').value;report()};
  bind('benchCsv',()=>dataCSV('bench'));bind('scaleCsv',()=>dataCSV('scale'));
  for(const id of ['maxDSP','maxLC','maxBRAM'])$(id).oninput=()=>report();
  bind('limitsOff',()=>{for(const id of ['maxDSP','maxLC','maxBRAM'])$(id).value='';report()});
  bind('areaCsv',()=>dataCSV('area'));bind('searchCsv',()=>dataCSV('design'));
  window.addEventListener('resize',()=>{if(!noResult()){draw();trace()}});
  window.addEventListener('pagehide',()=>{stop();if(blobURL)URL.revokeObjectURL(blobURL);blobURL=''});
  mode=mode||(task==='matrix'||task==='team'||task==='custom'?'owners':'values');
  $('from').value=part('from',1,16000000,1);
  language();loadSource();clearResult();controls();showView(view);
})();
