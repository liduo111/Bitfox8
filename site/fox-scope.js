// Linked counters, timeline and source hotspots for one complete launch.
const FoxScope=(()=>{
  function el(tag,text,cls){
    const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;
  }
  const fmt=x=>x.toLocaleString('en-US');
  function render(root,data,jump){
    const p=data.profile,a=p.all;
    if(data.host){
      const h=data.host,summary=el('div',null,'fcTotals fcB32');
      summary.id='fcCPU';
      for(const [label,value] of [['B32 · 首次调度',h.launches[0].b32],['B32 · 程序驻留',h.launches[1].b32],
        ['G7 · 每次计算',h.launches[0].gpu],['释放 GPU',h.release]]){
        summary.append(el('span',label),el('b',fmt(value)+' 拍'));
      }
      root.append(summary,el('p','两次调用均已逐字核对。B32 计时含 G7 运行，不含外部主机搬运。可导出 CPU 程序。'));
    }
    if(data.tuning){
      const {metrics,trials}=data.tuning;
      const label=k=>({resident:'驻留',stream:'流式',fused:'融合',tuned:'专用'})[k]||k;
      const details=el('details',null,'fcCandidates');
      details.id='fcCandidates';
      details.append(el('summary','实测 '+trials.length+' 个方案 · 已选 '+label(metrics.algorithm)+' / '+
        metrics.waves+' 组 · 含搬运 '+fmt(metrics.total)+' 拍'));
      const table=el('table'),head=el('tr');
      for(const name of ['策略','组数','核心','含搬运','冷启动'])head.append(el('th',name));
      table.append(head);
      for(const t of [...trials].sort((a,b)=>a.total-b.total||a.cold-b.cold)){
        const row=el('tr');
        if(t.algorithm===metrics.algorithm&&t.waves===metrics.waves)row.className='best';
        for(const v of [label(t.algorithm),t.waves,fmt(t.cycles),fmt(t.total),fmt(t.cold)])row.append(el('td',v));
        table.append(row);
      }
      details.append(table);root.append(details);
    }
    const header=el('div',null,'fcScopeTitle');
    header.append(el('b','执行时间线'),el('span',fmt(a.clocks)+' 拍 · '+p.windows.length+' 个区间'));
    const tracks=[['issued','指令','#62e6c5'],['int8','INT8','#bc9bff'],['floating','浮点','#ffbd7c'],
      ['reads','读取','#68b8ff'],['writes','写入','#f283ab']];
    const visible=tracks.filter(([k])=>a[k]>0);
    const grid=el('div',null,'fcStages');
    const range=el('input');range.type='range';range.min=0;range.max=p.windows.length-1;range.value=0;
    range.id='fcWindow';range.setAttribute('aria-label','选择性能时间窗');
    const canvases=[];
    for(const [key,label,color] of visible){
      const tag=el('span',label);tag.style.color=color;
      const c=el('canvas');c.width=1024;c.height=24;c.setAttribute('aria-label',label+'活跃占比');
      const ctx=c.getContext('2d');
      const out=el('output');
      const select=e=>{
        const r=c.getBoundingClientRect();
        range.value=Math.floor((e.clientX-r.left)/r.width*p.windows.length);draw();
      };
      c.onpointerdown=e=>{c.setPointerCapture(e.pointerId);select(e)};
      c.onpointermove=e=>{if(e.pointerType==='mouse'||c.hasPointerCapture(e.pointerId))select(e)};
      grid.append(tag,c,out);canvases.push({key,ctx,color,out});
    }
    const note=el('output',null,'fcScopeNote');
    note.id='fcScopeNote';
    const slider=el('div',null,'fcStages fcScrub');
    slider.append(el('span','T0'),range,el('span',fmt(p.cycles-1)));
    function draw(){
      const index=+range.value,row=p.windows[index],dx=1024/p.windows.length;
      for(const {key,ctx,color,out} of canvases){
        ctx.fillStyle='#0a1624';ctx.fillRect(0,0,1024,24);
        p.windows.forEach((bin,i)=>{
          const rate=bin[key]/bin.clocks;
          ctx.fillStyle=color;ctx.globalAlpha=.10+.90*Math.sqrt(rate);
          ctx.fillRect(i*dx,0,Math.max(1,dx-1),24);
        });
        ctx.globalAlpha=1;ctx.fillStyle='#fff';ctx.fillRect(Math.floor(index*dx),0,2,24);
        out.textContent=(100*row[key]/row.clocks).toFixed(0)+'%';
      }
      note.textContent='T'+fmt(row.start)+'–'+fmt(row.start+row.clocks-1)+'　发射 '+fmt(row.issued)+
        '　运算与访存重叠 '+fmt(row.overlap)+' 拍　无就绪组 '+fmt(row.sleep)+' 拍';
    }
    range.oninput=draw;
    range.value=Math.floor(p.windows.length/2);
    root.append(header,grid,slider,note);draw();
    const title=el('div',null,'fcScopeTitle');
    const sort=el('select');sort.setAttribute('aria-label','源码热点排序');sort.id='fcOrder';
    for(const [key,text] of [['feeds','运算输入拍'],['blocked','候选等待拍'],['issued','发射次数']]){
      const opt=el('option',text);opt.value=key;sort.append(opt);
    }
    sort.value=a.int8+a.floating?'feeds':'issued';
    title.append(el('b','源码热点'),sort);
    const list=el('div',null,'fcHotspots');list.id='fcHotspots';
    const lines=document.getElementById('fcSource').value.split('\n');
    function rank(){
      list.replaceChildren();
      const field=sort.value;
      const rows=p.hotspots.filter(x=>x[field]).sort((x,y)=>y[field]-x[field]||x.line-y.line);
      if(!rows.length)list.append(el('span','此项没有事件'));
      for(const h of rows.slice(0,5)){
        const btn=el('button');btn.type='button';
        btn.title='跳到第 '+h.line+' 行 · PC '+h.pcs.join(', ');
        btn.append(el('span','L'+h.line),el('code',lines[h.line-1]?.trim()||'—'),el('b',fmt(h[field])));
        btn.style.setProperty('--load',100*h[field]/rows[0][field]+'%');
        btn.onclick=()=>{
          jump(h.line);
          for(const b of list.querySelectorAll('button'))b.setAttribute('aria-pressed',String(btn===b));
        };
        list.append(btn);
      }
    }
    sort.onchange=rank;rank();
    const desc=el('p','运算输入拍按指令发起的实际数据量归属到源码。候选等待拍表示当拍选中了该指令但未发射。各通路可以重叠。');
    const sums=el('div',null,'fcTotals');
    for(const [kind,n] of [['运算与访存重叠',fmt(a.overlap)+' 拍'],['共享内存读写',fmt(16*(a.reads+a.writes))+' B'],
      ['各组发射',p.perWave.slice(0,data.stats.waves||data.k.waves).map(fmt).join(' / ')]])
      sums.append(el('span',kind),el('b',n));
    root.append(title,list,desc,sums);
  }
  return {render};
})();
