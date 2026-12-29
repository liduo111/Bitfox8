// N75 workbench. Playback uses the captured clock index rather than a
// synthetic frame clock. The die drawing is a logical lane map, not a
// physical floorplan. All images, logits and matrix values are readbacks.
const N75Lab=(()=>{
  const el=id=>$('#n75'+id),box=el('Lab'),text=(id,v)=>{el(id).textContent=v};
  // Keep the full experiment available from a downloaded, offline HTML file.
  if(location.hostname!=='liduo111.github.io'){
    el('Batches').href=URL.createObjectURL(new Blob([files['n75-batch.html']],{type:'text/html;charset=utf-8'}));
  }
  const ref=JSON.parse(files['n75.json']),area=JSON.parse(files['n75-area.json']);
  const digits=JSON.parse(files['model.json']),mint='#72f0c3',blue='#90baff',gold='#f9bb73',lilac='#c6a5ff';
  const fmt=n=>n.toLocaleString('en-US'),pct=n=>(100*n).toFixed(1)+'%';
  const names=['fox-parse','b32','b32-host','fox2-check','fox2-regs','fox2-loops','fox2-link','fox2',
    'xmem','fabric-runs','g7','g7-host','g7-runs','fox3-ir','fox3','fox-compute','fp-runs','half',
    'mixed-runs','fox-profile','fox-blas','fox-nn','n75','n75-host','n75-runs','n75-tensors','n75-vision','n75-worker'];
  const sources=Object.fromEntries(Object.entries(files).filter(([k])=>k.startsWith('lib/')||
                        ['panels.fox3','tiles.fox2','batch.fox2'].includes(k)));
  const make=(tag,value='',cls='')=>{const v=document.createElement(tag);v.className=cls;v.textContent=value;return v};
  const append=(parent,...elements)=>{parent.append(...elements);return parent};
  const wire=(key,fn)=>all('[data-'+key+']').forEach(b=>b.onclick=()=>fn(b.dataset[key]));
  const mark=(key,value)=>all('[data-'+key+']').forEach(b=>b.setAttribute('aria-pressed',b.dataset[key]===value));
  const drawCase=()=>name==='draw',isMat=()=>name==='matrix';
  const ink=Uint8Array.from(digits.examples[3]);
  let page='compare',name='2000',metric='cycles',scale='2000',size=16,active,url,job={},live={};
  let run=null,cursor=0,sample=0,errors=[],anim=0,mode='',customData,brush=false,previous;
  let generation=0,complete=false,ms=0;
  const download=(tag,data,ext=tag)=>{
    const a=make('a'),link=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}));
    a.download='Bitfox8-N75-'+tag+'.'+ext;a.href=link;a.click();setTimeout(()=>URL.revokeObjectURL(link),1500);
  };
  function message(s,error=false){
    const id=page==='vision'?'VStatus':page==='custom'?'CustomStatus':page==='io'?'IoStatus':'Status';
    text(id,s);el(id).classList.toggle('nerror',error);
  }
  function pause(){
    if(anim)cancelAnimationFrame(anim);
    anim=0;text('Play','播放');
  }
  function stop(){
    generation++;
    if(active)active.terminate();
    active=null;mode='';
    text('Run','重新运行');
    el('CPU').disabled=!complete||drawCase();
    el('Export').disabled=!complete;
    el('Infer').disabled=el('IoRun').disabled=el('VRun').disabled=false;
  }
  function compare(){
    const b=el('Bars');b.replaceChildren();
    const gains=(v,n)=>v&&n?(v[metric]/n[metric]).toLocaleString('en-US',{maximumFractionDigits:2})+'×':'—';
    text('GPUgain',gains(job.gpu,job.npu));text('CPUgain',gains(job.cpu,job.npu));
    const scaleTo=Math.log10(Math.max(10,...['cpu','gpu','npu'].map(k=>job[k]?.[metric]||0)));
    for(const [k,label,color] of [['cpu','B32',blue],['gpu','G7',lilac],['npu','N75',mint]]){
      const s=job[k],v=s?.[metric],line=make('div','','nbar'),bar=make('i');
      const source=k==='cpu'?'Fox 2':k==='gpu'?'Fox 3 · W'+(s?.waves||'—'):'INT8 · R16';
      const title=append(make('div','','nrow'),make('span',label),make('small',source),make('b',v?fmt(v):'—'));
      title.firstChild.style.color=color;
      bar.style.background=color;bar.style.width=(v?100*Math.log10(v)/scaleTo:0)+'%';
      if(s)line.title='装载 '+fmt(s.boot)+' · 输入 '+fmt(s.input)+' · 执行窗口 '+fmt(s.run)+' · 读回 '+fmt(s.output);
      b.append(append(line,title,append(make('div','','nline'),bar)));
    }
    text('Mode','对数刻度 · 越短越快 · '+({cycles:'启动至完成，含片内访存',total:'含上传、调度、执行和读回',cold:'含程序或描述符装载及全部传输'})[metric]);
    text('Origin',['B32','G7','N75'].map((chip,i)=>{
      const k=['cpu','gpu','npu'][i];
      return chip+' '+(live[k]?'本次实跑':job[k]?'已测记录':'待测');
    }).join('  ·  '));
    text('Warm',job.warm?'复用权重 '+fmt(job.warm.cycles)+' 拍 · 少读 '+fmt((job.npu.reads-job.warm.reads)*16)+' B':'');
  }
  function clearLive(){
    pause();complete=false;run=null;errors=[];sample=0;cursor=0;live={};
    job=drawCase()?{}:{...ref.jobs[name]};
    delete job.stream; // The transfer experiment performs its own independent run.
    for(const id of ['Occ','Rate','Useful','Prediction','Clock','Logit','Cell'])text(id,'—');
    for(const id of ['Truth','Match','State','Event'])text(id,'');
    for(const id of ['Chip','Trace','Image','Classes','Hidden','Heat']){
      const c=el(id);c.getContext('2d').clearRect(0,0,c.width,c.height);
    }
    el('Seek').value=0;el('Marker').style.left='0%';
    text('DieInfo','16 行 × 8 列 · 每单元 8 MAC');
    text('Task',isMat()?'矩阵乘法':drawCase()?'手写数字':'数字识别');
    text('Shape',isMat()?'128 × 128 × 128  /  INT8 → INT32':'64 → 24 → 10  /  INT8 · ReLU');
    text('OutTitle',isMat()?'输出矩阵':'分类结果');
    el('Digits').hidden=isMat();el('Matrix').hidden=!isMat();
    el('Export').querySelector('option[value=hidden]').disabled=isMat();
    el('Drawing').hidden=!drawCase();el('Nav').hidden=drawCase();
    el('Image').style.cursor=drawCase()?'crosshair':'default';
    el('Wrong').hidden=true;
    text('Size',isMat()?'':' / '+fmt(drawCase()?1:+name));el('Idx').value=1;
    el('Idx').max=drawCase()?1:+name||1;
    for(const id of ['Seek','Back','Forward','Play','Prev','Next','Idx','Export','CPU'])el(id).disabled=true;
    compare();
    if(drawCase())paintInk(ink);
  }
  function launch(type='all',custom){
    stop();
    const serial=++generation;
    mode=type;
    if(type==='all')clearLive();
    if(type==='vision')resetVision();
    else if(type==='io'){
      el('IoRun').disabled=true;
      message('正在实跑顺序与流水读回，逐条检查地址…');
    }else if(type==='custom'){
      customData=null;el('Save').disabled=true;el('CustomData').hidden=true;text('Code','');
      message('正在编译并核对两条调度路径…');
    }else{
      text('Run','停止');el('CPU').disabled=true;el('Infer').disabled=true;
      message(type==='cpu'?'正在实跑 B32，可随时停止…':'正在运行 N75 逻辑电路…');
    }
    if(!url)url=URL.createObjectURL(new Blob([names.map(n=>files[n+'.js']).join('\n')],{type:'text/javascript'}));
    const worker=active=new Worker(url);
    const fail=why=>{if(serial!==generation)return;stop();message(why,true)};
    worker.onerror=e=>{e.preventDefault();fail(e.message||'无法启动仿真线程')};
    worker.onmessage=e=>{
      if(serial!==generation)return;
      const v=e.data;
      if(v.error)return fail(v.error);
      if(v.progress)return message('B32 进度 '+Math.min(100,Math.floor(100*v.progress/v.of))+'% · 可随时停止');
      if(v.vision){stop();renderVision(v.vision);return}
      if(v.io){stop();renderIo(v);return}
      if(v.custom){
        stop();customData=v;renderCustom(v);return;
      }
      if(v.first){
        run=v;job.npu=v.npu;live.npu=true;
        text('Occ',pct(v.npu.occupancy));text('Useful',pct(v.npu.useful));text('Rate',v.npu.macPerCycle.toFixed(1));
        const a=v.events;
        for(let t=0;t<v.npu.cycles;t++)if(a[4*t+1]>>>31){cursor=t;break}
        for(const id of ['Seek','Play','Back','Forward','Idx'])el(id).disabled=false;
        el('Seek').max=v.npu.cycles-1;
        if(!drawCase()&&!isMat())for(let i=0;i<v.d.m;i++){
          if(v.raw[12*i+10]!==label(i))errors.push(i);
        }
        if(isMat())heat();else showSample(0);
        timeline();frame(cursor);compare();message('N75 输出已核对 · 正在运行 G7…');
        return;
      }
      for(const k of ['cpu','gpu','warm'])if(v[k]){job[k]=v[k];live[k]=true}
      compare();complete=true;stop();
      const checks=isMat()?'16,384 个结果':fmt(run.d.m*24)+' 个隐藏值、'+fmt(run.d.m*10)+' 个分数和 '+fmt(run.d.m)+' 个类别';
      message('通过核对 · '+checks);
    };
    worker.postMessage({chip:model,sources,model:digits,name:type==='io'?ioName:name,mode:type,custom,
      vision:type==='vision'?visionConfig():null,
      ink:type==='all'&&drawCase()?ink:null,test:(type==='io'?ioName:name)==='2000'?Uint8Array.from(atob(DIGIT_TEST),c=>c.charCodeAt(0)):null});
  }
  function label(i){return name==='2000'?Math.floor(i/200):i}
  function paintInk(values){
    const c=el('Image').getContext('2d');
    c.fillStyle='#0a1419';c.fillRect(0,0,240,240);
    for(let j=0;j<64;j++){
      const a=values[j]/63;
      c.fillStyle='rgb('+(22+100*a)+','+(41+202*a)+','+(47+159*a)+')';
      c.fillRect(j%8*30+1,(j>>3)*30+1,28,28);
    }
  }
  function showSample(i){
    if(!run||isMat())return;
    sample=Math.max(0,Math.min(run.d.m-1,i));el('Idx').value=sample+1;
    el('Prev').disabled=sample===0;el('Next').disabled=sample===run.d.m-1;
    el('Wrong').hidden=!errors.length;text('Wrong','错例 '+errors.length);
    const pixels=new Uint8Array(run.input.buffer,2048+64*sample,64);
    paintInk(pixels);
    const index=sample*12,guess=run.raw[index+10],truth=label(sample);
    const ok=drawCase()||guess===truth;
    text('Prediction',guess===10?'空':guess);
    el('Prediction').style.color=ok?mint:gold;
    text('Truth',drawCase()?'自绘输入':('标签 '+truth+(ok?'  ✓':'  · 错例')));
    text('Match',drawCase()?'自绘 8 × 8':fmt(run.d.m-errors.length)+' / '+fmt(run.d.m)+' 正确');
    const h=el('Hidden').getContext('2d');h.clearRect(0,0,380,64);
    for(let j=0;j<24;j++){
      const v=run.hidden[sample*24+j];
      h.fillStyle='#29404a';h.fillRect(16*j,0,12,64);
      h.fillStyle=mint;h.fillRect(16*j,64-v/127*64,12,v/127*64);
    }
    const c=el('Classes').getContext('2d'),scores=run.raw.subarray(index,index+10);
    const max=Math.max(1,...scores),min=Math.min(0,...scores),y=v=>6+92*(max-v)/(max-min);
    c.clearRect(0,0,680,142);c.fillStyle='#49616a';c.fillRect(0,y(0),680,1.8);
    c.font='bold 25px Consolas,monospace';c.textAlign='center';
    scores.forEach((s,j)=>{
      c.fillStyle=j===guess?mint:s<0?'#b98454':'#64879a';
      c.fillRect(10+j*68,Math.min(y(0),y(s)),48,Math.abs(y(0)-y(s)));
      c.fillStyle=j===guess?mint:'#b8cad3';c.fillText(j,34+j*68,134);
    });
    logit(guess===10?0:guess);
  }
  function logit(j){
    if(run&&!isMat())text('Logit','类别 '+j+'  /  '+fmt(run.raw[12*sample+j]));
  }
  function heat(){
    const c=el('Heat').getContext('2d'),peak=run.raw.reduce((m,n)=>Math.max(m,Math.abs(n)),1);
    run.raw.forEach((n,i)=>{
      const a=Math.sqrt(Math.abs(n)/peak),v=n>0?[249,187,115]:[144,186,255];
      c.fillStyle='rgb('+v.map(x=>Math.floor(15+(x-15)*a)).join(',')+')';c.fillRect(i%128*3,(i>>7)*3,3,3);
    });
    text('Match','16,384 个 INT32');cell(0,0);
  }
  function cell(r,c){text('Cell','C['+r+', '+c+'] = '+fmt(run.raw[128*r+c]))}
  function timeline(){
    const c=el('Trace').getContext('2d'),{events:a,npu:s}=run,W=c.canvas.width;
    c.clearRect(0,0,W,152);
    const step=W/s.cycles;
    for(let i=0;i<4;i++){
      c.fillStyle='#0d1a20';c.fillRect(0,38*i+4,W,30);
    }
    for(let t=0;t<s.cycles;t++){
      const b=a[4*t+2],on=[b>>>30&1,a[4*t+1]>>>31,a[4*t+3]>>>31,b>>>29&1];
      for(let i=0;i<4;i++)if(on[i]){
        c.fillStyle=[blue,mint,gold,lilac][i];
        c.fillRect(t*step,i*38+6,step,26);
      }
    }
    for(let j=1;j<16;j++){c.fillStyle='#06101555';c.fillRect(W*j/16,0,2,152)}
  }
  function die(fire,base,col,k,mid,score,bus,quant){
    const c=el('Chip').getContext('2d'),d=run.d;
    const fill=(x,y,w,h,color)=>{c.fillStyle=color;c.fillRect(x,y,w,h)};
    const letters=(s,x,y,color='#95aeb7',align='left')=>{
      c.fillStyle=color;c.font='bold 19px Consolas,monospace';c.textAlign=align;c.fillText(s,x,y);
    };
    c.clearRect(0,0,800,478);
    const validR=Math.min(16,d.m-base),validC=Math.min(8,(mid?d.h:d.n)-col);
    const activeK=Math.min(8,(score?d.h:d.k)-k),accent=score?gold:mint;
    const read=bus>>>30&1,write=bus>>>29&1;
    const track='#33505a';
    // Traces around the package represent logical buses. Status lights
    // follow accepted bank lines, independent of the current array beat.
    for(let j=0;j<8;j++){
      const y=99+j*36,lit=bus&(1<<(16+(j>>1)));
      for(let z=0;z<3;z++){
        const shade=z===1&&lit?(write?lilac:blue):track;
        fill(12,y+z*6,75,2,shade);fill(713,y+z*6,75,2,shade);
        fill(10,y-2+z*6,7,6,shade);fill(783,y-2+z*6,7,6,shade);
      }
    }
    fill(67,30,666,421,'#314b54');fill(70,33,660,415,'#0a151c');
    for(let j=0;j<32;j++){
      const x=98+j*19.2;fill(x,14,6,16,track);fill(x,451,6,15,track);
    }
    for(const x of [82,718])for(const y of [48,433]){
      c.beginPath();c.arc(x,y,4,0,2*Math.PI);c.fillStyle='#66858c';c.fill();
    }
    for(let j=0;j<8;j++){
      const x=108+j*74;
      fill(x,48,67,28,read?'#305379':'#233845');
      for(let l=0;l<11;l++)fill(x+5+l*5.3,53,2,18,read?blue:'#3f5d72');
    }
    for(let i=0;i<16;i++)for(let j=0;j<8;j++){
      const x=108+i*37,y=91+j*36,enabled=fire&&i<validR&&j<validC;
      const ink=enabled?accent:'#324853';
      fill(x,y,32,30,enabled?(score?'#976733':'#278066'):'#22333d');
      fill(x+2,y+2,28,26,enabled?(score?'#4b3827':'#113c37'):'#14242c');
      for(let z=0;z<8;z++)fill(x+5+6*(z%4),y+7+(z>>2)*9,4,6,z<activeK?ink:'#30454d');
    }
    fill(108,391,290,36,quant?'#68472b':'#2a2c29');
    fill(405,391,290,36,write?'#493d64':'#2b293a');
    letters('REQUANT',252,416,quant?gold:'#a18463','center');
    letters('WRITEBACK',550,416,write?lilac:'#9b90ae','center');
    text('DieInfo',fire?validR+' 行 × '+validC+' 列 × '+activeK+' 项 · '+fmt(validR*validC*activeK)+' 次有效乘加':'本拍无乘加发射 · 16 行 × 8 列');
  }
  function frame(t){
    if(!run)return;
    const {events:a,npu:s}=run;
    cursor=Math.min(s.cycles-1,Math.max(0,t|0));
    const p=4*cursor,v=a[p+1],b=a[p+2],c=a[p+3],base=v&8191,group=v>>>13&15,step=v>>>17&31;
    const fire=v>>>31,mid=v>>>30&1,score=v>>>29&1,pre=v>>>24&1;
    const phase=fire?(mid?'隐藏层':score?'输出层':'矩阵乘加'):v>>>25&1?'排空流水线':pre?'预取参数':v>>>26&1?'等待写回':'等待输入';
    text('State',phase);
    text('Clock','T '+fmt(cursor)+' / '+fmt(s.cycles-1));
    const event=[fire?'行 '+base+' · 列 '+8*group+' · K '+step*8:phase];
    if(b&0x60000000)event.push((b>>>29&1?'写 ':'读 ')+'XMEM + 0x'+((b&4095)*64).toString(16).toUpperCase());
    if(c>>>31)event.push('量化行 '+(c&8191));
    if(c&(1<<27))event.push('完成');
    text('Event',event.join('   /   '));
    el('Seek').value=cursor;el('Marker').style.left=(100*(cursor+.5)/s.cycles)+'%';
    die(fire,base,group*8,step*8,mid,score,b,c>>>31);
  }
  function locate(i){
    if(!run)return;
    pause();showSample(i);
    for(let p=1;p<run.events.length;p+=4){
      const a=run.events[p];
      if(a>>>31&&(a&8191)===Math.floor(sample/16)*16){frame(p>>2);break}
    }
  }
  function play(){
    if(!run)return;
    if(anim){pause();return}
    const n=run.npu.cycles;
    if(cursor>=n-1)cursor=0;
    const start=performance.now(),begin=cursor,duration=Math.max(5200,Math.min(18000,n*4));
    text('Play','暂停');ms=0;
    function loop(t){
      if(t-ms>=32){
        ms=t;frame(begin+Math.floor((t-start)*n/duration));
        if(cursor===n-1){pause();return}
      }
      anim=requestAnimationFrame(loop);
    }
    anim=requestAnimationFrame(loop);
  }
  const columns=['模块','LC 估算','LUT','触发器','DSP48','RAMB36','RAM32M','RAM64M','矩阵 MAC/拍/DSP','识别 MAC/拍/DSP'];
  const units=['B32','G7','N75 · R4','N75 · R8','N75 · R16','N75 · R32','B32 SoC'];
  const parts=Object.values(area).map((u,i)=>{
    const rate=k=>{
      if(i===6)return '—';
      const {macs,cpu,gpu}=ref.jobs[k],clocks=i===0?cpu.cycles:i===1?gpu.cycles:u[k];
      return (macs/clocks/u.dsp).toFixed(3);
    };
    return [units[i],u.lc,u.lut,u.ff,u.dsp,u.bram36,u.ram32,u.ram64,rate('matrix'),rate('2000')];
  });
  function renderArea(){
    const table=el('Table');table.replaceChildren();
    const header=table.createTHead().insertRow();
    for(const col of columns)header.append(make('th',col));
    const body=table.createTBody();
    for(const values of parts){
      const row=body.insertRow();
      if(values[0]==='N75 · R'+size)row.className='nsel';
      for(const v of values)row.insertCell().textContent=fmt(v);
    }
    const macs=ref.jobs[scale].macs,get=r=>area['bf_n75-r'+r],bars=el('Scaling');
    bars.replaceChildren();mark('nscale',scale);
    for(const r of [4,8,16,32]){
      const chip=get(r),cycles=chip[scale],btn=make('button'),line=make('div','','nline'),bar=make('i');
      bar.style.width=pct(get(32)[scale]/cycles);
      if(size!==r)bar.style.background='#5b8998';
      append(btn,make('span','R'+r),append(line,bar),make('small',fmt(chip.dsp)+' DSP'),make('span',fmt(cycles)+' 拍'));
      btn.setAttribute('aria-pressed',size===r);btn.onclick=()=>{size=r;renderArea()};
      bars.append(btn);
    }
    const u=get(size),cycles=u[scale],rate=macs/cycles,floor=u[scale+'-floor'];
    text('Choice','R'+size+' · '+fmt(size*64)+' MAC / 拍峰值');
    el('Detail').replaceChildren();
    for(const [key,value] of [['有效 MAC / 拍',rate.toFixed(1)],['每 DSP 每拍',(rate/u.dsp).toFixed(2)],['有效利用率',pct(rate/(64*size))]])
      el('Detail').append(append(make('div'),make('b',value),make('small',key)));
    const cost=el('Floor');cost.replaceChildren();
    const steps=scale==='matrix'?128/size*256:Math.ceil(2000/size)*30;
    for(const [label,n,color] of [['阵列发射拍数',steps,mint],['四个存储体传输下限',floor,blue]]){
      cost.append(append(make('label'),make('span',label),make('span',fmt(n)+' / '+fmt(cycles))));
      const bar=make('i');bar.style.width=pct(n/cycles);bar.style.background=color;
      cost.append(append(make('div','','nline'),bar));
    }
    text('Reason','计算和传输可以重叠。'+(floor>=steps?
      '此时带宽是主要限制。实测只比当前数据量的理想传输下限多 '+fmt(cycles-floor)+' 拍。':
      '当前配置受乘加吞吐限制。还有 '+fmt(cycles-steps)+' 拍没有发射乘加。')+
      ' 16 行加到 32 行时，DSP 翻倍，当前任务的吞吐提高 '+pct(get(16)[scale]/get(32)[scale]-1)+'。');
  }
  function renderCustom(v){
    const {d,stats:s}=v;
    text('Code',v.host);el('Save').disabled=false;
    message('通过 · 对照 '+fmt(d.m*d.n)+' 个输出及 '+fmt(v.hidden.length)+' 个隐藏值');
    const out=el('CustomData'),head=make('div','','nrow nstats');
    for(const [k,n] of [['N75 核心',fmt(s.cycles)],['B32 调度全程',fmt(v.cpu)],['有效利用率',pct(s.useful)]])
      head.append(append(make('div'),make('b',n),make('small',k)));
    const first=Array.from(v.raw.subarray(0,Math.min(d.n,12))).join('  ');
    out.replaceChildren(head,make('pre','Y[0]   '+first+(d.n>12?'  …':'')));out.hidden=false;
  }
  function runCustom(e){
    if(e)e.preventDefault();
    const form=el('Form');if(!form.reportValidity())return;
    const p=new FormData(form),cfg={bias:p.has('bias'),relu:p.has('relu')};
    for(const key of ['m','k','n','h','shift','seed'])cfg[key]=Number(p.get(key));
    if(cfg.h===0)cfg.shift=0;
    launch('custom',cfg);
  }
  // B8 renders the source. Show only N75 readback words as feature maps.
  // The nine products are a separate per-pixel check, also at the borders.
  const channelNames=['亮度','纵向边缘','横向边缘','轮廓','平滑','锐化','红蓝差','自定义'];
  let vision=null,visionWidth=80,spatial='auto',channel=1,shade='signed',point=[.425,.72],customMask;
  const maskInputs=()=>[...el('VWeights').querySelectorAll('input')];
  const visionConfig=()=>({frame:+el('VFrame').value,width:visionWidth,custom:customMask,
                          tile:spatial==='auto'?'auto':[1,1]});
  function resetVision(){
    vision=null;el('VRun').disabled=el('VSave').disabled=el('VEdit').disabled=true;
    el('VKernel').querySelector('button').hidden=true;
    for(const id of ['VChannels','VWeights','VTerms','VStats'])el(id).replaceChildren();
    for(const id of ['VPixel','VRgb','VRange','VResult','VSum','VExplain'])text(id,'');
    for(const id of ['VImage','VMap']){
      const c=el(id);c.width=visionWidth;c.height=visionWidth*3/4;
      c.parentElement.querySelector('i').hidden=true;
    }
    text('VTitle','卷积输出');text('VSource','B8 + V6');text('VLayout','3 × 3 × RGB　/　INT8');
    message('正在渲染赛道、运行 N75 并逐像素验证…');
  }
  function colour(canvas,index){
    const v=vision,c=canvas.getContext('2d');
    canvas.width=v.width;canvas.height=v.height;
    const data=c.createImageData(v.width,v.height),d=data.data;
    for(let i=0;i<v.width*v.height;i++){
      if(index<0){
        for(let j=0;j<3;j++)d[4*i+j]=v.rgb[3*i+j]*255/127;
      }else{
        const word=v.output[8*i+index],positive=shade==='abs'||word>=0;
        const gain=Math.sqrt(Math.abs(word)/(v.peaks[index]||1));
        d[4*i]=8+(positive?99:241)*gain;
        d[4*i+1]=18+(positive?223:153)*gain;
        d[4*i+2]=25+(positive?180:61)*gain;
      }
      d[4*i+3]=255;
    }
    c.putImageData(data,0,0);
  }
  function pixel(){
    if(!vision)return;
    const {width:w,height:h,rgb,filters,output}=vision;
    const x=Math.floor(point[0]*w),y=Math.floor(point[1]*h),p=y*w+x;
    text('VPixel','X '+x+'  /  Y '+y);text('VRgb','RGB  '+rgb.slice(3*p,3*p+3).join(' · '));
    for(const id of ['VImage','VMap']){
      const marker=el(id).parentElement.querySelector('i');
      marker.hidden=false;
      marker.style.left=(x+.5)*100/w+'%';marker.style.top=(y+.5)*100/h+'%';
    }
    const terms=el('VTerms'),value=output[p*8+channel];
    let sum=0;terms.replaceChildren();
    filters[channel].forEach((weight,i)=>{
      const u=x+i%3-1,v=y+Math.floor(i/3)-1,o=(v*w+u)*3;
      const outside=u<0||u>=w||v<0||v>=h;
      const sample=outside?0:channel===6?rgb[o]-rgb[o+2]:rgb[o]+2*rgb[o+1]+rgb[o+2];
      const product=sample*weight,item=make('span',String(product));
      item.title=(outside?'补零 · ':'')+sample+' × '+weight+' = '+product;
      if(product)item.style.color=product>0?mint:gold;
      terms.append(item);sum+=product;
    });
    text('VResult','INT32   '+fmt(value));
    text('VSum','九项之和 '+fmt(sum)+(sum===value?'  ·  与 N75 一致':'  ·  核对失败'));
  }
  function visionChannel(i){
    if(!vision)return;
    channel=i;mark('nfilter',String(i));
    text('VTitle',channelNames[i]);colour(el('VMap'),i);
    text('VRange',(shade==='abs'?'绝对值':'绿正 · 橙负')+'  /  峰值 '+fmt(vision.peaks[i]));
    const edit=i===7;
    el('VEdit').disabled=i===6;
    el('VEdit').title=i===6?'红蓝差使用独立的颜色权重':'';
    text('VEdit',edit?'恢复默认':'复制并编辑');
    el('VKernel').querySelector('button').hidden=!edit;
    const matrix=el('VWeights');matrix.replaceChildren();
    vision.filters[i].forEach((v,j)=>{
      const e=make('input');e.type='number';e.min=-63;e.max=63;e.value=v;e.required=true;
      e.setAttribute('aria-label','系数 '+(1+Math.floor(j/3))+' 行 '+(1+j%3)+' 列');
      e.readOnly=!edit;if(!edit)e.tabIndex=-1;
      matrix.append(e);
    });
    text('VExplain','每格计算 ('+(i===6?'R − B':'R + 2G + B')+') × 系数，边界补零。'+(edit?'系数范围 −63 到 63。':'悬停查看乘法。'));
    pixel();
    message('通过核对 · '+fmt(vision.output.length)+' 个 INT32 结果');
  }
  function renderVision(v){
    vision=v;el('VSave').disabled=false;
    text('VSource','V6 · '+v.triangles+' 个三角形');
    text('VLayout','3 × 3 × RGB　/　'+v.tile.join('×')+' 窗口　/　GEMM '+v.packedShape.join(' × '));
    colour(el('VImage'),-1);
    for(const [i,label] of channelNames.entries()){
      const b=make('button'),canvas=make('canvas');
      colour(canvas,i);b.dataset.nfilter=String(i);b.onclick=()=>visionChannel(i);
      el('VChannels').append(append(b,canvas,make('span',label)));
    }
    for(const [k,value] of [['有效 MAC',fmt(v.macs)],['含补零的矩阵 MAC',fmt(v.issuedMacs)],['N75 核心周期',fmt(v.core)],['含传输周期',fmt(v.clocks)],
                           ['提交次数',fmt(v.jobs)],['传输字节',fmt(v.bytes)]]){
      el('VStats').append(append(make('div'),make('b',value),make('small',k)));
    }
    visionChannel(channel);
  }
  function rerunVision(){
    if(vision&&channel===7){
      if(!el('VKernel').reportValidity())return false;
      customMask=maskInputs().map(e=>+e.value);
    }
    launch('vision');return true;
  }
  wire('nres',v=>{
    const old=visionWidth;visionWidth=+v;
    if(!rerunVision())visionWidth=old;
    mark('nres',String(visionWidth));
  });
  wire('nspatial',v=>{
    const old=spatial;spatial=v;
    if(!rerunVision())spatial=old;
    mark('nspatial',spatial);
  });
  wire('nshade',v=>{
    shade=v;mark('nshade',v);
    if(!vision)return;
    el('VChannels').querySelectorAll('canvas').forEach((c,i)=>colour(c,i));
    colour(el('VMap'),channel);
    text('VRange',(shade==='abs'?'绝对值':'绿正 · 橙负')+'  /  峰值 '+fmt(vision.peaks[channel]));
  });
  for(const id of ['VImage','VMap']){
    const c=el(id);c.tabIndex=0;
    c.onclick=e=>{point=[ratio(e,'x'),ratio(e,'y')];pixel()};
    c.onkeydown=e=>{
      if(!vision)return;
      const delta={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];
      if(!delta)return;
      e.preventDefault();point=point.map((v,i)=>Math.min(.999999,Math.max(0,v+delta[i]/(i?vision.height:vision.width))));
      pixel();
    };
  }
  el('VFrame').onchange=()=>{if(!rerunVision())el('VFrame').value=vision.frame};
  el('VRun').onclick=rerunVision;
  el('VKernel').onsubmit=e=>{e.preventDefault();rerunVision()};
  el('VKernel').oninput=()=>message('系数已修改，当前显示上次运行的结果');
  el('VEdit').onclick=()=>{
    if(!vision)return;
    if(channel===7)customMask=undefined;
    else customMask=vision.filters[channel].slice();
    channel=7;launch('vision');
  };
  el('VSave').onclick=()=>{
    if(vision)download('vision-'+vision.frame+'-'+vision.width+'x'+vision.height+'x8',vision.output,'i32');
  };
  let ioName='2000',ioData=null;
  function ioClock(v){
    if(!ioData)return;
    const a=ioData.audit,n=a.reads.length,t=Math.min(n-1,Math.max(0,v|0));
    el('IoSeek').value=t;
    el('IoMarker').style.left=(t+.5)*100/n+'%';
    text('IoEvent','T '+fmt(t)+' / '+fmt(n-1)+'  ·  N75 写 '+a.writes[t]*16+' B  ·  AXI4 读 '+a.reads[t]*16+' B');
    el('IoPrev').disabled=t===0;el('IoNext').disabled=t===n-1;
  }
  function paintIo(){
    const a=ioData?.audit,chart=el('IoChart'),c=chart.getContext('2d');
    c.clearRect(0,0,chart.width,chart.height);
    if(!a)return;
    const n=a.reads.length;
    c.fillStyle='#33434d';c.fillRect(0,139,chart.width,2);
    for(let x=0;x<chart.width;x++){
      const begin=Math.floor(x*n/chart.width),end=Math.floor((x+1)*n/chart.width);
      let w=0,r=0;
      for(let i=begin;i<end;i++){w+=a.writes[i];r+=a.reads[i]}
      const width=Math.max(1,end-begin);
      c.fillStyle=mint;c.fillRect(x,134,1,-w*30/width);
      c.fillStyle=blue;c.fillRect(x,146,1,r*120/width);
    }
    el('IoSeek').max=n-1;
    ioClock(a.reads.findIndex((v,i)=>v&&a.writes[i]));
  }
  function renderIo(v){
    ioData=v;
    const {baseline:b,flow:s,audit:a}=v,delta=b.total-s.total;
    const box=el('IoBars');
    function row(name,total,parts){
      const line=make('div','','niobar'),note=[];
      for(const [label,cycles,color] of parts){
        const item=make('span',label);
        item.title=label+' · '+fmt(cycles)+' 拍';
        item.style.width=100*cycles/b.total+'%';item.style.background=color;
        note.push(label+' '+fmt(cycles));line.append(item);
      }
      box.append(append(make('div'),
        append(make('div','','nrow niolabel'),make('strong',name),make('b',fmt(total)+' 拍')),
        line,make('div',note.join('  ·  '),'niodesc')));
    }
    row('顺序读回',b.total,[['输入',b.input,lilac],['执行',b.run,mint],['读回',b.output,blue]]);
    row('流水读回',s.total,[['输入',s.input,lilac],['执行与读回',s.combined,mint]]);
    text('IoSaved','节省 '+fmt(delta)+' 拍 · '+pct(delta/b.total));
    text('IoCount',fmt(a.count)+' 段全部核对');
    text('IoWhy','主机与 N75 争用存储体，核心从 '+fmt(b.cycles)+' 拍延长至 '+fmt(s.cycles)+
       ' 拍。不过，主机在确认任务完成前已读回 '+fmt(s.earlyBytes)+' 字节，总耗时反而缩短了。');
    for(const [k,value] of [['首次读回','T '+fmt(a.first)],['同拍读写',fmt(a.simultaneous)+' 拍'],['读回总量',fmt(a.count*16)+' B']]){
      el('IoDetails').append(append(make('div'),make('b',value),make('small',k)));
    }
    el('IoCSV').disabled=el('IoSeek').disabled=false;
    paintIo();
    message('通过核对 · 两次实跑，所有读取均晚于对应写入');
  }
  function replayIo(){
    ioData=null;mark('nio',ioName);paintIo();
    el('IoBars').replaceChildren();el('IoDetails').replaceChildren();
    for(const id of ['IoEvent','IoWhy','IoCount','IoSaved'])text(id,'');
    for(const id of ['IoCSV','IoPrev','IoNext','IoSeek'])el(id).disabled=true;
    el('IoMarker').style.left='0%';
    launch('io');
  }
  wire('nio',v=>{ioName=v;replayIo()});
  el('IoRun').onclick=replayIo;
  el('IoSeek').oninput=()=>ioClock(+el('IoSeek').value);
  el('IoPrev').onclick=()=>ioClock(+el('IoSeek').value-1);
  el('IoNext').onclick=()=>ioClock(+el('IoSeek').value+1);
  el('IoChart').onclick=e=>{if(ioData)ioClock(ratio(e,'x')*ioData.audit.reads.length)};
  el('IoCSV').onclick=()=>{
    if(!ioData)return;
    const rows=['clock,npu_write_bytes,axi_read_bytes'],a=ioData.audit;
    for(let i=0;i<a.reads.length;i++)rows.push([i,16*a.writes[i],16*a.reads[i]].join(','));
    download('io-'+ioName,rows.join('\n')+'\n','csv');
  };
  // Four independent Icarus elaborations. Each byte is the eight original
  // digital samples for ONE live clock, extracted from the VCD. Never stretch
  // the shorter captures to the longest one when placing the cursor.
  let waveTask='2000',waveReuse='0',waveZoom=0,waveT=0,waveLeft=0,waveLength=0;
  let waveData=null,waveRows=[];
  function wavePoint(t){
    const limit=waveRows[0].events.length;
    waveT=Math.max(0,Math.min(limit-1,Math.trunc(t)));
    el('WaveSeek').value=waveT;el('WavePrev').disabled=!waveT;el('WaveNext').disabled=waveT===limit-1;
    text('WaveTime','T '+fmt(waveT));
    if(waveT<waveLeft||waveT>=waveLeft+waveLength)waveDraw();
    for(const r of waveRows){
      const v=r.events[waveT],b=r.labels;
      r.marker.style.left=(waveT-waveLeft+.5)*100/waveLength+'%';
      b.replaceChildren();
      if(v===undefined){b.append(make('small','已完成'));continue}
      const issue=v&1?(waveTask==='matrix'?'矩阵乘加':v&16?'输出层':'隐藏层'):
                  v&32?'写回背压':v&64?'等待操作数':'未发射';
      const lane=make('span',issue);lane.style.color=(v&1)?mint:'#b1c2ce';
      const bus=make('span',v&2?'读 64 B':v&4?'写 64 B':'总线空闲');
      bus.style.color=v&2?blue:v&4?gold:'#90a7b4';
      b.append(lane,bus);
      if(v&8)b.append(make('span','量化','nwquant'));
    }
  }
  function waveDraw(center=waveT){
    const full=waveRows[0].events.length;
    waveLength=waveZoom?Math.min(waveZoom,full):full;
    waveLeft=Math.max(0,Math.min(full-waveLength,center-Math.floor(waveLength/2)));
    const axis=el('WaveAxis');axis.replaceChildren();
    for(let i=0;i<=4;i++)axis.append(make('span',fmt(waveLeft+Math.round((waveLength-1)*i/4))));
    for(const {canvas,events:a} of waveRows){
      const w=canvas.width,c=canvas.getContext('2d'),cols=Math.min(w,waveLength);
      c.fillStyle='#0b141a';c.fillRect(0,0,w,canvas.height);
      const span=Math.min(waveLength,Math.max(0,a.length-waveLeft));
      const end=w*span/waveLength;
      c.fillStyle='#24323b';c.fillRect(0,0,end,canvas.height);
      for(let j=0;j<4;j++){
        const y=33*j;
        c.fillStyle='#12222c';c.fillRect(0,y,end,30);
        c.fillStyle=[mint,blue,gold,lilac][j];
        for(let i=0;i<cols;i++){
          const start=waveLeft+Math.floor(waveLength*i/cols);
          if(start>=a.length)break;
          const stop=Math.min(a.length,waveLeft+Math.floor(waveLength*(i+1)/cols));
          let on=0;
          for(let t=start;t<stop;t++)on+=(a[t]>>j)&1;
          if(!on)continue;
          c.globalAlpha=on/(stop-start);
          const x=Math.floor(i*w/cols);
          c.fillRect(x,y,Math.min(end-x,Math.floor((i+1)*w/cols)-x),30);
        }
        c.globalAlpha=1;
      }
      c.fillStyle='#08131a55';
      const grids=waveLength<=128?waveLength:16;
      for(let i=1;i<grids;i++)c.fillRect(Math.round(w*i/grids),0,1.5,canvas.height);
      if(end>0&&end<w){c.fillStyle='#84969d';c.fillRect(end-1,0,2,canvas.height)}
    }
  }
  function waveGap(after){
    // A live R32 clock without an issue, but with a real memory transfer.
    // Filter out startup by requiring a preceding issue in both variants.
    const q=waveRows[3],p=waveRows[2],n=q.events.length;
    const start=Math.max(p.events.findIndex(e=>e&1),q.events.findIndex(e=>e&1))+1;
    for(let i=0;i<n;i++){
      const t=(i+after)%n,v=q.events[t];
      if(t>=start&&!(v&1)&&(v&6)&&(p.events[t]&1))return t;
    }
    return 0;
  }
  function openWaves(){
    if(!waveData)waveData=JSON.parse(files['n75-waves.json']);
    mark('nwave',waveTask);mark('nreuse',waveReuse);mark('nzoom',String(waveZoom));
    const root=el('WaveBands'),stats=el('WaveStats');
    root.replaceChildren();stats.replaceChildren();
    const macs=ref.jobs[waveTask].macs;
    waveRows=[4,8,16,32].map(rows=>{
      const key=[waveTask,waveReuse,rows].join('-');
      const events=Uint8Array.from(atob(waveData[key]),s=>s.charCodeAt(0));
      let fired=0,traffic=0;
      for(const v of events){fired+=v&1;traffic+=!!(v&6)}
      const data=area['bf_n75-r'+rows],rate=macs/events.length;
      const title=append(make('div','','nwtitle'),make('b','R'+rows),make('strong',fmt(events.length)+' 拍'),
                         make('small',fmt(data.dsp)+' DSP · '+rate.toFixed(1)+' MAC/拍'));
      const canvas=make('canvas'),marker=make('i');
      canvas.width=2048;canvas.height=129;
      canvas.setAttribute('aria-label','R'+rows+' 乘加发射、读取、写出和量化记录');
      canvas.onclick=e=>wavePoint(waveLeft+ratio(e,'x')*waveLength);
      const plot=append(make('div','','nwplot'),canvas,marker),labels=make('div','','nwlabels');
      root.append(append(make('div','','nwband'),title,plot,labels));
      return {canvas,marker,labels,events,rows,traffic,fired};
    });
    const p=waveRows[2],q=waveRows[3],base=p.events.length,end=q.events.length;
    const total=waveRows.reduce((n,q)=>n+q.events.length,0);
    text('WaveMeta','本组 '+fmt(total)+' 拍 · 4 路独立记录');
    for(const [k,v] of [['R16 发射占比',pct(p.fired/base)],['R32 发射占比',pct(q.fired/end)],
                       ['R16 总线占用',pct(p.traffic/base)],['R32 总线占用',pct(q.traffic/end)],
                       ['R32 吞吐提升','+'+pct(base/end-1)]])
      stats.append(append(make('div'),make('b',v),make('small',k)));
    text('WaveNote','从 16 行加到 32 行，DSP 翻倍，节省 '+fmt(base-end)+' 拍。R32 在 '+fmt(end)+
         ' 拍中有 '+fmt(q.traffic)+' 拍正在访问共享内存，'+(end===q.traffic?'已达到这份数据的传输下限。':
         '距离这份数据的传输下限只差 '+fmt(end-q.traffic)+' 拍。')+'发射占比包含未填满的乘加单元。');
    el('WaveSeek').max=waveRows[0].events.length-1;
    waveT=waveGap(0);waveDraw();wavePoint(waveT);
  }
  wire('nwave',v=>{waveTask=v;openWaves()});
  wire('nreuse',v=>{waveReuse=v;openWaves()});
  wire('nzoom',v=>{waveZoom=+v;mark('nzoom',v);waveDraw();wavePoint(waveT)});
  el('WaveSeek').oninput=e=>wavePoint(+e.target.value);
  el('WaveNext').onclick=()=>wavePoint(waveT+1);
  el('WavePrev').onclick=()=>wavePoint(waveT-1);
  el('WaveJump').onclick=()=>{
    waveZoom=128;mark('nzoom','128');waveT=waveGap(waveT+1);
    waveDraw();wavePoint(waveT);
  };
  el('ToWaves').onclick=()=>{waveTask=scale;switchPage('waves')};
  el('WaveArea').onclick=()=>{scale=waveTask;switchPage('area')};
  el('WaveCSV').onclick=()=>{
    const lines=['rows,task,reuse,clock,issue,read,write,quant,second,blocked,starved,tile'];
    for(const r of waveRows)r.events.forEach((v,t)=>{
      const values=[r.rows,waveTask,waveReuse,t];
      for(let i=0;i<8;i++)values.push(v>>i&1);
      lines.push(values.join(','));
    });
    download('waves-'+waveTask+'-'+waveReuse,lines.join('\n')+'\n','csv');
  };
  function switchPage(value){
    if(page!==value){stop();pause()}
    page=value;box.scrollTop=0;mark('npage',page);
    for(const id of ['Compare','Vision','Io','Waves','Area','Custom'])el(id).hidden=page!==id.toLowerCase();
    if(page==='area')renderArea();
    else if(page==='waves')openWaves();
    else if(page==='vision'){if(!vision)launch('vision')}
    else if(page==='io'){ioName=isMat()?'matrix':'2000';replayIo()}
    else if(page==='custom'){if(!customData)runCustom()}
    else if(!complete)launch();
    else message('上次运行结果已核对');
  }
  function open(){
    if(!box.open){clearKeys();box.showModal();box.focus({preventScroll:true})}
    mark('ncase',name);mark('ntime',metric);switchPage(page);
  }
  function exportData(){
    const ext=this.value;this.value='';
    if(!ext||!complete)return;
    const file='run-'+name;
    if(ext==='json'){
      download(file,JSON.stringify({version:ref.version,task:name,live,descriptor:run.d,job},null,2),'json');
    }else if(ext==='csv'){
      const fields=['boot','input','cycles','run','output','total','cold','reads','writes'];
      const result=['device,source,'+fields.join(',')];
      for(const k of ['cpu','gpu','npu','warm']){
        result.push([k,live[k]?'live':'reference',...fields.map(n=>job[k][n]??'')].join(','));
      }
      download(file,result.join('\n')+'\n','csv');
    }else if(ext==='trace'){
      const list=['clock,issue,hidden,second,k_group,column_group,first_row,read,write,bank_request,bank_grant,xmem_offset,quant,quant_row,quant_group,done'];
      for(let j=0;j<run.events.length;j+=4){
        const [t,a,b,c]=run.events.subarray(j,j+4);
        list.push([t,a>>>31,a>>>30&1,a>>>29&1,a>>>17&31,a>>>13&15,a&8191,b>>>30&1,b>>>29&1,
                   b>>>12&15,b>>>16&15,b&61440?(b&4095)*64:'',c>>>31,c>>>31?c&8191:'',c>>>31?c>>>13&7:'',c>>>27&1].join(','));
      }
      download(file+'-trace',list.join('\n')+'\n','csv');
    }else download(file+'-'+ext,ext==='output'?run.raw:run[ext],'bin');
  }
  const ratio=(e,axis)=>{
    const b=e.currentTarget.getBoundingClientRect();
    const n=axis==='x'?(e.clientX-b.left)/b.width:(e.clientY-b.top)/b.height;
    return Math.max(0,Math.min(.999999,n));
  };
  function stroke(e){
    if(!drawCase()||!brush)return;
    const x=ratio(e,'x')*8|0,y=ratio(e,'y')*8|0,pos=8*y+x;
    if(previous===pos)return;
    if(active||run||complete){stop();clearLive()}
    previous=pos;ink[pos]=63;
    for(const i of [x>0?pos-1:-1,x<7?pos+1:-1,pos-8,pos+8])
      if(i>=0&&i<64)ink[i]=Math.max(15,ink[i]);
    paintInk(ink);message('输入已修改 · 点击识别');
  }
  wire('npage',switchPage);wire('nscale',v=>{scale=v;renderArea()});
  wire('ncase',v=>{name=v;mark('ncase',v);launch()});
  wire('ntime',v=>{metric=v;mark('ntime',metric);compare()});
  el('CPU').onclick=()=>launch('cpu');
  el('Run').onclick=()=>{
    if(active){stop();pause();message('已停止本次执行');return}
    launch();
  };
  el('Explain').onclick=()=>{scale=isMat()?'matrix':'2000';switchPage('area')};
  el('Export').onchange=exportData;
  el('AreaCSV').onclick=()=>download('xc7',[columns,...parts].map(row=>row.join(',')).join('\n')+'\n','csv');
  el('Image').onpointerdown=e=>{
    if(!drawCase())return;
    brush=true;previous=-1;e.currentTarget.setPointerCapture(e.pointerId);stroke(e);
  };
  el('Image').onpointermove=stroke;
  el('Image').onpointerup=el('Image').onpointercancel=()=>{brush=false};
  el('Clear').onclick=()=>{ink.fill(0);stop();clearLive();message('请在网格中画一个数字')};
  el('Infer').onclick=()=>launch();
  el('Prev').onclick=()=>locate(sample-1);el('Next').onclick=()=>locate(sample+1);
  el('Idx').onchange=()=>locate(Math.floor(+el('Idx').value||1)-1);
  el('Wrong').onclick=()=>locate(errors.find(i=>i>sample)??errors[0]);
  el('Classes').onpointermove=e=>logit(Math.floor(10*ratio(e,'x')));
  el('Classes').onpointerleave=()=>{if(run)logit(Math.min(9,run.raw[12*sample+10]))};
  el('Heat').onpointermove=el('Heat').onclick=e=>{
    if(run&&isMat())cell(Math.floor(128*ratio(e,'y')),Math.floor(128*ratio(e,'x')));
  };
  el('Seek').oninput=()=>{pause();frame(+el('Seek').value)};
  el('Back').onclick=()=>{pause();frame(cursor-1)};
  el('Forward').onclick=()=>{pause();frame(cursor+1)};
  el('Play').onclick=play;
  const form=el('Form');
  form.onsubmit=runCustom;
  form.oninput=()=>{
    if(active)stop();
    form.elements.shift.disabled=+form.elements.h.value===0;
    if(form.elements.shift.disabled)form.elements.shift.value=0;
    customData=null;el('Save').disabled=true;el('CustomData').hidden=true;
    text('Code','');message('参数已修改，请运行并核对');
  };
  el('Random').onclick=()=>{
    form.elements.seed.value=(Math.imul(+form.elements.seed.value,1664525)+1013904223)>>>0;runCustom();
  };
  el('Save').onchange=function(){
    const k=this.value;this.value='';if(!k||!customData)return;
    if(k==='fox2')download('host',customData.host,k);
    else if(k==='bfx2')download('host',customData.program,k);
    else download(k,k==='input'?customData.input:customData.raw,'bin');
  };
  el('Close').onclick=()=>box.close();
  box.addEventListener('close',()=>{
    pause();stop();complete=false;customData=null;vision=null;
    if(url)URL.revokeObjectURL(url);url=null;
  });
  $('#openN75').onclick=open;
  if(query.get('lab')==='npu'&&!$('dialog[open]')){
    const k=query.get('task'),tab=query.get('tab');
    if(['matrix','1','10','2000','draw'].includes(k))name=k;
    if(['custom','area','io','vision','waves'].includes(tab))page=tab;
    if(['total','cold'].includes(query.get('time')))metric=query.get('time');
    if(page==='waves'){waveTask=isMat()?'matrix':'2000';waveReuse=query.get('reuse')==='1'?'1':'0'}
    open();
  }
  return {open};
})();
