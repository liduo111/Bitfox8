// All scores, activations, observations and event times shown here come
// from the completed worker transaction. Reference tables are separate.
function dashboardUI(u){
  const {$,t,num,legend,on,esc,hex}=u;
  let clip=0,frame=0,playing=!matchMedia('(prefers-reduced-motion:reduce)').matches;
  const names=()=>t([['向左箭头','向上箭头','向右箭头','叉号','加号','圆环','菱形','暂停'],
    ['左移','不变','右移'],['上移','不变','下移'],['缩小','放大']],
    [['Left arrow','Up arrow','Right arrow','Cross','Plus','Ring','Diamond','Pause'],
    ['Left','Still','Right'],['Up','Still','Down'],['Shrink','Grow']]);
  const heads=()=>t(['形状','水平','垂直','尺度'],['Shape','Horizontal','Vertical','Scale']);
  const acc=['#338572','#449387','#6678c3','#6678c3','#c86a34'];
  function metrics(){
    const {result:a,task}=u.data,c=a.trace.counts,h=a.trace.rows,r=a.clocks;
    const sum=k=>h.reduce((z,b)=>z+b[k],0);
    const load=r.load+r.upload-r.overlap;
    const bars=[[load,'#7596a0',t('装载','Load')],[r.launch,'#e3a149',t('启动','Start')],
      [r.execution,'#208671',t('执行','Run')],[r.read+r.drain,'#7e83bb',t('读回','Read')]];
    const items=task==='tasks'?[
      [t('创建任务','Spawns'),sum('fresh')],[t('时钟中断','Timers'),sum('timers')],
      [t('任务切换','Switches'),sum('switches')],[t('恢复核对','Restores'),sum('restored')],
      [t('系统调用','Syscalls'),sum('syscalls')],[t('核间中断','IPIs'),sum('ipi')]
    ]:task==='duet'?[
      [t('视频完成','Video end'),a.videoEnd],[t('滤波完成','Filter end'),a.sensorEnd],
      [t('四项全对','Correct clips'),a.accuracy.joint],[t('采样点','Samples'),a.samples],
      [t('设备同忙','Both busy'),c.both],[t('任务切换','Switches'),sum('switches')]
    ]:task==='relay'?[
      ['GPU',c.gpu],['NPU',c.npu],['DMA',c.dma],
      [t('并发峰值','Peak'),a.peak],[t('三设备同忙','All busy'),c.dmaBoth],[t('重试','Retries'),+a.retry]
    ]:a.mode==='cpu'?[
      ['DOT16',c.cpuDots],['MAC',a.usefulMAC],
      [t('应用核拍','Task ticks'),sum('work')],[t('内核核拍','Kernel ticks'),sum('kernel')],
      [t('有效核数','CPU cores'),a.cores],[t('提交指令','User retires'),sum('userCommits')]
    ]:[
      [t('GPU 忙','GPU busy'),c.gpu],[t('NPU 忙','NPU busy'),c.npu],
      [t('同时忙','Both busy'),c.both],[t('等待写回','Read holds'),c.waitRows],
      ...(task==='motion'?[[t('两端乘加','Dual MAC'),c.dualMAC],[t('三类乘加','Triple MAC'),c.tripleMAC]]:
        [[t('三设备并行','With DMA'),c.dmaBoth],[t('进度通知','Signals'),c.posts]])
    ];
    const footer=(task==='motion'||task==='duet')&&a.jobs?
      t('各核完成段数','Clips per core')+'　'+Array.from(a.jobs.slice(0,a.cores),(v,i)=>'H'+i+' · '+v).join('　'):
      task==='relay'?t('队列容量','Queue depth')+'　3 × 16　·　'+num(a.commands.length)+t(' 个请求',' requests'):
      task==='pulse'?t('DMA 快照','Snapshot')+' 48 KiB　·　'+num(c.dma)+' '+t('拍','clocks'):
      t('内核','Kernel')+' '+num(sum('kernel'))+'　·　WFI '+num(sum('sleep'))+' '+t('核拍','core ticks');
    $('metrics').innerHTML=`<div class="hd"><h2>${t('本次运行','This run')}</h2><b class="chip">RTL · ${a.cores}P</b></div>
      <div class="readings"><div><figcaption>${t('执行拍数','Execution clocks')}</figcaption>
      <strong class="hot">${num(r.execution)}</strong></div><div><figcaption>${a.resident?t('复用总拍数','Warm total'):t('冷启动总拍数','Cold total')}</figcaption>
      <strong>${num(r.total)}</strong></div></div>
      <div><div class="segments">${bars.map(([v,k])=>`<i style="flex:${v};background:${k}"></i>`).join('')}</div>
      ${legend(bars.map(([v,k,s])=>[k,s+' '+num(v)]))}</div>
      <div class="metrics">${items.map(([s,v])=>`<div class="row"><span>${s}</span><strong>${num(v)}</strong></div>`).join('')}</div>
      <div class="metricFoot">${footer}</div>`;
  }
  function raster(el,data,w,h,{signed=false,max=0,grid=false}={}){
    const cell=grid?12:1;
    el.width=w*cell;el.height=h*cell;
    const g=el.getContext('2d');
    if(!max){for(const x of data)max=Math.max(max,Math.abs(x));max=max||1}
    const pix=g.createImageData(w,h);
    for(let i=0;i<w*h;i++){
      const v=Math.pow(Math.min(1,Math.abs(data[i])/max),grid?.88:.7),j=i*4;
      const hot=signed&&data[i]<0;
      pix.data[j]=11+v*(hot?244:101);
      pix.data[j+1]=34+v*(hot?101:212);
      pix.data[j+2]=43+v*(hot?47:167);
      pix.data[j+3]=255;
    }
    if(grid){
      const m=document.createElement('canvas');m.width=w;m.height=h;
      m.getContext('2d').putImageData(pix,0,0);
      g.imageSmoothingEnabled=false;g.drawImage(m,0,0,w*cell,h*cell);
      g.fillStyle='rgba(4,21,32,.35)';
      for(let i=1;i<16;i++){g.fillRect(i*cell-1,0,1,192);g.fillRect(0,i*cell-1,192,1)}
    }else g.putImageData(pix,0,0);
  }
  function drawFrame(){
    if(!$('video')||!u.data?.result.pixels)return;
    const a=u.data.result,base=1024*clip+frame*256;
    raster($('video'),a.pixels.subarray(base,base+256),16,16,{max:127,grid:true});
    for(const b of $('film').children)b.classList.toggle('on',Number(b.dataset.i)===frame);
    $('play').textContent=playing?'Ⅱ':'▶';
    $('play').ariaLabel=playing?t('暂停','Pause'):t('播放','Play');
  }
  function inspect(n){
    const a=u.data.result;
    clip=(n+a.count)%a.count;frame=0;
    $('pick').value=clip;
    $('label').textContent=(clip+1)+' / '+a.count;
    Array.from($('film').children).forEach((b,i)=>{
      const offset=clip*1024+i*256;
      raster(b.firstChild,a.pixels.subarray(offset,offset+256),16,16,{max:127});
    });
    drawFrame();
    const lines=[],details=[];
    let off=clip*16;
    for(const [i,choices] of names().entries()){
      const scores=a.scores.slice(off,off+choices.length);
      const id=(a.predictions[clip]>>>(8*i))&255,truth=a.labels?.[4*clip+i];
      const correct=truth===undefined||id===truth,min=Math.min(...scores),scale=Math.max(1,Math.max(...scores)-min);
      const divs=Array.from(scores,(s,j)=>`<i title="${choices[j]} · ${s}" class="${id===j?(correct?'win':'win wrong'):''}" style="--size:${6+94*(s-min)/scale}%"></i>`);
      lines.push(`<div><div class="row"><span>${heads()[i]}</span>
        <strong>${choices[id]} <b class="${correct?'':'miss'}">${truth===undefined?'':correct?'✓':'×'}</b></strong></div>
        <div class="logits">${divs.join('')}</div>
        ${correct?'':`<small class="miss">${t('标签','Label')} · ${choices[truth]}</small>`}</div>`);
      details.push(`<section><h3>${heads()[i]} · ${choices[truth??id]}</h3>${Array.from(scores,(s,j)=>
        `<div class="row ${j===id?'high':''}"><span>${choices[j]}</span><code>${num(s)}</code></div>`).join('')}</section>`);
      off+=choices.length;
    }
    $('predictions').innerHTML=lines.join('');
    const y=a.layers,owner=a.owners[clip];
    const stages=y.h1?[
      ['N75 · L1','4 × 64',y.h1,256,32],
      ['N75 · L2','4 × 16',y.feature,64,16],
      ['G7 · L3','1 × 64',y.h3,64,16],
      ['G7 · L4','1 × 32',y.h4,32,8],
      ['H'+owner+' · L5','1 × 16',a.scores,16,4]
    ]:[];
    $('layers').hidden=u.page!=='lab';
    $('layers').innerHTML=`<div class="hd"><h2>${t('当前视频的中间值','Selected clip tensors')}</h2>
      <button class="plain" id="locate">H${owner} · CLK ${num(a.times[clip])} ↗</button></div>
      ${stages.length?`<div class="stages">${stages.map(([name,dim,data,n],i)=>{
        const x=data.subarray(n*clip,n*clip+n);
        return `<section style="--color:${acc[i]}"><div class="row"><b>${name}</b>${dim}</div>
          <canvas id="stage${i}"></canvas><small>${data.BYTES_PER_ELEMENT===1?'INT8':'INT32'} · ${num(Math.min(...x))} … ${num(Math.max(...x))}</small></section>`;
      }).join('')}</div>`:''}
      <p>${stages.length?t('L1 和 L3 来自设备内部打包引脚，其余取自共享内存。绿色为正，橙色为负，各层独立缩放。','L1 and L3 are tapped at pack outputs. Other layers come from shared memory. Each scale is local, with positive values in green and negatives in orange.'):t('纯 CPU 模式下中间激活保留在各核私有存储中。','The CPU path retains its intermediate activations in private storage.')}</p>
      <p>${!a.labels?t('无标签输入。以下是全部 16 个原始分数，着色行为预测。','Unlabeled input. Highlighted rows show predictions across all 16 scores.'):t('下面列出全部 16 个原始分数。小标题为正确标签，着色行为预测。条形按每项的分数范围缩放。','All 16 raw scores. Headings show the labels, highlighted rows show predictions. Bars use the range within each head.')}</p>
      <div id="scores">${details.join('')}</div>`;
    for(const [i,[,,data,n,w]] of stages.entries())
      raster($('stage'+i),data.subarray(n*clip,n*clip+n),w,n/w,{signed:true});
    $('locate').onclick=()=>u.jump(a.times[clip]);
  }
  function motion(){
    const a=u.data.result;
    $('workTitle').innerHTML='Motion-4 <span>4 × 16 × 16</span>';
    $('workStatus').innerHTML=!a.accuracy?t('无标签输入','Unlabeled input'):`<span>${t('四项全对','All correct')}</span>${a.accuracy.joint} / ${a.count}`;
    $('visual').innerHTML=`<div class="preview">
      <div class="input"><canvas id="video" aria-label="16 by 16 input"></canvas><div id="film">${[0,1,2,3].map(i=>
       `<button data-i="${i}" aria-label="Frame ${i+1}"><canvas></canvas></button>`).join('')}</div></div>
      <div id="predictions"></div></div>
      <div id="playback"><button id="play"></button><button id="prevClip" aria-label="Previous clip">‹</button>
      <span id="label"></span><button id="nextClip" aria-label="Next clip">›</button>
      <input type="range" id="pick" aria-label="Clip" min="0" max="${a.count-1}">
      <button id="mistake" ${a.accuracy?'':'hidden'}>${a.accuracy?.errors.length?t('下个错例','Next error'):t('看雨幕错例','Rain errors')}</button></div>`;
    on('pick','input',e=>inspect(+e.target.value));
    on('prevClip','click',()=>inspect(clip-1));on('nextClip','click',()=>inspect(clip+1));
    on('play','click',()=>{playing=!playing;drawFrame()});
    on('film','click',e=>{
      const b=e.target.closest('button');
      if(b){playing=false;frame=Number(b.dataset.i);drawFrame()}
    });
    on('mistake','click',()=>{
      if(!a.accuracy)return;
      const errors=a.accuracy.errors;
      if(!errors.length)u.rain();
      else inspect(errors.find(x=>x>clip)??errors[0]);
    });
    inspect(clip);
  }
  setInterval(()=>{
    if(!playing||document.hidden||!$('video')||u.page!=='lab')return;
    frame=(frame+1)%4;drawFrame();
  },520);
  function duet(){
    const a=u.data.result,k=a.samples,L=a.clocks.execution;
    const placements=t(['先视频后滤波','共享 H3','滤波独占 H3','分摊给 H1–H3'],
      ['Video first','Share H3','Reserve H3','Share H1–H3']);
    const title=mode=>placements[Duet.placements.indexOf(mode)];
    const x=i=>(900*i/(k-1)).toFixed(2);
    const poly=(v,off)=>Array.from({length:k},(_,i)=>x(i)+','+(63-v[off+i]*.028).toFixed(2)).join(' ');
    const pct=n=>(n*100/L).toFixed(3)+'%';
    const row=(caption,first,end,color)=>`<button class="duetBar" data-when="${end}" title="CLK ${first} … ${end}">
      <span>${caption}</span><span><i style="margin-left:${pct(first)};width:${pct(end-first)};background:${color}"></i></span>
      <b>${num(end)} ↗</b></button>`;
    $('workTitle').innerHTML=`Duet <span>Motion-4 + FIR</span>`;
    $('workStatus').textContent=title(a.placement);
    $('visual').innerHTML=`${legend([['#a7b7e4',t('输入','Input')],['#69e7bd',t('滤波','Filter')]])}
      <div id="duetWave"><svg role="img" aria-label="Input and filtered samples" viewBox="0 0 900 126" preserveAspectRatio="none">
        <path d="M0,63H900 M0,20H900 M0,106H900" stroke="#2d464d"/>
        <polyline points="${poly(a.sensor,2)}" stroke="#929eca"/>
        <polyline points="${poly(a.filtered,0)}" stroke="#69e7bd"/></svg>
        <i></i></div>
      <div class="duetRead"><input type="range" aria-label="Sensor sample" id="sample" min="0" max="${k-1}"><output id="sampleValue"></output></div>
      <div id="duetBars">${row(t('视频','Video'),0,a.videoEnd,'#71a2ed')}
        ${a.intervals.map(({h,start,end})=>row('H'+h+' FIR',start,end,'#61cda9')).join('')}</div>
      <small>${t('点击任一完成时间，跳到该拍的指令。色带包含等待和抢占。','Select an end time to see the instructions. Intervals include waits and preemption.')}</small>`;
    const read=i=>{
      $('sample').value=i;
      $('duetWave').style.setProperty('--at',100*i/(k-1)+'%');
      $('sampleValue').textContent=`#${i+1} · H${a.intervals.find(b=>i<b.hi).h}  ${a.sensor[i+2]} → ${a.filtered[i]}`;
    };
    read(Math.min(k-1,18));
    on('sample','input',e=>read(+e.target.value));
    on('duetWave','pointerdown',e=>{
      const box=e.currentTarget.getBoundingClientRect();
      read(Math.max(0,Math.min(k-1,Math.round((k-1)*(e.clientX-box.left)/box.width))));
    });
    for(const btn of document.querySelectorAll('[data-when]'))btn.onclick=()=>u.jump(+btn.dataset.when);
    // These presets are measured cold results. Edited programs and
    // unmatched configurations can still load a known control.
    const find=(n,q)=>u.assets.duet.filter(b=>+b.seed===813&&+b.samples===n&&+b.quantum===q);
    let rows=find(k,a.quantum);
    if(!rows.length)rows=find(320,2048);
    const best=Math.min(...rows.map(b=>+b.execution));
    $('layers').hidden=u.page!=='lab';
    $('layers').innerHTML=`<div class="hd"><h2>${t('双任务对照','Two-job controls')}</h2>
      <b class="chip">${rows[0].samples} FIR · Q ${rows[0].quantum}</b></div>
      <p>${t('按下下面的策略即可重跑内置对照。相同的四核程序同时收到 144 段视频和一组独立采样。视频与滤波列是程序记录的完成时间，执行列还包括所有任务退出。','Select a policy to replay a built-in control. One four-core binary receives 144 clips and independent samples together. Video and FIR show in-program end timestamps. Execution includes task retirement.')}</p>
      <div class="scroll"><table><thead><tr><th>${t('策略','Policy')}</th><th>${t('视频','Video')}</th><th>FIR</th><th>${t('执行','Execution')}</th><th>${t('冷启动','Cold total')}</th></tr></thead>
      <tbody>${rows.map((b,i)=>`<tr><td><button class="plain" data-duet-row="${i}">${title(b.placement)} ↗</button></td>
      <td>${num(b.video_end)}</td><td>${num(b.sensor_end)}</td><td>${+b.execution===best?`<b class="chip">${num(best)}</b>`:num(b.execution)}</td><td>${num(b.total)}</td></tr>`).join('')}</tbody></table></div>
      <p>${t('H0 调度加速器，同时参与视频推理。共享模式由 H3 的任务 1 滤波。独占模式让 H3 只做滤波。分摊模式把采样拆给 H1 到 H3 的任务 1，保留四个核的向量单元用于推理。试把 320 点的时间片改为 64 拍，观察策略排名的变化。','H0 dispatches the accelerators and works on video. Sharing uses H3 task 1. Reserving H3 gives it only the filter. Distributing across H1–H3 uses their second slots and keeps all four vector units available for inference. Try a 64-clock quantum at 320 samples.')}</p>`;
    for(const b of document.querySelectorAll('[data-duet-row]'))b.onclick=()=>u.duetPreset(rows[+b.dataset.duetRow]);
  }
  function sensors(){
    const a=u.data.result;
    $('workTitle').innerHTML='Pulse <span>384 × 128 → 32</span>';
    $('workStatus').innerHTML=`<span>${t('归一化总和','Sum')}</span>${num(a.sum)}`;
    $('visual').innerHTML=`<div class="legend"><span style="--color:#70e6c2">${t('正值','Positive')}</span>
      <span style="--color:#ff915d">${t('负值','Negative')}</span> · ${t('每列为一个采样点','One sample per column')}</div>
      <div id="sensorWrap"><canvas id="sensorCanvas" aria-label="384 samples by 32 sensors"></canvas></div>
      <div id="pulseRead"><span id="sensorNum"></span><input id="channel" type="range" min="0" max="31" value="8" aria-label="Channel"><strong id="sensorData"></strong></div>
      <canvas id="pulseLine" aria-label="Filter output"></canvas>
      <div class="under"><span>${t('32 个滤波器 · DMA 备份 48 KiB','32 filters · 48 KiB snapshot')}</span>
       <button id="sensorSwitch"></button></div>`;
    let raw=true,sample=96;
    function waveform(){
      const ch=+$('channel').value,values=raw?a.linear:a.scores,m=$('pulseLine');
      const peak=raw?Math.max(1,...Array.from({length:384},(_,i)=>Math.abs(values[32*i+ch]))):127;
      $('sensorNum').textContent='CH '+String(ch).padStart(2,'0');
      $('sensorData').textContent='#'+sample+' · '+num(values[32*sample+ch]);
      $('sensorWrap').style.setProperty('--line-y',(ch+.5)*100/32+'%');
      m.width=1152;m.height=130;
      const c=m.getContext('2d'),zero=raw?65:124;
      c.fillStyle='#345058';c.fillRect(0,zero,1152,1);
      for(let k=0;k<384;k++){
        const v=values[32*k+ch],h=(raw?60:118)*v/peak;
        c.fillStyle=v<0?'#ff9b61':'#67daba';c.fillRect(k*3,zero,2.5,-h);
      }
      c.fillStyle='#fbea8f';c.fillRect(sample*3,0,3,130);
    }
    on('channel','input',waveform);
    on('sensorCanvas','click',e=>{
      const r=e.target.getBoundingClientRect();
      $('channel').value=Math.min(31,Math.floor((e.clientY-r.y)*32/r.height));
      sample=Math.min(383,Math.floor((e.clientX-r.x)*384/r.width));
      waveform();
    });
    on('pulseLine','pointermove',e=>{
      const r=e.target.getBoundingClientRect();
      sample=Math.max(0,Math.min(383,Math.floor((e.clientX-r.x)*384/r.width)));
      waveform();
    });
    function matrix(){
      waveform();
      const data=raw?a.linear:a.scores;
      raster($('sensorCanvas'),Int32Array.from({length:12288},(_,i)=>data[(i%384)*32+Math.floor(i/384)]),
        384,32,{signed:true,max:raw?0:127});
      $('sensorSwitch').textContent=raw?t('看 GPU 归一化','Show normalized'):t('看 NPU 投影','Show projection');
    }
    on('sensorSwitch','click',()=>{raw=!raw;matrix()});matrix();
  }
  function relay(){
    const {commands,cores,placement,rounds}=u.data.result;
    const devices=['GPU','NPU','DMA'];
    const names={shared:t('共享 H0','Shared H0'),split:t('H0 专用 · 交错分配','H0 dedicated · mixed'),
      grouped:t('H0 专用 · 设备分组','H0 dedicated · grouped')};
    const colors=['#82e7c3','#ffb673','#a3b8ff','#ebadf4'];
    const count=commands.length;
    $('workTitle').innerHTML=`Relay <span>${cores*3} × ${rounds}</span>`;
    $('workStatus').innerHTML=`<span>${t('客户端','Clients')}</span>${cores*3}`;
    const header=legend(colors.slice(0,cores).map((color,h)=>[color,'H'+h]));
    const groups=devices.map((device,d)=>{
      const queue=commands.filter(r=>r.device===d).sort((a,b)=>a.order-b.order);
      const cols=Math.min(24,queue.length);
      return `<div class="pipe"><div><b>${device}</b><span>×${queue.length}</span></div>
        <div class="tickets" style="--n:${cols}">${queue.map(r=>`<button data-ticket="${r.ticket}"
          aria-label="${device} ${r.order+1} H${r.hart} T${r.client}" title="${device} #${r.order+1} · H${r.hart} T${r.client}"
          class="${r.failed?'failed':''}" style="--tone:${r.failed?'#ff715f':colors[r.hart]}"></button>`).join('')}</div></div>`;
    }).join('');
    $('visual').innerHTML=`<div class="queueLabel">${names[placement]}${header}</div>
      <div id="pipes">${groups}</div>
      <small>${t('每格是一条请求，按入队顺序排列。颜色表示发出请求的 CPU 核。','One cell per request in FIFO order. Colors identify the sending CPU.')}
        ${count>cores*3*rounds?t('红色表示超时。','Red marks the timeout.'):''}</small>
      <div id="receipt"></div>`;
    function show(ticket){
      const r=commands.find(x=>x.ticket===ticket);
      for(const b of $('pipes').querySelectorAll('button')){
        b.classList.toggle('chosen',Number(b.dataset.ticket)===ticket);
        b.setAttribute('aria-pressed',String(Number(b.dataset.ticket)===ticket));
      }
      const fields=[[t('提交','Posted'),r.posted],[t('取出','Dequeue'),r.dispatch],
        [t('开始','Start'),r.begin],[t('中断处理后','Reported'),r.complete]];
      $('receipt').innerHTML=`<div class="row"><strong>${devices[r.device]} #${r.order+1}　H${r.hart} · T${r.client}</strong>
        <button id="relayJump">${r.failed?t('超时','Timeout'):'CLK '+num(r.begin)} ↗</button></div>
        <div class="timestamps">${fields.map(([k,v])=>`<div><small>${k}</small><b>${num(v)}</b></div>`).join('')}</div>`;
      $('relayJump').onclick=()=>u.jump(r.begin);
    }
    on('pipes','click',e=>{
      const b=e.target.closest('button');
      if(b)show(+b.dataset.ticket);
    });
    show((commands.find(r=>r.failed)||commands[Math.floor(count/2)]).ticket);
    $('layers').hidden=u.page!=='lab';
    const col=[t('设备','Device'),t('序号','Order'),t('提交者','Client'),t('轮次','Round'),t('排队拍数','Queued'),
      t('设备忙拍数','Device busy'),t('提交到回执','To receipt'),t('结果','Result')];
    $('layers').innerHTML=`<div class="hd"><h2>${t('请求回执','Request receipts')}</h2><span class="chip">${count} / ${count}</span></div>
      <p>${t('在同一镜像中改变并发上限和任务分配，观察排队和执行各占多少时间。回执按设备开始时刻排序。','Change placement and the in-flight limit in the same image to separate queueing from device work. Receipts are ordered by device start.')}</p>
      <div class="scroll relayLog"><table><thead><tr>${col.map(n=>`<th>${n}</th>`).join('')}</tr></thead>
      <tbody>${commands.map(r=>`<tr><td>${devices[r.device]}</td><td>#${r.order+1}</td>
        <td>H${r.hart} · T${r.client}</td><td>${r.round+1}</td><td>${num(r.dispatch-r.posted)}</td>
        <td>${num(r.end-r.begin)}</td><td>${num(r.complete-r.posted)}</td>
        <td><button data-target="${r.begin}">${r.failed?'0x08':'OK'} ↗</button></td></tr>`).join('')}</tbody></table></div>`;
    $('layers').querySelectorAll('[data-target]').forEach(b=>b.onclick=()=>u.jump(+b.dataset.target));
  }
  function tasks(){
    const {result:a,modified}=u.data;
    const rows=a.trace.rows,k=rows.reduce((n,r)=>n+r.fresh,0);
    $('workTitle').innerHTML=modified?'Fox 4.1 <span>XRAM</span>':'FoxOS <span>Q8 · SVC</span>';
    $('workStatus').innerHTML=`<span>${t('已恢复','Restored')}</span>${num(rows.reduce((s,r)=>s+r.restored,0))}`;
    const colors=['#55d6b9','#ffb376','#b0c6ff','#ffdb7a'];
    let cards='';
    for(let i=0;i<(modified?16:4*a.cores);i++){
      const h=i>>2,j=i&3,when=a.raw[4*i+2];
      if(modified){
        cards+=`<button data-t="0"><b>0x${hex(i*16,2)}</b><span>${hex(a.raw[i*4])}</span></button>`;
      }else{
        const valid=a.raw[4*i+3]===0x81000000+i;
        cards+=`<button data-t="${when}" style="--color:${colors[j]}"><b>H${h} · T${j} ${valid?'✓':'!'}</b><span>${num(rows[h].slotCycles[j])} clk</span></button>`;
      }
    }
    $('visual').innerHTML=`<div class="taskmap">${cards}</div>
      <div class="under"><span>${modified?t('每行首字 · 下方是完整 256 字节','First word of each line · full 256 bytes below'):
        t('应用拍数 · 点击定位任务结束前的采样时刻','Task ticks · select to inspect a completion sample')}</span>
        <b>${num(k)} ${t('次创建','spawns')}</b></div>`;
    $('visual').querySelectorAll('[data-t]').forEach(b=>{
      if(+b.dataset.t)b.onclick=()=>u.jump(+b.dataset.t);
      else b.disabled=true;
    });
    $('layers').hidden=u.page!=='lab';
    $('layers').innerHTML=`<div class="hd"><h2>XRAM · 0x0000 – 0x00FF</h2></div>
      <p>${modified?t('程序写出的前 64 个字，按小端序读回。','First 64 words read back in little-endian order.'):
        t('每行对应一个任务，记录结果、起始与结束时间戳和完成标记。','Each row holds a result, start and end timestamps, and a completion marker.')}</p>
      <div class="scroll"><table><thead><tr><th>Offset</th><th>+0</th><th>+4</th><th>+8</th><th>+12</th></tr></thead>
      <tbody>${Array.from({length:16},(_,i)=>`<tr><td>0x${hex(i*16,4)}</td>${Array.from(a.raw.slice(4*i,4*i+4),v=>`<td><code>${hex(v)}</code></td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  function refresh(fresh=false){
    if(!u.data)return;
    const {result:a,task}=u.data;
    $('layers').hidden=true;
    if(fresh)clip=Math.min(a.count-1||0,u.errorClip?a.accuracy?.errors[0]||0:u.clip||0);
    metrics();
    if(a.failure){
      $('workTitle').textContent='Motion-4';
      $('workStatus').textContent=t('已拦截','Withheld');
      $('visual').innerHTML=`<div class="fault"><b>${a.failure===520?'NPU':'GPU'} · 0x${hex(a.failure,3)}</b>
        <p>${t('设备超过拍数预算。运行时已回收设备并阻止发布，完成标记保持为零，主机没有读取任何分类结果。','Watchdog expired. Device ownership is released. The publication marker remains zero and no predictions are returned.')}</p>
        <button id="retry">${t('关闭超时注入并重试','Retry without injection')}</button></div>`;
      $('retry').onclick=()=>u.retry();
    }else if(task==='motion')motion();
    else if(task==='duet')duet();
    else if(task==='pulse')sensors();
    else if(task==='relay')relay();
    else tasks();
  }
  function empty(){
    $('workTitle').textContent=u.task==='motion'?'Motion-4':u.task==='duet'?'Duet':u.task==='pulse'?'Pulse':u.task==='relay'?'Relay':'FoxOS';
    $('workStatus').textContent='';
    $('visual').innerHTML=`<div class="empty"><b>Q8 × G7 × N75</b><small>${t('等待整机执行结果','Waiting for the SoC')}</small></div>`;
    $('metrics').innerHTML=`<div class="empty"><b>—</b><span>${t('完成后展示本次拍数','Counts appear after the run')}</span></div>`;
    $('layers').hidden=true;
  }
  return {refresh,empty};
}

function comparisonUI(u){
  const {$,t,num,assets,on}=u;
  let selected=null;
  function refresh(){
    const metric=$('measure').value,tune=$('tune').value;
    const set=assets.bench.filter(x=>x.case==='common'&&x.mode==='cpu'&&[1,4].includes(+x.cores)||
      x.case===tune&&x.mode!=='cpu'&&+x.cores===4);
    set.sort((a,b)=>+b[metric]-a[metric]);
    const cpu=set.find(r=>r.cores==='4'&&r.mode==='cpu'),best=set.at(-1);
    const pct=(x,n=1)=>(100*x).toFixed(n)+'%';
    const mode=m=>({cpu:'CPU',serial:t('异构串行','Serial'),pipeline:t('软件流水线','Software'),stream:t('硬件流水线','Stream')})[m];
    $('bars').innerHTML=`<p>${t('已保存的 RTL 基准 · 输入种子 813 · 冷启动 · 同一份 4,124 字程序。条形越短越快。','Recorded RTL runs · seed 813 · cold launch · identical 4,124-word program. Shorter bars are faster.')}</p>
      <div class="chart"><div class="meter head">
      <div>${t('调度方式','Policy')}</div><div></div><div>${t('时钟拍数','Clocks')}</div>
      <div>vs 4P</div><div>${t('分块 / 波组','Tile / waves')}</div></div>
      ${set.map(x=>`<div class="meter ${x===best?'top':''}"><strong>${mode(x.mode)} · ${x.cores}P</strong>
        <div><i style="--size:${pct(x[metric]/set[0][metric],3)};--color:${x.mode==='cpu'?'#87979a':x.mode==='stream'?'#19806c':x.mode==='serial'?'#df865a':'#7589be'}"></i></div>
        <span>${num(x[metric])}</span><span>${(cpu[metric]/x[metric]).toFixed(2)}×</span>
        <span>${x.mode==='cpu'?'—':x.batch+' / '+x.waves}</span></div>`).join('')}</div>
      <div class="callout"><b>${(cpu[metric]/best[metric]).toFixed(2)}×</b>
       <span>${t('最快配置相对四核 CPU · 所有 2,304 个分数相同','Fastest vs four CPUs · identical 2,304 scores')}</span>
       <button id="runBest">${t('实跑最快配置','Run fastest')} ↗</button></div>
       <p>${t('每种异构调度用开发集种子 812 搜索 72 组配置。此处用留出集种子 813 重跑。冷启动包含重叠的程序与数据装载、启动、执行、结束和读回。','Each accelerator schedule searches 72 candidates on seed 812. The results above use held-out seed 813. Cold clocks include overlapped inputs, launch, execution, drain and readback.')}</p>`;
    $('runBest').onclick=()=>u.preset(best);
    const grid=assets.sweep.filter(x=>x.mode==='stream');
    const values=grid.map(x=>+x.execution),min=Math.min(...values),max=Math.max(...values);
    if(selected===null)selected=values.indexOf(min);
    const color=x=>{
      const s=Math.sqrt((x-min)/(max-min));
      return 'rgb('+[20+201*s,103+133*s,92+137*s].map(Math.round).join(',')+')';
    };
    let cells='<span></span>'+Array.from({length:18},(_,i)=>`<span>${i%2===0?(i+1)*8:''}</span>`).join('');
    for(let i=0;i<72;i++){
      if(!(i%18))cells+=`<span>${grid[i].waves}</span>`;
      cells+=`<button class="${i===selected?'on':''}" data-variant="${i}" style="--color:${color(values[i])}" aria-label="${grid[i].batch} / ${grid[i].waves} · ${values[i]}" title="${num(values[i])} CLK"></button>`;
    }
    $('map').innerHTML=`<h2>${t('硬件流水线 · 调度搜索','Hardware stream search')}</h2>
      <p>${t('已保存的开发集结果。横向为分块大小，纵向为波组数，绿色越深越快。选一个格子查看实测拍数。','Recorded development set. Columns are tile sizes, rows are waves. Darker green is faster. Select a cell to inspect it.')}</p>
      <div class="mapGrid">${cells}</div><div id="choice"></div>
      <p>${t('NPU 必须写完一行，GPU 才能读这一行。更大的分块也会推迟 CPU 拿到第一段视频的时间。','G7 can only read a row after N75 commits it. Larger tiles can delay the first classification on the CPUs.')}</p>`;
    const pick=i=>{
      selected=i;const r=grid[i];
      for(const b of document.querySelectorAll('[data-variant]'))b.classList.toggle('on',+b.dataset.variant===i);
      $('choice').innerHTML=`<div><b>${r.batch} / ${r.waves}　·　${num(r.execution)} CLK</b><br>
        <small>${t('首段时间戳','First timestamp')} ${num(r.first_timestamp)} · ${t('等待读取','Holds')} ${num(r.wait_rows)}</small></div>
        <button id="runCell">${t('实跑此格','Run cell')} ↗</button>`;
      $('runCell').onclick=()=>u.preset(r);
    };
    for(const b of document.querySelectorAll('[data-variant]'))b.onclick=()=>pick(+b.dataset.variant);
    pick(selected);
    const scenes=t(['清晰','街景','雨幕','遮挡'],['Clear','Street','Rain','Shade']);
    const total=assets.accuracy.filter(x=>x.order==='normal').reduce((n,r)=>n+Number(r.joint),0);
    $('accuracy').innerHTML=`<h2>${t('四项同时正确','All four heads correct')}</h2>
      <div class="row"><strong>${pct(total/4608,2)}</strong><span class="chip">${num(total)} / 4,608</span></div>
      <div class="scroll"><table><thead><tr><th>${t('场景','Scene')}</th><th>${t('正常','Normal')}</th>
        <th>${t('倒放','Reverse')}</th><th>${t('重复首帧','Freeze')}</th></tr></thead>
        <tbody>${scenes.map((s,i)=>`<tr><td>${s}</td>${assets.accuracy.slice(3*i,3*i+3).map(r=>`<td>${num(r.joint)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
      <p>${t('同一组 1,152 条合成轨迹分别渲染成四种场景。倒放时反转运动标签，重复首帧时保留原标签。','Four renders of the same 1,152 synthetic trajectories. Reversed clips use reversed motion labels. Frozen clips keep the original labels.')}</p>`;
  }
  on('measure','change',refresh);on('tune','change',refresh);
  return {refresh};
}
