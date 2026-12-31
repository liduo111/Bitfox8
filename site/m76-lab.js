// The oscilloscope replays sampled signals. Reference tables are used
// only in comparison charts, never in the simulated path.
const M76Lab=(()=>{
  const el=id=>$('#m76'+id),dlg=el('Lab');
  const make=(tag,t='',cls='')=>{
    const a=document.createElement(tag);a.textContent=t;if(cls)a.className=cls;return a;
  };
  const assign=(id,t)=>{el(id).textContent=t};
  const fmt=(n,dp=0)=>n.toLocaleString('en-US',{minimumFractionDigits:dp,maximumFractionDigits:dp});
  const ratio=(u,v)=>fmt(u/v,2)+'×',pct=(u,v)=>fmt(100*u/v,1)+'%';
  const pop=n=>{n&=255;n-=(n>>>1)&85;n=(n&51)+((n>>>2)&51);return (n+(n>>>4))&15};
  const ref=JSON.parse(files['m76-results.json']);
  const names=['fox-parse','b32','b32-host','fox2-check','fox2-regs','fox2-loops','fox2-link','fox2',
    'xmem','fabric-runs','g7','g7-host','g7-runs','fox3-ir','fox3','fox-compute','fp-runs','half',
    'mixed-runs','fox-profile','fox-blas','fox-nn','n75','n75-host','n75-runs',
    'm76-pins','m76-host','m76-ddr','m76-runs','m76-programs','m76-fields','m76-experiment','m76-worker'];
  const input=Object.fromEntries(Object.entries(files).filter(([key])=>key.startsWith('lib/')||
    key.startsWith('panels')&&key.endsWith('.fox3')||key==='m76.fox2'||key==='fields.fox2'));
  const pageButtons=all('[data-mpage]');
  const E=M76Experiment,c={...E.defaults};
  const units=['B32','G7','N75','DMA0','DMA1','DDR 读','DDR 写','COPY','FLOW'];
  const colors=['#62e6d4','#ffaf70','#a4aeff'];
  let page='joint',url=null,worker=null,result=null,model='',cursor=0,start=0,span=1,
      width=1,left=0,playing=0,frame=0,peak=0,drag=false;
  const options={
    rows:['阵列',[[16,'R16 · 1,024 MAC'],[32,'R32 · 2,048 MAC']]],
    task:['负载',[['matrix','矩阵乘法 128³'],['2000','数字识别 × 2,000']]],
    path:['通道',[['wide','128 B 宽 DMA'],['narrow','16 B DMA'],['tile','128 B 双向端口'],['axi','AXI128 双向端口']]],
    bytes:['单向大小',[128,512,2048,8192,32768,131072].map(n=>[n,n>=1024?n/1024+' KiB':n+' B'])],
    pitch:['行距',Array.from({length:32},(_,i)=>[(i+1)*16,(i+1)*16+' B'])],
    paired:['调度',[[false,'分别启动'],[true,'同拍启动']]],
    cache:['缓存',[[true,'L1 + L2'],[false,'全部旁路']]],
    lines:['共享工作集',[[16,'16 行 · 256 B'],[128,'128 行 · 2 KiB'],[512,'512 行 · 8 KiB']]],
    traffic:['宽端口',[[true,'并发读取'],[false,'空闲']]],
    route:['路径',[['flow','外存流水'],['ddr','外存顺序'],['tile','片上宽端口'],['axi','AXI128']]],
    duplex:['外存模型',[[false,'读写共享'],[true,'读写独立']]],
    latency:['延迟',[1,24,96,128,256,512,768].map(n=>[n,n+' 拍'])],
    stalls:['随机暂停',[0,10,25,40].map(n=>[n,n+'%'])],
    program:['固件',[['gemm','矩阵流水'],['fields','奇偶场合帧']]],
    jobs:['矩阵组数',[1,2,4,8].map(n=>[n,n+' 组'])],
    peers:['每个额外接口取号',[[0,'停用'],[128,'128 次'],[1024,'1,024 次']]],
    kernel:['G7 程序',[['panels','原程序'],['panels-m76','重复执行优化'],['panels-once','首次装载优化']]]
  };
  function controls(){
    const root=el('Options');root.replaceChildren();
    const keys=E.keys(page,c);
    if(!keys)return;
    for(const key of keys){
      const [title,items]=options[key],label=make('label',title),s=make('select');
      s.id='m76-'+key;
      for(const [val,t] of items)s.add(new Option(t,String(val),false,val===c[key]));
      s.onchange=()=>{
        c[key]=items[s.selectedIndex][0];
        if(key==='task'||key==='route'||key==='program'){controls();$('#m76-'+key).focus({preventScroll:true})}
        launch();
      };
      label.append(s);root.append(label);
    }
    if(page==='joint')root.append(make('span','一颗 B32、G7、N75 与五路 DMA 竞争共享内存','m76note'));
    if(page==='stride')root.append(make('span','两组 128 行 × 16 B，首地址相隔 64 KiB','m76note'));
  }
  const download=(name,data)=>{
    const href=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'})),a=make('a');
    a.download=name;a.href=href;a.click();setTimeout(()=>URL.revokeObjectURL(href),2000);
  };
  function stop(){
    if(playing)cancelAnimationFrame(playing);
    playing=0;assign('Play','播放');
  }
  function cancel(){
    stop();if(worker)worker.terminate();worker=null;
    if(frame)cancelAnimationFrame(frame);frame=0;
    el('Input').onclick=el('Output').onclick=el('Line').oninput=null;
  }
  function state(t,cls=''){
    assign('State',t);el('State').className=cls;
  }
  function enabled(b){
    for(const id of ['Play','Next','Prev','Peak','Seek','Zoom','Json','Csv'])el(id).disabled=!b;
    el('Empty').hidden=b;el('Cursor').hidden=!b;
    assign('Run',b?'重新运行':'停止运行');
  }
  function failed(why){
    cancel();enabled(false);assign('Run','重试');
    state(why,'error');assign('Empty','未产生有效记录');
  }
  function launch(){
    cancel();result=null;
    el('Code').hidden=true;assign('Source','源代码');
    el('Picture').hidden=true;
    model=E.variant(page,c);
    const config=E.settings(page,c);
    enabled(false);state('正在运行电路并核对输出…','wait');
    assign('Empty','正在采集每拍信号…');
    assign('Setup',model==='m76-r32'?'N75 R32　/　双级缓存':model==='m76-uncached'?'N75 R16　/　缓存旁路':'N75 R16　/　双级缓存');
    for(const id of ['Stats','Meter','Banks','Tags','Signals','Story','Compare','Tick'])el(id).replaceChildren();
    el('Seek').value=0;
    if(!url)url=URL.createObjectURL(new Blob([names.map(n=>files[n+'.js']).join('\n')],{type:'text/javascript'}));
    const w=worker=new Worker(url);
    w.onerror=e=>{if(w===worker)failed('电路执行失败 · '+e.message)};
    w.onmessage=e=>{
      if(w!==worker)return;
      worker.terminate();worker=null;
      if(e.data.error){failed('验证未通过 · '+e.data.error);return}
      result=e.data.data;enabled(true);
      state('RTL 仿真通过 · 已核对输出与 '+fmt(result.clocks)+' 拍记录');
      explain();initTrace();
    };
    w.postMessage({kind:page,config,source:M76_BINS[model],files:input,
      model:JSON.parse(files['model.json']),test:c.task==='2000'&&['flow','gpu'].includes(page)?
        Uint8Array.from(atob(DIGIT_TEST),s=>s.charCodeAt(0)):null});
  }
  function stat(label,value,unit,foot){
    const card=make('div'),n=make('b',value);
    if(unit)n.append(make('em',unit));
    card.append(make('span',label),n,make('em',foot));el('Stats').append(card);
  }
  function bars(title,rows,dp=0){
    const area=el('Compare'),group=make('div','','m76bars'),mx=Math.max(...rows.map(a=>a[1]));
    area.append(make('h3',title),group);
    for(const [name,n,current] of rows){
      const line=make('div','','m76bar'+(current?' current':'')),track=make('span'),mark=make('i');
      mark.style.width=(mx?100*n/mx:0)+'%';track.append(mark);line.append(name,track,make('b',fmt(n,dp)));
      group.append(line);
    }
  }
  function story(title,...parts){
    el('Story').append(make('h3',title),...parts.map(t=>make('p',t)));
  }
  const work=(engine,route,task=c.task)=>ref.workloads.find(a=>a.task===task&&a.engine===engine&&a.route===route);
  function explain(){
    const a=result,t=a.counts.total,u=a.clocks,rate=(a.readBytes+a.writeBytes)/u;
    stat('采样窗口',fmt(u),'拍','双向同时访问 '+fmt(a.counts.both)+' 拍');
    stat('分区读写授权带宽',fmt(rate,2),'B/拍','每次授权 16 B · 单拍最高 '+a.peak+' B');
    if(page==='joint'){
      stat('八个单元同时忙碌',fmt(a.workers),'拍','B32 + G7 + N75 + 5 DMA');
      stat('八区同时读写',fmt(a.counts.saturated),'拍','已核对 '+fmt(a.verified/1024)+' KiB');
      story('同一片 SRAM，多个独立请求源',
        'G7 与 N75 读取同一对输入矩阵，各写一份结果。B32、三个预留核心接口、两个外接加速器接口和五路 DMA 同时争用。共 '+fmt(t[3])+' 次分区读取服务了多个端口。',
        '每个分区上半行显示读，下半行显示写。放大到逐拍模式，点选任意时刻，查看哪些分区同时读写。');
      bars('各设备忙碌时间 · 拍',[
        ['B32',durationMask(1)],['G7',durationMask(2)],['N75',durationMask(4)],
        ['五路 DMA 同时',durationMask(248)],['全部同时',a.workers,true]]);
    }else if(page==='copy'){
      const h=ref.transfer.find(v=>v.bytes===c.bytes),copy=a.engine!==undefined;
      stat(copy?'复制有效带宽':'双向有效带宽',fmt(a.rate,2),'B/拍',copy?'按引擎用时 · 数据只计一次':'读写各 '+fmt(a.bytes)+' B');
      stat(copy?'引擎执行时间':'双向满载时间',fmt(copy?a.engine:a.counts.saturated),'拍',
        copy?'相对旧 DMA '+ratio(h.legacy_engine,a.engine):pct(a.counts.saturated,u)+' 的窗口');
      story(copy?'每复制一份数据，需要一次读和一次写':'两个方向传输不同的数据',
        copy?'本次复制 '+fmt(a.bytes)+' 字节。有效带宽只计目的地收到的数据。片上流量包含源读取和目标写回，采样窗口还包含启动与轮询。':
        '一边读回已知内容，一边写入另一块空间。逐字核对两个区域。窄端口按 4 KiB 边界分段，宽端口每拍最多接收和送出各 128 B。');
      if(copy)bars('相同复制任务 · 含启动和轮询的拍数',[
        ['V7.5 DMA',h.legacy_window],['M76 窄 DMA',h.narrow_window,!a.wide],['宽 DMA',h.wide_window,a.wide]]);
      else bars('相同传输量 · 双向合计 B/拍',[
        ['AXI128',h.axi128_aggregate,!a.tile],['宽端口',h.tile_aggregate,a.tile]],2);
    }else if(page==='stride'){
      const h=ref.stride.find(v=>v.pitch===c.pitch);
      stat('未获授权的请求',fmt(a.lost),'次','旧系统 '+fmt(h.legacy_waits)+' 次');
      stat('同任务加速比',ratio(h.legacy_window,u),'','旧系统 '+fmt(h.legacy_window)+' 拍');
      story('让两路 DMA 同时出发',
        '原来的四分区按低位顺序分配。新映射把行号参与分区选择。两份任务相隔 64 KiB，同拍启动时，相同的行序号会落到不同分区。',
        '分别提交相隔三拍，有些行距会重新冲突。此处使用相同行距和长度，其他负载仍需仲裁。');
      bars('两份矩形复制 · 采样拍数',[
        ['V7.5',h.legacy_window],['M76 分别启动',h.m76_window,!c.paired],['M76 同拍启动',h.paired_window,c.paired]]);
    }else if(page==='cache'){
      const sample=level=>ref.cache.find(v=>v.levels===level&&v.lines===c.lines&&!!v.traffic===c.traffic);
      stat('L1 / L2 命中',fmt(a.l1)+' / '+fmt(a.l2),'','共 '+fmt(a.requests)+' 次标量访问');
      stat('标量服务时间',fmt(a.scalar),'拍','宽端口收到 '+fmt(t[14])+' 条');
      story('三个标量端口，轮流访问同一组地址',
        '每个端口拥有 512 B L1，四个标量入口共享 4 KiB L2。L1 命中当拍返回，L2 命中仍需等一拍，但可以让出 SRAM 读端口。',
        '这三路流量由请求发生器提供。当前 SoC 实装一颗 B32。');
      const k=c.traffic?'tile_lines':'last_done';
      bars(c.traffic?'同期宽端口读取 · 16 B 传输条数':'三个端口全部完成 · 拍',
        [['旁路缓存',sample(0)[k],!c.cache],['L1 + L2',sample(2)[k],c.cache]]);
    }else if(page==='ddr'){
      stat('外存读写合计',fmt(a.rate,2),'B/拍','双向各 64 KiB · 模型吞吐');
      stat('在途读 / 写峰值',a.axi.readPeak+' / '+a.axi.writePeak,'笔','每方向独立 8 个额度');
      story('512 位 AXI 主口连接外部控制器',
        '每笔突发最长 64 拍，在 4 KiB 边界切开。当前模型每拍'+(c.duplex?'允许读写各一拍':'共享一个数据拍')+'，设定延迟 '+c.latency+' 拍。暂停概率作用于可服务的通道。',
        '这里使用同一时钟的响应模型。双时钟桥另做 RTL 验证，真实 DDR 还需要控制器、PHY 和板卡。');
      bars('两路 DMA 的计时窗口 · 拍',[['读取外存',a.engines[0].cycles],['写回外存',a.engines[1].cycles],['整段传输',u,true]]);
    }else if(page==='flow'){
      const f=a.flow,external=a.other!==undefined,h='N75-R'+c.rows;
      stat('N75 忙碌',fmt(a.n.cycles),'拍','计算发射占 '+pct(a.n.issues,a.n.cycles));
      stat(external?'流水相对顺序加速':'核心与访存',
        external?ratio(f?a.other:u,f?u:a.other):fmt(a.parallel),external?'':'拍',
        external?'两次独立执行并核对输出':'N75 同拍读写');
      story(external?'同样的输入、输出和外存设置':'从主机接口到计算阵列',
        external?'顺序模式先装完输入，再计算，最后回传。流水模式用硬件跟踪有效范围，输入一到就能开始计算。每段输出写完才交给 DMA。':
          '窗口包含上传、启动与读回。描述符已提前写入。与这里相比，外存模式还要考虑突发请求、传输延迟和读写竞争。',
        (f?'本轮有 '+fmt(f.overlap)+' 拍同时发射计算和传输片上数据。':'')+
        (c.task==='matrix'?'逐项验证 16,384 个有符号结果。':'逐项验证 48,000 个隐藏层激活和 20,000 个分类分数。'));
      bars('同一阵列 · 含数据传输的拍数',external?
        [['外存顺序',f?a.other:u,!f],['外存流水',f?u:a.other,!!f]]:
        [['AXI128',work(h,'axi').window,c.route==='axi'],['宽端口',work(h,'tile').window,c.route==='tile']]);
    }else if(page==='gpu'){
      const matrix=c.task==='matrix';
      stat('G7 忙碌',fmt(a.cycles),'拍','等待 SRAM 授权 '+fmt(a.schedule.wait)+' 拍');
      stat('含程序装载',fmt(a.cold),'拍',fmt(a.codeBytes/4)+' 条程序字');
      story(matrix?'最快的程序取决于运行次数':'复用同一块 G7 计算阵列',
        matrix?'从 698 种调度中分别选择重复运行和首次执行用时较短的版本。修改选项会重新编译 Fox 3 内核，装入 G7 并核对整张结果矩阵。':
          'G7 读取 2,000 张图和两层权重。程序算出隐藏层，再输出每张图的十个分数。全部数据与整数参考实现逐项对照。',
        '采样从上传输入开始，到读回最后一个结果结束。含装载用时还包括写入程序、参数和控制寄存器。');
      if(matrix)bars('三种调度 · 含程序装载的拍数',[
        ['原程序',work('G7','tile').cold,c.kernel==='panels'],
        ['重复执行优化',work('G7','tile-m76').cold,c.kernel==='panels-m76'],
        ['首次装载优化',work('G7','tile-once').cold,c.kernel==='panels-once']]);
      else bars('相同输入 · 含数据传输的拍数',[
        ['AXI128',work('G7','axi').window],['宽端口',u,true]]);
    }else if(page==='boot'&&c.program==='fields'){
      stat('有效像素',fmt(a.bytes/3),'个','RGB888 · 159 × 96 · 逐字节通过');
      stat('填充与装入重叠',fmt(a.parallel),'拍','外存读写共 '+fmt(a.dram.ar+a.dram.aw)+' 笔突发');
      fields(a);
      story('B32 通过五份描述符组织扫描行',
        '外存先存偶数行，再存奇数行。宽 DMA 把两块数据分别写到相隔 1,536 字节的位置，第二块的起点错开一行。最后由外存 DMA 写回。右图直接读取外存输出。',
        '每行只有 477 字节是像素。四段行距依次为 512、640、768 和 576 字节。检查整片片上与外存空间，包含行尾和区域外的保护字节。');
      bars('固件运行时各设备忙碌 · 拍',[
        ['B32',a.cpu.cycles],['外存读取',durationMask(32)],['宽 DMA',durationMask(128)],['外存写回',durationMask(64)],['采样窗口',u,true]]);
    }else if(page==='boot'){
      stat('矩阵输入与输出',fmt(a.bytes/1024),'KiB',a.jobs+' 组独立矩阵 · 每组 128³');
      stat('原子取号',fmt(a.total),'次','无重复 · 无缺号');
      story('由 B32 上的 Fox 2 程序发起任务',
        '固件在加载后运行。B32 在 N75 忙碌期间提交了 '+fmt(a.overlap)+' 条指令。启动计算前完成一次填充、复制和 65,533 字节的外存往返。每批结束后由 B32 读取结果首字。',
        '三个预留核心接口各发出 '+fmt(a.peers)+' 个原子加请求。ATOMIC 标出原子写回，独立于读写授权统计。逐项核验票号与矩阵结果。装载 '+fmt(a.boot)+' 拍另计。');
      bars('同一时间轴上的工作区间 · 拍',[['B32',a.cpu.cycles],['N75 忙碌',a.active],
        ['流水控制',a.durations.reduce((s,n)=>s+n,0)],['采样窗口',u,true]]);
    }
  }

  function fields(a){
    const put=(name,rgb)=>{
      const ctx=el(name).getContext('2d'),image=ctx.createImageData(a.width,a.height);
      for(let i=0;i<a.width*a.height;i++){
        for(let j=0;j<3;j++)image.data[4*i+j]=rgb[3*i+j];
        image.data[4*i+3]=255;
      }
      ctx.putImageData(image,0,0);
    };
    put('Input',a.fields);put('Output',a.output);
    el('Picture').hidden=false;
    const slider=el('Line'),addr=n=>'0x'+n.toString(16).toUpperCase().padStart(8,'0');
    function line(y){
      const src=(y>>1)+(y&1)*(a.height/2);
      el('InLine').style.top=100*(src+.5)/a.height+'%';
      el('OutLine').style.top=100*(y+.5)/a.height+'%';
      assign('From','行 '+src+'　'+addr(a.base+src*512));
      assign('To','行 '+y+'　'+addr(a.target+y*576));
      assign('Row',y+' / 95　·　'+(y&1?'奇数行':'偶数行')+'　·　477 B 已核对');
      slider.value=y;
    }
    for(const key of ['Input','Output']){
      el(key).onclick=e=>{
        const box=e.target.getBoundingClientRect();
        const i=Math.min(a.height-1,Math.max(0,Math.floor(a.height*(e.clientY-box.top)/box.height)));
        line(key==='Input'?2*(i%(a.height/2))+(i>=a.height/2?1:0):i);
      };
    }
    slider.oninput=()=>line(+slider.value);
    line(+slider.value);
  }
  function durationMask(mask){
    let n=0;
    for(const v of result.activity)if((v&mask)===mask)n++;
    return n;
  }
  // Lanes are [label, word index (-1 = activity), bit mask].
  function channels(){
    const b=['B32',-1,1],g=['G7',-1,2],n=['N75',-1,4],
      d=['XDMA',-1,24],r=['DDR R',-1,512],w=['DDR W',-1,1024],
      t=['TILE',4,0xffff0000],i=['ISSUE',-1,2048],f=['FLOW',-1,256],
      l=['L1',1,15],s=['L2',1,240],p=['COPY',-1,128];
    return {
      joint:[b,g,n,d,['DDR',-1,96],p],
      copy:c.path==='axi'?[['AXI R',-1,16384],['AXI W',-1,32768]]:c.path==='narrow'?[d]:[p,['TILE R',4,0xff0000],['TILE W',4,0xff000000]].slice(c.path==='tile'?1:0),
      stride:[['DMA 0',-1,8],['DMA 1',-1,16]],
      cache:[l,s,['CORE',1,0xf00],t],
      ddr:[['LOAD',-1,32],['STORE',-1,64],r,w],
      flow:['ddr','flow'].includes(c.route)?[r,n,i,w,...(c.route==='flow'?[f]:[])]:
        [n,i,c.route==='axi'?['AXI',-1,49152]:t],
      gpu:[g,['MAC',-1,4096],['G7 IO',2,(1<<15)|(1<<21)],t],
      boot:c.program==='fields'?[b,p,r,w]:[b,['COMMIT',-1,8192],n,['ATOMIC',0,0xff0000],r,w]
    }[page];
  }
  function initTrace(){
    let best=-1,busy=-1,idx=0;
    for(let j=0;j<result.clocks;j++){
      const mask=result.trace[8*j],lines=pop(mask)+pop(mask>>8),units=pop(result.activity[j]);
      if(lines>best){best=lines;peak=j}
      const score=((result.activity[j]&255)===255?1000:0)+lines*10+units;
      if(score>busy){busy=score;idx=j}
    }
    cursor=page==='joint'?idx:peak;
    el('Seek').max=result.clocks-1;
    const banks=el('Banks');
    for(let j=0;j<8;j++){
      const cell=make('div','B'+j);
      cell.append(make('span','R'),make('span','W'));banks.append(cell);
    }
    paint();
  }
  function paint(){
    if(!result||!dlg.open||page==='bench')return;
    const canvas=el('Trace'),box=canvas.getBoundingClientRect();
    if(!box.width||!box.height)return;
    const ctx=canvas.getContext('2d'),dpr=Math.min(3,devicePixelRatio||1);
    const w=Math.floor(box.width),h=Math.floor(box.height);
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    ctx.scale(dpr,dpr);ctx.textBaseline='middle';ctx.font='11px Consolas,monospace';
    const lanes=channels(),z=+el('Zoom').value,count=result.clocks;
    left=w>430?55:44;width=Math.max(1,w-left-6);
    span=Math.min(count,z?Math.ceil(count/z):Math.max(1,Math.floor(width/12)));
    start=Math.max(0,Math.min(count-span,cursor-Math.floor(span/2)));
    const step=(h-31)/(8+lanes.length),dy=step*.5,origin=j=>Math.round(3+j*step+(j>7?6:0));
    const columns=Math.min(span,width);
    ctx.fillStyle='#a7bed0';
    for(let j=0;j<lanes.length+8;j++){
      const y=origin(j);
      ctx.fillStyle='#adbed0';ctx.fillText(j<8?'B'+j:lanes[j-8][0],0,y+dy);
      ctx.fillStyle=j%2?'#1d2c3c':'#1b2937';ctx.fillRect(left,y,width,Math.max(2,Math.floor(step)-1));
    }
    // Every clock goes into exactly one density bucket, including short bursts.
    const bins=new Uint32Array(16+lanes.length);
    for(let j=0;j<columns;j++){
      const lo=Math.floor(j*span/columns),hi=Math.floor((j+1)*span/columns);
      bins.fill(0);
      for(let k=start+lo;k<start+hi;k++){
        const base=k*8,m=result.trace[base];
        for(let bit=0;bit<16;bit++)bins[bit]+=(m>>>bit)&1;
        for(let a=0;a<lanes.length;a++){
          const [,word,mask]=lanes[a],v=word===-1?result.activity[k]:result.trace[base+word];
          if(v&mask)bins[16+a]++;
        }
      }
      const x=left+Math.floor(j*width/columns);
      const wide=Math.max(1,Math.floor((j+1)*width/columns)+left-x-(width/columns>=5?1:0));
      for(let bit=0;bit<bins.length;bit++)if(bins[bit]){
        const lane=bit<16?bit&7:bit-8,group=bit>>3;
        ctx.globalAlpha=.27+.73*Math.sqrt(bins[bit]/(hi-lo));
        ctx.fillStyle=colors[group];
        ctx.fillRect(x,origin(lane)+(group===1?Math.floor(dy):0),wide,
          Math.max(1,Math.floor(group===2?step:dy)-1));
      }
    }
    ctx.globalAlpha=1;
    const marks=Math.min(span-1,Math.max(1,Math.floor(width/95)));
    for(let j=0;j<=marks;j++){
      const frac=marks?j/marks:0,x=Math.floor(left+width*frac);
      ctx.fillStyle='#bacfdf';ctx.textAlign=j===0?'left':j===marks?'right':'center';
      ctx.fillText('T '+fmt(start+Math.round((span-1)*frac)),x,h-8);
      ctx.fillStyle='#cadfff30';ctx.fillRect(x,0,1,h-20);
    }
    seek(cursor);
  }
  function seek(v){
    if(!result)return;
    cursor=Math.min(result.clocks-1,Math.max(0,Math.round(v)));
    if(cursor<start||cursor>=start+span){paint();return}
    // Keep the marker inside the graph even before ResizeObserver repaints it.
    const markerPct=100*(left+width*(cursor-start+.5)/span)/(left+width+6);
    el('Cursor').style.left='clamp(5px, '+markerPct+'%, 100% - 5px)';
    el('Seek').value=cursor;
    assign('Tick','T '+fmt(cursor));
    const offset=cursor*8,A=result.activity[cursor];
    const [m,h,g,n,t]=result.trace.subarray(offset,offset+5);
    const r=pop(m)*16,w=pop(m>>8)*16,lock=m>>>16&255;
    const value=make('b',fmt(r+w));value.append(make('em','B / 256 B'));
    el('Meter').replaceChildren(value,'读 '+r+' B　·　写 '+w+' B　·　占用 '+pct(r+w,256));
    for(const [i,b] of [...el('Banks').children].entries()){
      b.children[0].className=(m>>i)&1?'mr':'';
      b.children[1].className=(m>>(i+8))&1?'mw':(lock>>i)&1?'ma':'';
      b.children[1].textContent=(lock>>i)&1?'A':'W';
    }
    const tags=units.filter((_,j)=>(A>>j)&1);
    if(lock)tags.push('A · 原子写回 × '+pop(lock));
    if(A&0xc000)tags.push('AXI128');
    if(t>>>16&&!(A&128))tags.push('TILE');
    if(h&0xf00)tags.push('标量');
    el('Tags').replaceChildren(...(tags.length?tags:['无活动设备']).map(s=>make('span',s)));
    const pair=(a,b)=>a+' / '+b;
    el('Signals').replaceChildren(
      make('div','L1 / L2 命中　'+pair(pop(h&15),pop(h>>4&15))+'　·　多播 '+pop(m>>>24)),
      make('div','16 B 通道读 / 写　'+pair(pop(g>>12&63),pop(g>>18&63))),
      make('div','N75 读 / 写　'+pair(pop(n>>16&15)*16,pop(n>>24&15)*16)+' B'),
      make('div','宽端口读 / 写　'+pair(pop(t>>16)*16,pop(t>>>24)*16)+' B'));
  }
  function play(){
    if(playing){stop();return}
    if(!result)return;
    if(cursor===result.clocks-1)seek(0);
    const initial=cursor,speed=+el('Zoom').value?Math.max(12,span/9):7;
    const at=performance.now();
    assign('Play','暂停');
    function tick(now){
      const to=initial+Math.floor((now-at)*speed/1000);
      if(to>cursor)seek(to);
      if(cursor<result.clocks-1)playing=requestAnimationFrame(tick);
      else stop();
    }
    playing=requestAnimationFrame(tick);
  }
  function point(e){
    const x=(e.clientX-el('Trace').getBoundingClientRect().left-left)/width;
    stop();seek(start+Math.min(span-1,Math.floor(Math.max(0,x)*span)));
  }
  const canvas=el('Trace');
  canvas.onpointerdown=e=>{drag=true;canvas.setPointerCapture(e.pointerId);point(e)};
  canvas.onpointermove=e=>{if(drag)point(e)};
  canvas.onlostpointercapture=()=>{drag=false};
  el('Zoom').onchange=()=>{stop();paint()};
  el('Seek').oninput=e=>{stop();seek(+e.target.value)};
  el('Prev').onclick=()=>{stop();seek(cursor-1)};
  el('Next').onclick=()=>{stop();seek(cursor+1)};
  el('Peak').onclick=()=>{stop();seek(peak)};
  el('Play').onclick=play;
  const resize=new ResizeObserver(()=>{
    if(!frame&&dlg.open&&result)frame=requestAnimationFrame(()=>{frame=0;paint()});
  });
  resize.observe(el('Plot'));
  el('Csv').onclick=()=>{
    if(result)download('m76-'+page+'.csv',E.csv(result));
  };
  el('Json').onclick=()=>{
    if(result)download('m76-'+page+'.json',JSON.stringify(E.record(page,c,result,ref.version),null,2)+'\n');
  };
  const source=el('File');
  const sourceFiles=['m76.fox2','fields.fox2','lib/fabric.fox2','panels-m76.fox3','panels-once.fox3','bf_m76_grid.v','bf_xmem.v',
    'bf_b32_soc.v','bf_map.vh','bf_n75.v','bf_n75_sink.v',
    ...Object.keys(files).filter(k=>/^bf_m76_.*\.vh?$|^m76-.*\.js$/.test(k))];
  for(const key of new Set(sourceFiles))source.add(new Option(key,key));
  source.onchange=()=>{assign('Text',files[source.value]);el('Text').scrollTop=0};
  el('Source').onclick=()=>{
    const area=el('Code');area.hidden=!area.hidden;
    assign('Source',area.hidden?'源代码':'收起源码');
    if(area.hidden)return;
    source.value=({boot:c.program==='fields'?'fields.fox2':'m76.fox2',joint:'m76-programs.js',gpu:c.task==='matrix'?c.kernel+'.fox3':'m76-programs.js',flow:'bf_m76_flow.v',
      copy:'bf_m76_copy.v',ddr:'bf_m76_dma.v',cache:'bf_m76_cache.v'})[page]||'bf_m76_grid.v';
    if(!source.value)source.selectedIndex=0;
    source.onchange();area.scrollIntoView({block:'nearest'});
  };
  el('Save').onclick=()=>download(source.value.split('/').pop(),files[source.value]);
  function scaling(root,areas){
    const rows=files['m76-async.csv'].trim().split(/\r?\n/).slice(1).map(s=>s.split(',').map(Number));
    const size=Object.fromEntries(areas.map(([k,v])=>[k,+v]));
    const box=make('section'),form=make('div','','m76section'),plot=make('div','','m76scale'),
      note=make('p'),path=make('select'),metric=make('select');
    path.id='m76Bandwidth';path.setAttribute('aria-label','双时钟验证中的外存接口');
    path.add(new Option('读写共享','0'));path.add(new Option('读写独立','1'));
    metric.id='m76Metric';metric.setAttribute('aria-label','阵列比较指标');
    metric.add(new Option('系统时钟数 · 越少越好','time'));
    metric.add(new Option('有效 MAC / 拍','mac'));
    metric.add(new Option('每千 LC 有效 MAC / 拍','density'));
    form.append(make('h3','外存供数速度会怎样影响两种阵列？'),path,metric);
    box.append(form,make('p','独立 Verilator 整机记录 · B32 固件，8 组 128³ 矩阵、一次填充复制与外存往返、3,080 次原子取号。横向比较外存接口与系统时钟的频率比。'),plot,note);
    root.append(box);
    function render(){
      const samples=rows.filter(r=>r[2]===+path.value);
      const measure=([r,,,t])=>metric.value==='time'?t:
        8*128**3/t*(metric.value==='density'?1000/size[r===16?'soc':'soc-r32']:1);
      const max=Math.max(...samples.map(measure));
      plot.replaceChildren();
      for(const half of [3,5,7,11]){
        const group=make('div'),[a,b]=samples.filter(r=>r[1]===half);
        group.append(make('b','外存 '+fmt(5/half,2)+' ×'));
        for(const sample of [a,b]){
          const row=make('div'),val=measure(sample),bar=make('span'),ink=make('i');
          ink.style.width=100*val/max+'%';bar.append(ink);
          row.append('R'+sample[0],bar,make('b',fmt(val,metric.value==='time'?0:2)));group.append(row);
        }
        const better=measure(a)===measure(b)?'持平':
          (measure(a)<measure(b))===(metric.value==='time')?'R16 领先':'R32 领先';
        group.append(make('small',better+' · '+fmt(Math.max(measure(a),measure(b))/Math.min(measure(a),measure(b)),3)+'×'));
        plot.append(group);
      }
      note.textContent=metric.value==='density'?
        '用全程有效吞吐除以对应计算子系统的估计 LC 数量，再乘 1,000。此指标只衡量逻辑资源。R16 与 R32 还分别占用 '+areas.find(r=>r[0]==='soc')[6]+' 和 '+areas.find(r=>r[0]==='soc-r32')[6]+' 个 DSP。':
        '每组都逐字节核对 1 MiB 的外存模型。地址和写响应延迟 24 个外存时钟，通道按固定节奏暂停。即使两钟同频，此处仍经过跨时钟队列。实际频率与带宽需要板上测量。';
    }
    path.onchange=metric.onchange=render;render();
  }
  function bench(){
    const root=el('Tables');root.replaceChildren();
    const areas=files['m76-area.csv'].trim().split(/\r?\n/).slice(1).map(s=>s.split(','));
    scaling(root,areas);
    function table(title,caption,columns,rows){
      const section=make('section'),scroll=make('div','','m76roll'),data=make('table');
      const header=make('tr');header.append(...columns.map(s=>make('th',s)));data.append(header);
      for(const values of rows){
        const tr=make('tr');tr.append(...values.map(x=>make('td',typeof x==='number'?fmt(x):x)));data.append(tr);
      }
      scroll.append(data);section.append(make('h3',title),make('p',caption),scroll);root.append(section);
    }
    const lines=ref.transfer;
    table('搬运同一份数据需要多少拍','复制按引擎计时，有效带宽将一读一写计为一次复制。双向带宽测量独立的读和写，计入首尾开销。',
      ['单向大小','旧 DMA','窄 DMA','宽 DMA','加速比','复制 B/拍','AXI 双向 B/拍','宽口双向 B/拍'],
      lines.map(a=>[fmt(a.bytes)+' B',a.legacy_engine,a.narrow_engine,a.wide_engine,
        ratio(a.legacy_engine,a.wide_engine),fmt(a.copy_payload_per_engine_clock,2),
        fmt(a.axi128_aggregate,2),fmt(a.tile_aggregate,2)]));
    const path={'legacy-axi':'V7.5 AXI128','legacy-pipeline':'V7.5 AXI 交叠','axi':'AXI128',
      'tile':'宽端口','tile-once':'宽口 · 首次','tile-m76':'宽口 · 重复','ddr':'外存顺序','flow':'外存流水',
      'duplex':'外存流水 · 双向','slow':'外存流水 · 高延迟'};
    for(const task of ['matrix','2000']){
      table(task==='matrix'?'128 × 128 矩阵乘法':'2,000 张手写数字 · 64 → 24 → 10',
        '全程从发送输入到读回结果。含装载还计入固件、内核或描述符准备。外存基准使用 24 拍延迟、读写共享 64 B/拍的模型。双向模型每方向各 64 B/拍。高延迟模型设置 128 拍延迟与 25% 随机暂停。',
        ['计算单元','传输路径','核心拍数','装载拍数','全程拍数','含装载拍数','全程 MAC/拍'],
        ref.workloads.filter(a=>a.task===task).map(a=>[a.engine,path[a.route],a.core,a.stage,a.window,a.cold,fmt(a.mac_per_window_clock,2)]));
    }
    table('硬件成本 · Xilinx 7 系列映射','Yosys ABC9 独立综合。soc、soc-r32 和 soc-legacy 是包含 CPU、G7 与 N75 的完整计算子系统，不叠加单块数字。不含显示和外存控制器。尚无布局布线、功耗和板上频率结果。',
      ['配置','估计 LC','LUT1–6','FF','RAMB36','RAMB18','DSP48'],areas.map(([k,...vs])=>[k,...vs.map(Number)]));
    const box=make('div','','m76tools');box.append(make('span','固定种子的参考数据 · 下载 CSV'));
    for(const key of Object.keys(files).filter(k=>/^m76-.*\.csv$/.test(k)).sort()){
      const button=make('button',key.slice(4,-4));
      button.onclick=()=>download(key,files[key]);box.append(button);
    }
    root.append(box);
  }
  function select(tab){
    cancel();result=null;page=tab;
    for(const a of pageButtons)a.setAttribute('aria-pressed',a.dataset.mpage===page);
    el('Live').hidden=page==='bench';el('Bench').hidden=page!=='bench';
    el('Code').hidden=true;assign('Source','源代码');el('Zoom').value='1';
    dlg.scrollTop=0;
    if(page==='bench')bench();
    else {controls();launch()}
  }
  function open(){
    clearKeys();if(!dlg.open)dlg.showModal();
    select(page);
  }
  el('Run').onclick=()=>{
    if(worker){cancel();assign('Run','重新运行');assign('Empty','已停止采样');state('已停止本次运行','wait')}
    else launch();
  };
  for(const a of pageButtons)a.onclick=()=>select(a.dataset.mpage);
  el('Close').onclick=()=>dlg.close();
  dlg.addEventListener('close',()=>{
    cancel();result=null;if(url)URL.revokeObjectURL(url);url=null;
  });
  $('#openM76').onclick=open;
  if(query.get('lab')==='memory'&&!$('dialog[open]')){
    if(pageButtons.some(n=>n.dataset.mpage===query.get('tab')))page=query.get('tab');
    for(const [k,[,items]] of Object.entries(options)){
      const match=items.find(([v])=>String(v)===query.get(k));
      if(match)c[k]=match[0];
    }
    open();
  }
  return {open};
})();
