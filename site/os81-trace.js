// Cycle-indexed view of public signals. At wide zoom, one display pixel
// may contain many clocks. The cursor always inspects a single edge.
function timelineUI(u){
  const {$,on,t,num,esc,hex,legend}=u;
  const taskColor=['#248b79','#da763c','#788ece','#b39a36'];
  const colors={gpu:'#566cbe',npu:'#e5773b',dma:'#8552a1',kernel:'#8ea0a5',sleep:'#dbe3e1',halt:'#e8eae6'};
  const canvas=$('timeline');
  let lo=1,hi=2,left=68,width=1,at=1,stop=2,events=[],list=[],hits=[],marks=[],picture=null;
  const state=(spans,n)=>{
    let a=0,b=spans.length;
    while(a<b){const m=(a+b)>>1;if(spans[m][1]<=n)a=m+1;else b=m}
    const s=spans[a];return s&&s[0]<=n?s[2]:null;
  };
  const name=k=>typeof k==='number'?t('任务 ','Task ')+k:
    ({kernel:t('内核','Kernel'),sleep:'WFI',halt:t('结束','Halted')})[k]||'—';
  const labels=['H0','H1','H2','H3','GPU','NPU','DMA'];
  function prepare(start){
    const {result:a,pins}=u.data;
    stop=a.clocks.execution-1;
    events=[...a.trace.events,...a.trace.mmio.map(([at,offset,value])=>({at,kind:'mmio',hart:0,offset,value}))]
      .sort((a,b)=>a.at-b.at);
    hits=[];marks=[];
    const type=a.trace.counts.sixMAC?0x30f0:a.trace.counts.tripleMAC?0x3000:0;
    for(let k=1;k<=stop;k++){
      const f=pins.flags[k];
      if((f&0x4000)!==0)marks.push(k);
      if((type&&(f&type)===type&&(f&240))||(!type&&(f>>>30)===3&&((f&15)||a.cores<=2)))hits.push(k);
    }
    if(a.mode==='relay'&&a.peak>=2){
      hits=[];
      const e=a.commands.flatMap(x=>[[x.begin,1],[x.end,-1]]).sort(([a,x],[b,y])=>a-b||x-y);
      let active=0;
      for(const [tick,change] of e){
        active+=change;
        if(change===1&&active===a.peak)hits.push(tick);
      }
    }
    if(!hits.length)hits=events.filter(e=>e.kind==='timer'||e.kind==='device').map(e=>e.at);
    if(!hits.length)hits=events.filter(e=>e.kind==='resume').map(e=>e.at);
    at=hits.length?hits[Math.floor(hits.length*.43)]:Math.ceil(stop/2);
    if(Number.isInteger(start)&&start>=1&&start<=stop)at=start;
    $('zoom').value='0';$('filter').value='all';
    picture=null;
  }
  function refresh(){
    if(!u.data)return;
    const a=u.data.result,c=a.trace.counts,tasks=u.data.task==='tasks';
    $('traceTitle').textContent=t('芯片时间轴','Chip timeline');
    $('together').textContent=c.sixMAC?t('六单元同拍','All six issue')+' × '+num(c.sixMAC):c.tripleMAC?t('三类处理器同拍','Triple issue'):
      c.both||a.peak>=2?t('设备重叠','Find overlap'):t('下一次中断','Next interrupt');
    $('together').hidden=!hits.length;
    $('drill').textContent=u.page==='trace'?t('返回控制台','Console'):t('逐拍查看 ↗','Inspect ↗');
    $('key').innerHTML=legend([
      ...taskColor.slice(0,tasks||a.mode==='relay'?4:2).map((v,i)=>[v,t('任务 ','Task ')+i]),
      [colors.kernel,t('内核','Kernel')],[colors.sleep,t('休眠','Sleep')],
      ...(!tasks?[[colors.gpu,'G7'],[colors.npu,'N75'],[colors.dma,'DMA']]:[]),
      ...(marks.length?[['#e85330',t('进度通知','Notify')]]:[])]);
    $('at').max=$('clock').max=stop;
    $('end').textContent='/ '+num(stop);
    filter();picture=null;choose(at);
  }
  function paint(){
    if(!u.data||!canvas.clientWidth||!['trace','lab'].includes(u.page))return;
    const {trace,cores}=u.data.result,dpr=Math.min(2,devicePixelRatio||1);
    const w=canvas.clientWidth,h=canvas.clientHeight,n=Math.min(+$('zoom').value||stop,stop);
    const first=Math.max(1,Math.min(stop-n+1,at-Math.floor(n/2)));
    const key=[first,n,w,h,dpr].join();
    if(!picture||picture.key!==key){
      lo=first;hi=first+n;
      const tmp=document.createElement('canvas');
      tmp.width=canvas.width=Math.round(w*dpr);tmp.height=canvas.height=Math.round(h*dpr);
      const c=tmp.getContext('2d');
      c.scale(dpr,dpr);
      const tight=w<600,top=34,step=(h-top-4)/7;
      left=tight?43:62;width=w-left-(tight?14:25);
      const x=k=>left+(k-lo)*width/n;
      c.font='11px Consolas, monospace';
      const ticks=Math.max(2,Math.min(10,Math.floor(width/90)));
      for(let i=0;i<=ticks;i++){
        const clock=lo+Math.round((n-1)*i/ticks),px=x(clock);
        c.fillStyle='#5a7074';c.textAlign=i===0?'left':i===ticks?'right':'center';
        c.fillText(num(clock),px,16);
        c.fillStyle='#dfe6e1';c.fillRect(px,23,1,h-25);
      }
      for(let i=0;i<7;i++){
        const y=top+step*i,bar=step-7;
        c.textAlign='left';c.fillStyle=i<4&&i>=cores?'#99a6a5':'#42575b';
        c.font='bold 12px Consolas, monospace';c.fillText(labels[i],6,y+bar*.5+4);
        c.fillStyle='#edf1ee';c.fillRect(left,y,width,bar);
        if(i<4&&i>=cores)continue;
        for(const [a,b,k] of trace.spans[i]){
          if(a>=hi)break;
          if(b<=lo)continue;
          const l=x(Math.max(lo,a)),r=x(Math.min(hi,b));
          c.fillStyle=typeof k==='number'?taskColor[k]:colors[k];
          c.fillRect(l,y,Math.max(.7,r-l),bar);
          if(r-l>62&&typeof k==='number'){
            c.fillStyle='#fff';c.font='11px Consolas, monospace';c.fillText('T'+k,l+7,y+bar*.5+4);
          }
        }
      }
      for(const v of marks)if(v>=lo&&v<hi){
        c.fillStyle='#e85330';c.beginPath();c.moveTo(x(v)-4,22);c.lineTo(x(v)+4,22);c.lineTo(x(v),29);c.fill();
      }
      picture={key,tmp};
    }
    const c=canvas.getContext('2d');
    c.drawImage(picture.tmp,0,0);
    const px=Math.round((left+width*(at-lo+.5)/n)*dpr);
    c.fillStyle='#182e30';c.fillRect(px-dpr,23*dpr,2*dpr,(h-24)*dpr);
    c.fillStyle='#f8ce70';c.fillRect(px-.5*dpr,28*dpr,dpr,(h-29)*dpr);
  }
  function choose(k){
    if(!u.data)return;
    at=Math.max(1,Math.min(Math.floor(Number(k)||1),stop));
    $('at').value=$('clock').value=at;
    paint();
    const {pins,result:a,listing}=u.data,f=pins.flags[at],states=a.trace.spans.map(s=>state(s,at));
    const count=n=>(n&1)+(n>>1&1)+(n>>2&1)+(n>>3&1);
    const active=x=>x?t('运行','busy'):t('空闲','idle');
    const gpu=f&4096?'MAC':f&32768?t('等待写回','read held'):active(f>>30&1);
    const npu=f&8192?'MAC':active(f>>>31);
    const tag=(k,v,on=false)=>`<span class="${on?'engaged':''}">${k} <b>${v}</b></span>`;
    $('cursorStatus').innerHTML=[
      tag('CPU',count(f)+' '+t('条提交','retired')),tag('DOT',count(f>>4),!!(f&240)),
      tag('GPU',gpu,!!(f&4096)),tag('NPU',npu,!!(f&8192)),tag('DMA',active(states[6]),!!states[6]),
      tag('IRQ',count(f>>8),!!(f&3840)),
      ...((f>>16&8191)?[tag(t('可读上界','Read limit'),'0x'+hex((f>>>16&8191)*64,5))]:[]),
      ...(f&16384?[tag('IPI',t('进度通知','notify'),true)]:[]),
      ...(f&0x20000000?[tag('!',t('上游失败','failed'))]:[])
    ].join('');
    if(u.page!=='trace')return;
    let parts='';
    for(let i=0;i<a.cores;i++){
      const code=pins.pc[4*at+i],pc=code&16383,info=listing[pc],valid=(code&16384)&&!(code&32768);
      const status=(f>>(i+8))&1?'IRQ':(f>>(i+4))&1?'DOT':f>>i&1?t('提交','Retire'):
        code&32768?t('已停机','Halted'):t('等待','Wait');
      parts+=`<section><div class="row"><b>H${i}</b><span>${name(states[i])}</span><strong>${status}</strong></div>
       <code>${valid&&info?esc(info[0]):'—'}</code><small>PC 0x${hex(4*pc,4)} · ${valid&&info?esc(info[1])+' L'+info[2]:'—'}</small></section>`;
    }
    $('inspect').innerHTML=`<div class="hd"><h2>${t('指令快照','Instructions')}</h2><span class="chip">CLK ${num(at)}</span></div>
     <div class="insn">${parts}</div><p class="hint">${t('在时钟上升沿前采样。等待中的有效指令可以连续出现，提交位才表示执行完成。','Pre-edge sample. A stalled instruction may repeat until its retire bit is set.')}</p>`;
    renderEvents();
  }
  function filter(){
    const type=$('filter').value;
    list=events.filter(e=>type==='all'||type==='task'&&['resume','park','spawn','exit','yield','sleep','wait','post'].includes(e.kind)||
      type==='irq'&&['device','timer','ipi','irq'].includes(e.kind)||e.kind===type);
  }
  function renderEvents(){
    const names={resume:t('恢复','Resume'),timer:t('定时器','Timer'),device:t('设备中断','Device IRQ'),ipi:t('核间中断','IPI'),
      park:t('空闲等待','Park'),publish:t('进度通知','Progress'),mmio:t('设备写入','MMIO write')};
    const idx=list.findIndex(e=>e.at>=at),center=idx<0?list.length:idx;
    const start=Math.max(0,Math.min(center-6,list.length-48));
    const rows=list.slice(start,start+48).map(e=>{
      const detail=e.kind==='mmio'?'0x'+hex(0x40006000+e.offset)+' ← 0x'+hex(e.value):
        e.kind==='resume'?'SP 0x'+hex(e.sp,4)+' · R1 0x'+hex(e.value):
        e.kind==='publish'?'N75 < 0x'+hex(e.value,5):'PC 0x'+hex(e.pc,4);
      return `<tr class="${e.at===at?'sel':''}"><td><button data-clock="${e.at}">${num(e.at)}</button></td>
        <td>${e.hart>=0?'H'+e.hart:'G7'}</td><td>${e.tid>=0?'T'+e.tid:'—'}</td>
        <td>${names[e.kind]||esc(e.kind)}</td><td><code>${e.kind==='park'?'—':detail}</code></td></tr>`;
    }).join('');
    $('eventRows').innerHTML=`<table><thead><tr><th>CLK</th><th>${t('来源','Source')}</th><th>${t('任务','Task')}</th>
      <th>${t('事件','Event')}</th><th>${t('内容','Details')}</th></tr></thead><tbody>${rows}</tbody></table>
      <small>${list.length?num(start+1)+' – '+num(Math.min(start+48,list.length))+' / '+num(list.length):t('当前筛选没有事件','No matching events')}</small>`;
    $('eventRows').scrollTop=0;
  }
  function point(e){
    if(!u.data)return;
    const frac=(e.clientX-canvas.getBoundingClientRect().left-left)/width;
    choose(Math.min(hi-1,Math.max(lo,lo+Math.floor((hi-lo)*frac))));
  }
  on('timeline','pointerdown',point);
  on('timeline','pointermove',e=>{if(e.buttons===1&&+$('zoom').value===0)point(e)});
  on('zoom','change',()=>choose(at));
  on('clock','input',e=>choose(e.target.value));on('at','change',e=>choose(e.target.value));
  on('next','click',()=>choose(at+1));on('back','click',()=>choose(at-1));
  on('together','click',()=>choose(hits.find(k=>k>at)||hits[0]));
  on('drill','click',()=>u.go(u.page==='trace'?'lab':'trace'));
  on('filter','change',()=>{filter();renderEvents()});
  on('eventRows','click',e=>{const k=e.target.closest('button')?.dataset.clock;if(k)choose(k)});
  new ResizeObserver(()=>paint()).observe(canvas);
  return {prepare,refresh,choose};
}
