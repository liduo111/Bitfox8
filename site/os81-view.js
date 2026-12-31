(()=>{
  'use strict';
  const $=id=>document.getElementById(id),all=s=>Array.from(document.querySelectorAll(s));
  const on=(id,event,fn)=>$(id).addEventListener(event,fn);
  const assets=JSON.parse($('payload').textContent);
  assets.files['duet.fox4']=Duet.link(assets.files['motion.fox4'],assets.files['duet.fox4']);
  const query=new URLSearchParams(document.documentElement.dataset.query?
    decodeURIComponent(document.documentElement.dataset.query):location.search);
  const embed=window.parent!==window;
  let english=query.get('lang')==='en',worker=null,running=false,dirty=false;
  let error='',counter=0,warming=false,codeFile='',exporting=false,leaveEditor=false;
  let pixels=null,generatedCount=144,fileRead=0,initialTick=Number(query.get('tick'));
  const tabNames=['lab','trace','bench','code'],tasks=['motion','duet','pulse','relay','tasks'];
  const t=(a,b)=>english?b:a;
  const num=n=>Number(n).toLocaleString('en-US'),hex=(n,w=8)=>(n>>>0).toString(16).padStart(w,'0').toUpperCase();
  const esc=x=>String(x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
  const legend=parts=>`<div class="legend">${parts.map(([color,name])=>`<span style="--color:${color}">${esc(name)}</span>`).join('')}</div>`;
  const choose=(options,v,f)=>options.includes(v)?v:f;
  const u={$,t,num,on,esc,hex,legend,assets,go,jump,preset,rain,retry,duetPreset,
    task:choose(tasks,query.get('task'),'motion'),page:choose(tabNames,query.get('tab'),'lab'),
    data:null,cores:4,errorClip:false,clip:0};
  const original=assets.files,sources={...original};
  const files=()=>({motion:['motion.fox4','temporal.g7'],duet:['duet.fox4','temporal.g7'],
    pulse:['pulse.fox4','pulse.fox3'],relay:['relay.fox4','pulse.fox3'],tasks:['switch.fox4']})[u.task];
  const extras=['foxos.b32','lib/hetero.fox4','lib/queues.fox4','bf_rt81.v'];
  const trace=timelineUI(u),display=dashboardUI(u),comparison=comparisonUI(u);
  $('duetSlice').innerHTML=$('slice').innerHTML;
  const url=URL.createObjectURL(new Blob([$('circuit').textContent],{type:'text/javascript'}));
  $('batch').innerHTML=Array.from({length:18},(_,i)=>`<option>${(i+1)*8}</option>`).join('');
  const config={policy:'stream',scene:'street',order:'normal',count:144,seed:813,first:0,port:'dual',
    duetPolicy:'stripe',samples:320,duetSlice:2048,
    placement:'auto',width:3,rounds:5,recover:false,batch:16,waves:2,slice:512,fault:'',sensorSeed:81,snapshot:false,resident:false};
  function setForm(params={}){
    setPixels(null);
    for(const [k,value] of Object.entries(config)){
      const input=$(k),next=params[k]??value;
      if(input.type==='checkbox')input.checked=next===true||next==='1';
      else{
        input.value=next;
        if(!input.value||!input.validity.valid)input.value=value;
      }
    }
    u.cores=u.task==='duet'?4:choose([1,2,3,4],+params.cores,4);
    if($('fault').value)$('resident').checked=false;
    u.clip=Math.max(0,Math.min(143,Math.floor(+params.clip||0)));
  }
  function sourceFile(name){
    codeFile=name;
    $('source').value=name;
    const readOnly=extras.includes(name);
    $('editor').value=sources[name];
    $('editor').readOnly=readOnly;
    $('restore').disabled=readOnly||running;
    editorNote();
  }
  function sourcesForTask(){
    const enabled=[...files(),...extras];
    $('source').innerHTML=enabled.map(k=>`<option>${k}</option>`).join('');
    sourceFile(files()[0]);
  }
  function changed(){return files().some(k=>sources[k]!==original[k])}
  function editorNote(){
    $('editorNote').textContent=(extras.includes(codeFile)?t('只读','Read only'):t('本次会话','Session edit'))+
      ' · '+$('editor').value.split('\n').length+t(' 行',' lines')+
      (u.data?'  /  '+num(u.data.result.words)+' words · '+num(u.data.stack)+' B stack':'');
  }
  function locale(){
    document.documentElement.lang=english?'en':'zh-CN';
    for(const b of all('[data-en]')){
      if(!b.dataset.zh)b.dataset.zh=b.textContent;
      b.textContent=t(b.dataset.zh,b.dataset.en);
    }
    $('locale').textContent=t('EN','中文');
    $('exit').hidden=!embed;
    $('editorHint').textContent=u.task==='tasks'?
      t('修改预置程序或编写自己的 FoxOS 任务。编译运行后可在控制台查看 XRAM 前 256 字节。','Edit the example or write your own FoxOS tasks. After a run, inspect the first 256 bytes of XRAM on the console.'):
      t('可修改 CPU 或 GPU 程序，运行时会与原始任务的数值和接口约定核对。内核与运行库只读。','Edit the CPU or GPU program. Runs check the original numerical and interface contract. The kernel and library are read-only.');
    editorNote();
  }
  function render(){
    locale();
    const motion=u.task==='motion',accelerated=motion&&$('policy').value!=='cpu';
    const label={lab:t('异构计算实验台','Heterogeneous lab'),trace:t('逐拍追踪','Cycle trace'),
      bench:t('性能对比','Benchmarks'),code:t('源码实验','Source editor')}[u.page];
    document.title=label+' · Bitfox 8 V8.1';
    $('title').textContent=label;
    $('controls').hidden=$('jobs').hidden=$('strip').hidden=u.page==='bench';
    $('policyBox').hidden=!motion;
    $('sliceBox').hidden=motion||u.task==='duet';
    $('cores').parentElement.hidden=u.task==='duet';
    for(const el of all('[data-duet]'))el.hidden=u.task!=='duet';
    $('sensorBox').hidden=u.task!=='pulse';
    for(const el of all('[data-relay]'))el.hidden=u.task!=='relay';
    for(const option of all('#placement option:nth-child(n+3)'))option.disabled=u.cores!==4;
    if(u.cores!==4&&$('placement').selectedIndex>1)$('placement').value='auto';
    for(const el of all('[data-motion]'))el.hidden=!motion;
    for(const el of all('[data-accel]'))el.hidden=!accelerated;
    for(const el of all('[data-page],[data-core],[data-task]')){
      const on=el.dataset.page===u.page||+el.dataset.core===u.cores||el.dataset.task===u.task;
      el.classList.toggle('on',on);el.setAttribute('aria-pressed',String(on));
    }
    for(const name of tabNames)$(name).hidden=name!==u.page;
    if(u.page==='bench')comparison.refresh();
    $('chronicle').hidden=!u.data||!['lab','trace'].includes(u.page);
    $('trace').hidden=!u.data||u.page!=='trace';
    $('layers').hidden=true;
    if(u.data){
      if(u.page==='lab')display.refresh();
      if(u.page==='trace'||u.page==='lab')trace.refresh();
    }else display.empty();
    status();
  }
  function status(){
    const a=u.data?.result;
    $('state').dataset.type=running?'running':error?'error':dirty?'changed':!a?'ready':a.failure?'timeout':'done';
    $('state').className=running?'wait':error||a?.failure?'fail':dirty?'wait':'';
    $('run').textContent=running?t('■ 停止','■ Stop'):t('▶ 运行','▶ Run');
    $('run').classList.toggle('stop',running);
    $('run').disabled=exporting;
    const motion=u.task==='motion',isDevice=motion&&$('policy').value!=='cpu';
    for(const el of all('#controls input,#controls select,#cores button,#defaults,[data-task],#compile,#restore')){
      el.disabled=running||exporting;
    }
    $('restore').disabled=running||exporting||extras.includes(codeFile);
    $('resident').disabled=running||!!(isDevice&&$('fault').value);
    $('editor').readOnly=running||extras.includes(codeFile);
    const local=motion&&!!pixels;
    $('controls').classList.toggle('fromFile',local);
    $('count').disabled=local||running||exporting;
    $('clearPixels').hidden=!local;
    $('clearPixels').disabled=$('readPixels').disabled=running||exporting;
    $('savePixels').disabled=!a?.pixels||running||dirty||exporting||!!error;
    $('link').disabled=local||changed()||running||!location.href.startsWith('http');
    $('link').hidden=!location.href.startsWith('http');
    $('binary').disabled=$('export').disabled=$('traceSave').disabled=!a||running||dirty||exporting||!!error;
    if(a?.failure||a?.resident)$('export').disabled=true;
    const blank=t('设置已更改，运行后刷新结果','Settings changed. Run to refresh.');
    const phase=warming?t('正在预装','Preloading'):t('正在仿真','Simulating');
    const msg=running?phase+' · '+(counter?num(counter)+' CLK':t('编译与装载','Compile and load')):error?t('运行失败','Run failed'):
      dirty?blank:!a?t('等待运行','Ready'):a.failure?t('设备超时，结果未发布','Watchdog fired. Result withheld.'):
      (a.verified?t('数值核对通过','Values verified'):t('上下文核对通过','Contexts verified'))+' · '+
      (motion?num(a.usefulMAC)+' MAC · ':'')+num(a.words)+' BFX2 '+t('字','words')+
      (a.resident?t(' · 复用程序与权重',' · resident image'):'')+(a.snapshot?t(' · DMA 快照',' · DMA copy'):'')+
      (u.data?.modified?t(' · 已修改',' · edited'):'')+(a.trace.cut?t(' · 事件截断',' · event log truncated'):'');
    const preview=a&&changed()&&!u.data.modified&&!dirty;
    $('status').textContent=(local?t('本地输入 · ','Local pixels · '):'')+msg+
      (preview?t(' · 示例运行，编辑器仍保留修改',' · example run, edits preserved'):'');
    $('error').hidden=!error||u.page==='bench';
    $('error').textContent=error;
  }
  function go(name){
    const auto=u.page==='bench'&&['lab','trace'].includes(name)&&!u.data&&!running&&!dirty&&!error;
    u.page=name;
    if(auto)run();
    render();
    if(!embed)window.scrollTo({top:0});
  }
  function jump(tick){go('trace');trace.choose(tick)}
  function sendDownload(blob,name){
    const l=document.createElement('a'),url=URL.createObjectURL(blob);
    l.href=url;l.download=name;document.body.appendChild(l);l.click();l.remove();
    setTimeout(()=>URL.revokeObjectURL(url),20000);
  }
  function fail(message){
    running=false;exporting=false;error=message;
    u.data=null;render();
  }
  function received({data}){
    if(data.kind==='result'){
      running=false;u.data=data;dirty=false;
      trace.prepare(initialTick);initialTick=0;display.refresh(true);
      if(u.page==='code'&&leaveEditor)u.page='lab';
      render();
    }else if(data.kind==='progress'){
      counter=data.n;warming=false;status();
    }else if(data.kind==='warming'){warming=true;status()}
    else if(data.kind==='error')fail(data.message);
    else if(data.kind==='export'){
      exporting=false;sendDownload(data.file,'Bitfox8-'+u.task+'-V8.1.'+data.format);status();
    }
  }
  function init(){
    worker=new Worker(url);
    worker.onmessage=received;
    worker.onerror=e=>{worker.terminate();worker=null;fail(e.message)};
    const {files,circuit,model}=assets;
    worker.postMessage({kind:'init',data:{files,circuit,model}});
  }
  function opts(){
    const o={cores:u.cores,port:$('port').value};
    function int(id){
      const el=$(id);
      if(!el.value||!el.validity.valid)throw Error(t('检查数值范围','Check value')+' · '+id+' '+el.min+'..'+el.max);
      return +el.value;
    }
    if(u.task==='motion'){
      const mode=$('policy').value;
      if(pixels)o.pixels=pixels;
      else Object.assign(o,{count:int('count'),scene:$('scene').value,order:$('order').value,
        first:int('first'),seed:int('seed')});
      Object.assign(o,{mode,batch:int('batch'),waves:int('waves'),quantum:2048,
        resident:$('resident').checked,snapshot:mode!=='cpu'&&$('snapshot').checked});
      const f=$('fault').value;
      if(mode!=='cpu'&&f){o[f+'Budget']=1;o.expectFailure=f==='npu'?0x208:0x108}
    }else{
      o.quantum=int(u.task==='duet'?'duetSlice':'slice');
      if(u.task==='duet')Object.assign(o,{placement:$('duetPolicy').value,samples:int('samples')});
      if(u.task==='pulse')o.seed=int('sensorSeed');
      if(u.task==='relay')Object.assign(o,{width:int('width'),rounds:int('rounds'),
        placement:u.cores===4?$('placement').value:'shared',retry:$('recover').checked});
    }
    return o;
  }
  function run(builtin=false,fromEditor=false){
    fileRead++;
    leaveEditor=fromEditor;
    if(exporting)return;
    if(running){
      worker?.terminate();worker=null;running=false;
      fail(t('已停止仿真，可以修改配置后重新运行。','Simulation stopped. You can run again.'));return;
    }
    try{
      const options=opts(),[source,gpu]=files();
      if(!worker)init();
      error='';dirty=false;running=true;warming=false;counter=0;u.data=null;
      if(u.page==='bench')u.page='lab';
      render();
      const selected=builtin?original:sources;
      worker.postMessage({kind:'run',task:u.task,options,source:selected[source],gpu:selected[gpu]});
    }catch(e){fail(e.message)}
  }
  function preset(x,mistake=false){
    if(running||exporting)return;
    u.task='motion';u.page='lab';u.errorClip=mistake;
    sourcesForTask();setForm({policy:x.mode,seed:x.seed,batch:x.batch,waves:x.waves,scene:x.scene});
    run(true);window.scrollTo({top:0});
  }
  function rain(){preset({mode:'stream',scene:'rain'},true)}
  function duetPreset(row){
    if(running||exporting)return;
    setForm({duetPolicy:row.placement,duetSlice:row.quantum,samples:row.samples});
    run(true);window.scrollTo({top:0});
  }
  function retry(){$('fault').value='';run()}
  function change(){
    dirty=true;error='';
    if($('fault').value&&!$('resident').disabled)$('resident').checked=false;
    const a=u.task==='motion'&&$('policy').value!=='cpu';
    for(const el of all('[data-accel]'))el.hidden=!a;
    u.errorClip=false;status();
  }
  function expose(open){
    $('details').hidden=!open;
    $('advanced').setAttribute('aria-expanded',String(open));
  }
  for(const b of all('[data-task]'))b.onclick=()=>{
    if(running||exporting)return;
    u.task=b.dataset.task;u.data=null;u.clip=0;u.errorClip=false;
    if(u.task==='duet')u.cores=4;
    sourcesForTask();run();
  };
  for(const b of all('[data-page]'))b.onclick=()=>go(b.dataset.page);
  for(const b of all('[data-core]'))b.onclick=()=>{
    u.cores=+b.dataset.core;change();render();
  };
  for(const el of all('#controls input:not([type=file]),#controls select'))el.addEventListener('input',change);
  function setPixels(data){
    fileRead++;
    if(data&&!pixels)generatedCount=$('count').value||144;
    if(data||pixels)$('count').value=data?data.length/1024:generatedCount;
    pixels=data;
    $('pixelError').hidden=true;
  }
  on('readPixels','click',()=>$('pixelsFile').click());
  on('clearPixels','click',()=>{setPixels(null);change();render()});
  on('savePixels','click',()=>sendDownload(new Blob([u.data.result.pixels]),'motion4.bin'));
  on('pixelsFile','change',async e=>{
    const file=e.target.files[0],read=++fileRead;
    e.target.value='';
    if(!file||running||exporting)return;
    try{
      if(!file.size||file.size%1024||file.size>144*1024)throw Error();
      const data=new Uint8Array(await file.arrayBuffer());
      if(read!==fileRead||exporting)return;
      if(data.some(x=>x>127))throw Error();
      setPixels(data);u.clip=0;u.errorClip=false;
      run();
    }catch{
      if(read!==fileRead)return;
      $('pixelError').hidden=false;
      $('pixelError').textContent=t('读取失败，输入未变。请检查文件长度和像素值。',
        'File rejected. Check the size and pixel range. The input is unchanged.');
    }
  });
  on('run','click',()=>run(false,u.page==='code'));on('compile','click',()=>run(false,true));
  on('defaults','click',()=>{setForm();change();render()});
  on('advanced','click',()=>expose($('details').hidden));
  on('locale','click',()=>{english=!english;render()});
  on('exit','click',()=>parent.postMessage('close-system','*'));
  window.addEventListener('message',e=>{
    if(embed&&e.source===parent&&e.data==='pause-system'&&running)run();
  });
  on('source','change',e=>sourceFile(e.target.value));
  on('restore','click',()=>{sources[codeFile]=original[codeFile];sourceFile(codeFile);change()});
  on('editor','input',()=>{
    if(!extras.includes(codeFile)){sources[codeFile]=$('editor').value;change();editorNote()}
  });
  for(const [id,format] of [['export','zip'],['binary','bfx2'],['traceSave','json']]){
    on(id,'click',()=>{
      exporting=true;status();
      worker.postMessage({kind:'export',format});
    });
  }
  on('link','click',async()=>{
    const out=new URL(location.href);
    out.search='';out.hash='';
    const q=out.searchParams;
    q.set('task',u.task);q.set('cores',u.cores);q.set('tab',u.page);
    for(const [k,v] of Object.entries(config)){
      const el=$(k),value=el.type==='checkbox'?+el.checked:el.value;
      if(String(value)!==String(typeof v==='boolean'?+v:v))q.set(k,value);
    }
    if(english)q.set('lang','en');
    if(u.page==='trace'&&u.data&&!dirty)q.set('tick',$('at').value);
    if(u.task==='motion'&&$('pick'))q.set('clip',$('pick').value);
    try{
      await navigator.clipboard.writeText(out.href);
      $('link').textContent=t('已复制','Copied');
      setTimeout(()=>$('link').textContent=t('复制链接','Copy link'),1800);
    }catch{window.prompt(t('复制链接','Copy link'),out.href)}
  });
  setForm(Object.fromEntries(query));sourcesForTask();
  expose(['seed','first','waves','batch','fault','snapshot','resident','port','recover'].some(k=>query.has(k)));
  if(u.page!=='bench')run();
  else render();
})();
