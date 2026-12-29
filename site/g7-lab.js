// G7 lab. Execution is isolated in a Worker. Graphics below decode
// bus results and passive probes after the model stops.
const G7Lab=(()=>{
  const box=$('#g7Lab'),el=id=>$('#g7'+id),set=(id,t)=>{el(id).textContent=t};
  const nav=all('[data-g7]'),timers=all('[data-gtime]'),groupBtns=all('#g7Groups button');
  const show=(id,on)=>{el(id).hidden=!on};
  const btn=(b,yes)=>b.setAttribute('aria-pressed',String(yes));
  const fmt=v=>v.toLocaleString('en-US'),pct=(a,b)=>(100*a/Math.max(b,1)).toFixed(1)+'%';
  const hex=G7.hex,clamp=(n,max)=>Math.max(0,Math.min(max,n));
  const ref=JSON.parse(files['g7.json']),digits=JSON.parse(files['model.json']);
  const sea='#61e4c4',purple='#b0a2ff',blue='#74bdfa',gold='#f9b675',soft='#9bafc2';
  const ink='#edf5fc',grid='#28384b';
  const waveColors=[sea,purple,blue,gold];
  const modes={
    matrix:['矩阵乘法　128 × 128','A × B　·　INT8 输入，INT32 累加　·　2,097,152 次乘加'],
    digits:['数字识别　64 → 24 → 10','8 × 8 合成图像　·　INT8 权重与激活　·　INT32 分类分数'],
    fractal:['定点分形渲染','Q12 复数迭代　·　原子取号　·　G7 计算每个像素的 RGB'],
    code:['编写自己的内核','选择输入布局后编辑汇编　·　Ctrl + Enter 运行　·　最多 256 条指令']
  };
  const extras=['fox-parse','b32','b32-host','fox2-check','fox2-regs','fox2-loops','fox2-link','fox2',
                'xmem','fabric-runs','g7','g7-host','g7-runs','g7-worker'];
  const libs=Object.fromEntries(Object.entries(files).filter(([k])=>k.startsWith('lib/')));
  const drafts=new Map(),cpuRuns=new Map();
  let mode='matrix',kernel='panels',workersURL='',waves=4,scope='total',worker;
  let images=[],result,recipe,binary,baseline,refSeries,rawCanvas,exportRows,testSet;
  let position=0,play=0,zoom=false,lane=0,writes=[],matrixTiles,selectTile;
  let page=0,traceRange,peak=1;
  const fresh=name=>files[name+'.g7'];
  const mk=(tag,t='',className='')=>{
    const e=document.createElement(tag);e.textContent=t;e.className=className;return e;
  };
  function checked(cond,why){if(!cond)throw Error(why)}
  function equal(a,b){
    checked(a.length===b.length,'长度不一致');
    for(let i=0;i<a.length;i++)checked(a[i]===b[i],'输出不一致 · '+i);
  }
  function picture(canvas,width,height,rgba){
    canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d'),im=ctx.createImageData(width,height);
    const p=new Uint32Array(im.data.buffer);for(let i=0;i<p.length;i++)p[i]=rgba(i)|0xff000000;
    ctx.putImageData(im,0,0);return canvas;
  }
  const mix=(a,b,t)=>Math.round(a+(b-a)*t);
  function heat(v,scale){
    const t=Math.sqrt(Math.min(1,Math.abs(v)/scale)),c=v<0?[160,130,248]:[78,244,192];
    return mix(13,c[0],t)|(mix(24,c[1],t)<<8)|(mix(39,c[2],t)<<16);
  }
  function canvasSize(node,h){
    const d=Math.min(devicePixelRatio||1,2),w=node.clientWidth;
    node.width=Math.round(w*d);node.height=Math.round(h*d);
    const c=node.getContext('2d');c.scale(d,d);
    return [c,w];
  }
  function point(e,node,n,m){
    const r=node.getBoundingClientRect();
    return [clamp(Math.floor(n*(e.clientX-r.left)/r.width),n-1),
            clamp(Math.floor(m*(e.clientY-r.top)/r.height),m-1)];
  }
  const chip=(label,v)=>'<div><span>'+label+'</span><b>'+v+'</b></div>';
  function cpuKey(){return mode==='matrix'?'tiles':'batch-'+images.length}
  function compare(){
    const s=result.stats,c=cpuRuns.get(cpuKey())||baseline,which=scope;
    timers.forEach(b=>btn(b,b.dataset.gtime===scope));
    set('Speed',(c[which]/s[which]).toFixed(2)+'×');
    set('Scope',({cycles:'处理器执行周期',total:'输入 + 启动至完成 + 读回',cold:'程序装载 + 整次任务'})[which]);
    const bar=(name,v,color)=>'<div><b>'+name+'</b><div><i style="background:'+color+';width:'+
      (100*v/Math.max(c[which],s[which]))+'%"></i></div><strong>'+fmt(v)+'</strong></div>';
    el('Bars').innerHTML=bar('B32',c[which],purple)+bar('G7',s[which],sea);
    const row=(title,k)=>'<span>'+title+'</span><b>'+fmt(c[k])+'</b><b>'+fmt(s[k])+'</b>';
    el('Table').innerHTML='<span>分项 · 周期</span><span>B32 CPU</span><span>G7 GPU</span>'+
        row('装载程序','boot')+row('上传输入','input')+row('启动至完成','run')+row('读回结果','output');
    const live=cpuRuns.has(cpuKey());
    set('Base',live?'✓ 已现场核对 B32 与 G7':'B32 取自复测记录 · G7 现场运行');
    el('Base').classList.toggle('g7Verified',live);
    set('Cpu',live?'↻ 再跑 B32':'↻ 重跑 B32');
  }
  function matrix(){
    const data=result.raw,source=new Int8Array(result.input.buffer);
    const {stats:s,record:r}=result;
    set('ResultTitle','结果矩阵 C');set('Check','✓ 全部 16,384 个值正确');
    el('Picture').innerHTML='<div class="g7Matrix"><div><div id="g7MapWrap"><canvas id="g7Map" aria-label="点击结果矩阵查看对应的 8 × 8 分块"></canvas><i id="g7Rect"></i></div>'+
      '<div class="g7Scale">负<i></i>正</div></div><div class="g7Spot"><div class="g7Between"><span id="g7Cell"></span><span>INT32</span></div>'+
      '<b id="g7CellValue"></b><div id="g7Formula"></div><div class="g7Util"><div class="g7Between">乘加管线占用<b>'+pct(s.beats,s.cycles)+
      '</b></div><i style="width:'+pct(s.beats,s.cycles)+'"></i></div><div id="g7Overlap"></div></div></div>';
    let scale=1;
    for(const v of data)scale=Math.max(scale,Math.abs(v));
    const canvas=rawCanvas=picture(el('Map'),128,128,i=>heat(data[i],scale));
    peak=scale;
    // Each measured register write must match its final 8x8 block.
    const tiles=matrixTiles=new Map(),next=[0,0,0,0],byId=[];
    for(const clock of writes){
      const item=r.at(clock),u=item.writeWave,z=next[u]++;
      const tile=kernel==='matmul'?u+z*waves:16*(u+(z>>4)*waves)+(z&15);
      const y=8*(tile>>4),x=8*(tile&15);
      checked(!byId[tile]&&tile<256,'结果分块重复');
      for(let j=0;j<64;j++)checked(data[(y+(j>>3))*128+x+(j&7)]===item.lanes[j],'分块写回与读回不符');
      const block={x,y,clock};tiles.set(clock,block);byId[tile]=block;
    }
    checked(tiles.size===256,'结果分块不完整');
    position=byId[0].clock;
    selectTile=(clock,index)=>{
      const b=tiles.get(clock);
      el('Rect').hidden=!b;
      if(!b)return;
      const x=b.x+(index&7),y=b.y+(index>>3);
      el('Rect').style.left=b.x/1.28+'%';el('Rect').style.top=b.y/1.28+'%';
      set('Cell','C['+y+', '+x+']');set('CellValue',fmt(data[y*128+x]));
      const u=y*128,v=16384+x*128;
      set('Formula',source[u]+' × '+source[v]+' + … + '+source[u+127]+' × '+source[v+127]+'　共 128 项');
    };
    canvas.onclick=e=>{
      const [x,y]=point(e,canvas,128,128);
      lane=8*(y&7)+(x&7);seek(byId[(y>>3)*16+(x>>3)].clock);
    };
    set('Overlap',fmt(s.prefetch)+' 拍边算边读，'+fmt(s.overlap)+' 拍边算边写。点击左侧分块可定位写回。');
    exportRows=()=>[['row',...Array.from({length:128},(_,i)=>'c'+i)],...Array.from({length:128},(_,i)=>[i,...data.slice(i*128,i*128+128)])];
  }
  function inference(){
    const {list,record:r}=result;
    const n=list.length;
    const actual=i=>n===2000?Math.floor(i/200):i;
    const misses=list.map((v,i)=>v.prediction===actual(i)?-1:i).filter(i=>i!==-1);
    set('ResultTitle','数字分类');set('Check','✓ 分数全匹配 · 识别正确 '+fmt(n-misses.length)+' / '+fmt(n));
    el('Picture').innerHTML='<div class="g7Inference"><div><canvas id="g7Digit" aria-label="8 × 8 合成数字"></canvas><div id="g7Guess"></div>'+
      '<canvas id="g7Hidden" aria-label="24 个隐藏层激活，越亮表示越大，点击查看数值"></canvas><small id="g7HiddenValue"></small></div>'+
      '<div id="g7Scores"></div></div><div class="g7Samples"><button id="g7Earlier" aria-label="上一张">‹</button>'+
      '<input type="range" min="0" max="'+(n-1)+'" id="g7Sample" aria-label="输入图片"><button id="g7Later" aria-label="下一张">›</button>'+
      '<output id="g7Index" for="g7Sample"></output><button id="g7Miss">看错例</button></div>';
    show('Miss',misses.length>0);
    let idx=0;
    function choose(i){
      idx=clamp(i,n-1);const t=list[idx];
      el('Earlier').disabled=idx===0;el('Later').disabled=idx===n-1;
      el('Sample').disabled=n<2;el('Sample').value=idx;
      set('Index',fmt(idx+1)+' / '+fmt(n));
      rawCanvas=picture(el('Digit'),8,8,j=>heat(images[idx][j],63));
      picture(el('Hidden'),12,2,j=>heat(t.hidden[j],127));
      set('HiddenValue','24 个激活值 · 点击查看');
      el('Hidden').onpointermove=el('Hidden').onclick=e=>{
        const [col,row]=point(e,el('Hidden'),12,2),i=row*12+col;
        set('HiddenValue','H['+i+'] = '+t.hidden[i]);
      };
      const hit=t.prediction===actual(idx);
      set('Guess','真值 '+actual(idx)+'　预测 '+t.prediction);
      el('Guess').style.color=hit?sea:gold;
      const scale=Math.max(1,...Array.from(t.scores,Math.abs));
      el('Scores').innerHTML=Array.from(t.scores,(v,j)=>{
        const w=50*Math.abs(v)/scale;
        return '<span>'+j+'</span><div><i style="width:'+w+'%;left:'+(v<0?50-w:50)+'%;background:'+
          (t.prediction===j?sea:v<0?purple:blue)+'"></i></div><b style="color:'+(t.prediction===j?sea:ink)+'">'+fmt(v)+'</b>';
      }).join('');
      if(r.length&&t.stamp<r.length)seek(t.stamp);
    }
    el('Earlier').onclick=()=>choose(idx-1);el('Later').onclick=()=>choose(idx+1);
    el('Sample').oninput=e=>choose(+e.target.value);
    el('Miss').onclick=()=>choose(misses.find(i=>i>idx)??misses[0]);
    choose(n>=10&&n<2000?7:0);
    exportRows=()=>[['sample','label',...Array.from({length:24},(_,i)=>'h'+i),...Array.from({length:10},(_,i)=>'score'+i),'prediction','clock'],
      ...list.map((t,i)=>[i,actual(i),...t.hidden,...t.scores,t.prediction,t.stamp])];
  }
  function fractal(){
    const {width,height,raw,iterations,tickets}=result;
    set('ResultTitle','G7 输出图像');set('Check','✓ 核对 '+fmt(raw.length)+' 个 RGB 值和迭代数');
    el('Picture').innerHTML='<div class="g7Art"><canvas id="g7Image" aria-label="G7 迭代并着色的图像"></canvas>'+
      '<div class="g7Between"><span id="g7RGB"></span><span>×'+iterations+' 次上限</span></div></div>';
    const canvas=rawCanvas=picture(el('Image'),width,height,i=>raw[i]);
    const probe=(x,y)=>{
      const v=raw[y*width+x];
      set('RGB','['+x+', '+y+']　#'+[0,8,16].map(k=>(v>>>k&255).toString(16).padStart(2,'0')).join('').toUpperCase()+'　·　'+(v>>>24)+' 次');
    };
    canvas.onpointermove=canvas.onclick=e=>probe(...point(e,canvas,width,height));probe(width>>2,height>>2);
    el('Top').insertBefore(el('Result'),el('Bench'));el('Bench').hidden=true;
    const aside=mk('section','','g7Card');aside.id='g7Queue';el('Top').append(aside);
    const s=result.stats;
    aside.innerHTML='<div class="g7Between"><h4>原子工作队列</h4><span>'+tickets+' 个任务</span></div>'+
      '<div class="g7Hero"><b>'+fmt(s.cycles)+'</b><span>执行周期</span></div>'+
      '<p>每组领取 64 个像素，完成迭代和着色后继续取号。最后每组还会领到一个越界号，随后退出。</p>'+
      '<div class="g7Between">各组发射指令数<span>共 '+fmt(s.issued)+' 条</span></div><div class="g7Distribution">'+s.perWave.map((v,i)=>
        '<div><b>W'+i+'</b><div><i style="background:'+waveColors[i]+';width:'+pct(v,Math.max(...s.perWave))+'"></i></div><strong>'+fmt(v)+'</strong></div>').join('')+
      '</div><div class="g7Between g7ArtControls"><label for="g7Iter">迭代上限</label><input type="range" id="g7Iter" min="4" max="64" step="4" value="'+iterations+'"><output id="g7Limit">'+iterations+'</output></div>';
    el('Iter').oninput=e=>set('Limit',e.target.value);
    el('Iter').onchange=e=>{limit=+e.target.value;start()};
    exportRows=()=>[['x','y','red','green','blue','iterations'],...Array.from(raw,(v,i)=>[i%width,Math.floor(i/width),v&255,v>>>8&255,v>>>16&255,v>>>24])];
  }
  function editorOutput(){
    const {start,stats:s,raw,budget,record:r}=result;
    set('Words',fmt(raw.length)+' 个字 · '+fmt(s.cycles)+' 拍');
    el('Output').innerHTML='<div class="g7Between"><span>按共享区偏移查看 INT32</span><span>十六进制</span></div>'+
      '<div id="g7Dump"></div><div class="g7Samples"><button id="g7Up" aria-label="上一页">‹</button><input type="range" id="g7Page" min="0" max="'+
      (Math.ceil(raw.length/8)-1)+'" aria-label="内存页"><button id="g7Down" aria-label="下一页">›</button><span id="g7PageNum"></span></div><div id="g7ProgramInfo"></div>';
    function change(n){
      page=clamp(n,Math.ceil(raw.length/8)-1);el('Page').value=page;
      el('Dump').innerHTML=Array.from(raw.subarray(page*8,page*8+8),(v,i)=>
        '<span>+'+hex(start+4*(page*8+i)).slice(4)+'</span><b>'+fmt(v)+'</b><span>'+hex(v)+'</span>').join('');
      set('PageNum',(page+1)+' / '+fmt(Math.ceil(raw.length/8)));
      el('Up').disabled=page===0;el('Down').disabled=page===Math.ceil(raw.length/8)-1;
    }
    el('Page').oninput=e=>change(+e.target.value);
    el('Up').onclick=()=>change(page-1);el('Down').onclick=()=>change(page+1);
    change(kernel==='vector'?10:0);
    set('ProgramInfo',s.codeBytes/4+' 条程序指令　·　'+s.waves+' 组　·　预算 '+fmt(budget)+' 拍。未写位置保持 0xDEADBEEF。'+
        (r.lost||r.missed?'仅保留最早的 '+fmt(r.length)+' 拍及 '+fmt(r.count)+' 次写回。':''));
    exportRows=()=>[['offset','value','hex'],...Array.from(raw,(v,i)=>[start+4*i,v,hex(v)])];
  }
  // At most one issued instruction on each edge. Each plot column shows
  // the fraction of cycles with a pulse, so the pattern survives zooming.
  function plot(){
    const r=result.record,canvas=el('Events');
    const h=116,[ctx,w]=canvasSize(canvas,h);
    if(!w)return;
    const left=w<420?57:77,right=w-5,d=Math.max(1,Math.floor(right-left));
    const n=zoom?Math.min(r.length,Math.max(24,Math.floor(d/5))):r.length;
    const from=clamp(position-Math.floor(n/2),r.length-n);
    traceRange={left,d,from,n};
    const a=['W0','W1','W2','W3','读取','乘加','写入'];
    const colors=[...waveColors,blue,sea,gold];
    ctx.textBaseline='middle';ctx.font='11px Consolas, monospace';
    const row=i=>i*15+4+(i>=4?7:0);
    for(let j=0;j<7;j++){
      ctx.fillStyle=j<4&&j>=result.stats.waves?'#566475':soft;
      ctx.fillText((j<4&&w>=420?'发射 ':'')+a[j],1,row(j)+5);
      ctx.fillStyle=grid;ctx.fillRect(left,row(j),d,10);
    }
    const t=r.timeline,slots=Math.min(d,n);
    for(let col=0;col<slots;col++){
      const i0=from+Math.floor(n*col/slots),i1=from+Math.floor(n*(col+1)/slots);
      const hit=[0,0,0,0,0,0,0];
      for(let i=i0;i<i1;i++){
        const b=t[4*i+2];
        if(b&2)hit[(b>>>26)&3]++;if(b&16)hit[4]++;if(b&4)hit[5]++;if(b&32)hit[6]++;
      }
      for(let j=0;j<7;j++)if(hit[j]){
        ctx.fillStyle=colors[j];ctx.globalAlpha=.32+.68*Math.sqrt(hit[j]/(i1-i0));
        ctx.fillRect(left+col*d/slots,row(j),Math.max(1,d/slots-(slots===d?0:.65)),10);
      }
    }
    ctx.globalAlpha=1;
    const x=left+(position-from+.5)*d/n;
    ctx.fillStyle='#fff';ctx.fillRect(Math.floor(x),1,1,h-1);
    ctx.beginPath();ctx.moveTo(x-4,0);ctx.lineTo(x+4,0);ctx.lineTo(x,5);ctx.fill();
    btn(el('Full'),!zoom);btn(el('Near'),zoom);
    set('Span','T '+fmt(from)+' – '+fmt(from+n-1));
  }
  function lastIndex(cycle){
    let lo=-1,hi=writes.length;
    while(lo+1<hi){const m=(lo+hi)>>1;if(writes[m]<=cycle)lo=m;else hi=m}
    return lo;
  }
  function vector(){
    const r=result.record,index=lastIndex(position),clock=writes[index];
    const item=index>=0?r.at(clock):null,v=item?.lanes;
    el('Back').disabled=index<0||(!index&&position===clock);
    el('Forward').disabled=index+1>=writes.length;
    set('Reg',v?'W'+item.writeWave+' · v'+item.vd+' · T '+fmt(clock):'');
    if(selectTile)selectTile(clock,lane);
    const canvas=el('Lanes'),h=148,[ctx,w]=canvasSize(canvas,h);
    const cw=w/8,ch=h/8;
    ctx.textBaseline='middle';ctx.textAlign='center';
    if(!v){
      ctx.fillStyle=soft;ctx.font='13px sans-serif';
      ctx.fillText(item?'此拍超出写回采样容量':writes.length?'尚未写回 · 点 › 跳到首次写回':'这段程序没有向量写回',w/2,h/2);
      set('Lane','');return;
    }
    const scale=mode==='matrix'?peak:Math.max(1,...Array.from(v,Math.abs));
    const maxWidth=Math.max(...Array.from(v,k=>String(k).length));
    const font=Math.min(12,Math.floor((cw-3)/(.59*maxWidth)));
    ctx.font='bold '+Math.max(9,font)+'px Consolas, monospace';
    for(let j=0;j<64;j++){
      const x=(j&7)*cw,y=(j>>3)*ch,t=Math.sqrt(Math.min(1,Math.abs(v[j])/scale));
      ctx.fillStyle=v[j]<0?'rgba(159,132,252,'+(.12+.86*t)+')':'rgba(74,231,190,'+(.1+.87*t)+')';
      ctx.fillRect(x+1,y+1,cw-2,ch-2);
      ctx.fillStyle=t>(v[j]<0 ? .73 : .51)?'#071822':'#f1f8fa';
      if(font>=9)ctx.fillText(String(v[j]),x+cw/2,y+ch/2);
      else if(cw>=25)ctx.fillText(String(j),x+cw/2,y+ch/2);
      if(j===lane){ctx.strokeStyle='#fff';ctx.lineWidth=1.5;ctx.strokeRect(x+1,y+1,cw-2,ch-2)}
    }
    set('Lane','Lane '+lane+'　'+fmt(v[lane])+'　·　'+hex(v[lane])+(font<9?'　格内为通道号':''));
  }
  function seek(c){
    if(!result?.record.length)return;
    const r=result.record;position=clamp(c,r.length-1);
    el('Cursor').max=r.length-1;el('Cursor').value=position;
    el('Prev').disabled=!position;el('Next').disabled=position===r.length-1;
    set('Tick','T '+fmt(position));
    const e=r.at(position),t=e.issue?'W'+e.wave+'　PC '+e.pc+'　'+G7.disassemble(e.word):
        e.bar?'组间同步完成':e.write?'W'+e.writeWave+'　写回 v'+e.vd:'本拍未发射';
    const stages=[e.read?'P6 读取':'',e.mac?'W'+e.mathWave+' 乘加':'',e.store?'P7 写入':''].filter(Boolean);
    const d=el('Issue');d.replaceChildren(mk('b',t),mk('span',stages.join(' · ')||'就绪组 '+e.ready.toString(2).padStart(4,'0')));
    plot();vector();
  }
  function pause(){
    clearInterval(play);play=0;set('Play','▶');
  }
  el('Play').onclick=()=>{
    if(play){pause();return}
    if(position+1===result.record.length)seek(0);
    set('Play','Ⅱ');
    play=setInterval(()=>{
      const speed=zoom?1:Math.max(1,Math.ceil(result.record.length/240));
      seek(position+speed);
      if(position>=result.record.length-1)pause();
    },55);
  };
  el('Prev').onclick=()=>{pause();seek(position-1)};
  el('Next').onclick=()=>{pause();seek(position+1)};
  el('Back').onclick=()=>{pause();seek(writes[Math.max(0,lastIndex(position-1))])};
  el('Forward').onclick=()=>{pause();seek(writes[lastIndex(position)+1])};
  el('Cursor').oninput=e=>{pause();seek(+e.target.value)};
  el('Near').onclick=()=>{zoom=true;plot()};
  el('Full').onclick=()=>{zoom=false;plot()};
  el('Lanes').onclick=e=>{const [x,y]=point(e,el('Lanes'),8,8);lane=y*8+x;vector()};
  el('Events').onclick=e=>{
    if(!traceRange)return;
    pause();const {left,d,from,n}=traceRange;
    const x=e.clientX-el('Events').getBoundingClientRect().left;
    seek(from+clamp(Math.floor((x-left)*n/d),n-1));
  };
  new ResizeObserver(()=>{if(box.open&&result?.record.length&&!el('Detail').hidden)seek(position)}).observe(el('Trace'));
  function traceCSV(){
    const rows=[['clock','issue_wave','pc','word','op','ready','active','read','mac_wave','store','barrier','write_wave','vd',
                ...Array.from({length:64},(_,i)=>'lane'+i)]];
    const r=result.record;
    for(let i=0;i<r.length;i++){
      const e=r.at(i);
      rows.push([i,...(e.issue?[e.wave,e.pc,hex(e.word),G7.codes.get(e.op).name]:['','','','']),e.ready,e.active,+e.read,
                 e.mac?e.mathWave:'',+e.store,+e.bar,e.write?e.writeWave:'',e.write?e.vd:'',...(e.lanes||Array(64).fill(''))]);
    }
    return rows;
  }
  function save(file,data,mime){
    const url=URL.createObjectURL(new Blob([data],{type:mime||'application/octet-stream'}));
    const a=mk('a');a.href=url;a.download=file;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  function download(type){
    if(!type)return;
    const stem='bitfox7-'+kernel;
    if(type==='source'||type==='image'){
      const src=mode==='code'?el('Source').value:recipe.source;
      if(type==='source')save(kernel+'.g7',src,'text/plain');
      else save(kernel+'.bfg7',G7.pack(G7.assemble(src)));
    }else if(type==='png'){
      const name=stem+'.png';
      rawCanvas.toBlob(b=>save(name,b,'image/png'));
    }else if(type==='bin')save(stem+'.bin',result.raw);
    else if(type==='stats')save(stem+'.json',JSON.stringify({version:ref.version,kernel,
      gpu:result.stats,cpu:baseline?(cpuRuns.get(cpuKey())||baseline):null,
      localCPU:!!baseline&&cpuRuns.has(cpuKey()),args:result.args},null,2)+'\n','application/json');
    else{
      const rows=type==='trace'?traceCSV():exportRows();
      save(stem+'-'+type+'.csv',rows.map(r=>r.join(',')).join('\r\n')+'\r\n','text/csv;charset=utf-8');
    }
  }
  let limit=28;
  const codeInfo={
    vector:'4 组各算 64 个整数。输入 17i − 1275 位于偏移 0，输出从 1024 开始。试试把 VADDI 的 7 改成 70。',
    digits:'固定输入 10 张数字和模型，偏移 131072 起返回 10 条记录，每条 12 个字。',
    fractal:'固定 Julia 视图 128 × 80，迭代上限 28。偏移 16384 起每四个字节为 R、G、B、迭代数。'
  };
  const title='两个 128 × 128 的 INT8 矩阵，种子 13。读回偏移 32768 的 16,384 个 INT32。';
  function numbers(){
    const ta=el('Source');
    set('Nums',Array.from({length:ta.value.split('\n').length},(_,i)=>i+1).join('\n'));
    el('Nums').scrollTop=ta.scrollTop;
  }
  function source(value){
    el('Source').value=value;el('Source').scrollTop=0;el('Source').scrollLeft=0;
    drafts.set(kernel,value);numbers();
  }
  function enableDownload(){
    const complete=!!result;
    const ok={source:complete||mode==='code',image:complete||mode==='code',
              png:!!rawCanvas,stats:complete,bin:complete,csv:!!exportRows,trace:!!result?.record.length};
    for(const o of el('Export').options)if(o.value)o.disabled=!ok[o.value];
    el('Export').disabled=!ok.source;
  }
  function clear(){
    pause();result=rawCanvas=exportRows=refSeries=matrixTiles=selectTile=baseline=null;
    writes=[];position=0;traceRange=null;
    el('Queue')?.remove();el('Top').prepend(el('Bench'));
    show('Bench',true);show('Top',false);show('Detail',false);show('Counters',false);
    el('Output').replaceChildren(mk('div','点击“运行 G7”查看输出。','g7Empty'));
    set('Words','');set('Footnote','');set('Error','');show('Error',false);enableDownload();
  }
  function stop(){
    if(worker){worker.terminate();worker=null}
    show('Work',false);
    for(const key of ['Run','Cpu','Load','Reset','Source'])el(key).disabled=false;
  }
  function error(e){
    stop();set('Error',e.message||String(e));show('Error',true);
    if(mode==='code'&&(e.line||e.pc!==undefined)){
      const ta=el('Source'),line=e.line||binary?.records[e.pc]?.line;
      if(!line)return;
      const v=ta.value.split('\n'),i=v.slice(0,line-1).reduce((a,s)=>a+s.length+1,0);
      ta.focus();ta.setSelectionRange(i,i+(v[line-1]?.length||0));ta.scrollTop=Math.max(0,(line-6)*20);
    }
  }
  function paint(q){
    const s=q.stats;
    if(refSeries)for(const key of ['cycles','input','run','output','total','boot','beats','issued','prefetch','overlap'])
      checked(s[key]===refSeries[key],'运行记录差异 · '+key+' '+s[key]+' / '+refSeries[key]);
    result=q;result.record=G7Host.view(q.record);
    const r=result.record;
    writes=Array.from({length:r.count},(_,i)=>r.data[i*65]).filter(c=>c<r.length);
    position=writes[0]||0;lane=0;peak=1;
    show('Top',mode!=='code');show('Counters',true);show('Detail',!!r.length);
    if(baseline)compare();
    if(mode==='matrix')matrix();
    else if(mode==='digits')inference();
    else if(mode==='fractal')fractal();
    else editorOutput();
    if(r.length)seek(position);
    el('Counters').innerHTML=[
      ['执行周期',s.cycles],['发射指令',s.issued],['向量指令',s.vectors],
      ['乘加拍数',s.beats],['P6 读请求获准',s.reads],['P7 写请求获准',s.writes],['端口等待',s.wait],['组间同步',s.barriers]
    ].map(([k,v])=>chip(k,fmt(v))).join('');
    const hints={
      matrix:'同一份 A 和转置存放的 B，输出均通过 AXI4 读回。线程组共用 64 路，预取让读数和乘加重叠。',
      digits:'预测准确率按合成标签统计。分数和隐藏层按整数参考逐项核对。'+(images.length>128?'大批次只保留隐藏层写回和硬件计数。':''),
      fractal:'颜色和迭代次数直接取自共享内存。点击或悬停可查看像素值。经典游戏仍使用独立的 V6 图形管线。',
      code:'自编内核每次都在独立实例运行，执行上限 100,000 拍。内存显示原始输出，不做正确性判定。'
    };
    set('Footnote',hints[mode]+(baseline?' 加速比按相同时钟频率计算。':'')+' 周期均为仿真数据。');
    enableDownload();box.dataset.ready='true';
  }
  function finishCPU(data){
    const key=cpuKey(),s=data.stats;
    for(const k of ['cycles','run','input','output','total','boot','cold'])checked(s[k]===baseline[k],'B32 记录差异 · '+k);
    if(mode==='matrix')equal(result.raw,data.raw);
    else{
      equal(result.hidden,data.hidden);
      for(let i=0;i<result.list.length;i++)equal(result.raw.subarray(12*i,12*i+11),data.raw.subarray(12*i,12*i+11));
    }
    cpuRuns.set(key,s);compare();box.dataset.ready='true';
  }
  function dispatch(config){
    const cpu=!!config.cpu;
    set('Error','');show('Error',false);pause();
    box.dataset.ready='false';show('Work',true);
    set('Task',cpu?'B32 正在重跑相同输入…':'G7 正在计算并核对结果…');
    el('Progress').removeAttribute('value');
    for(const key of ['Run','Cpu','Load','Reset','Source'])el(key).disabled=true;
    if(!workersURL){
      const src=extras.map(k=>{checked(files[k+'.js'],'缺少 '+k);return files[k+'.js']}).join('\n');
      workersURL=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
    }
    const active=worker=new Worker(workersURL);
    active.onmessage=({data})=>{
      if(worker!==active)return;
      try{
        if(data.error){error({...data,message:data.error});return}
        if(data.progress){
          el('Progress').max=data.total;el('Progress').value=data.progress;
          set('Task','B32 已完成 '+fmt(data.progress)+' / '+fmt(data.total));return;
        }
        stop();if(cpu)finishCPU(data);else paint(data);
      }catch(e){if(!cpu)clear();error(e)}
    };
    active.onerror=e=>{e.preventDefault();if(worker===active)error(Error(e.message||'无法启动计算线程'))};
    active.postMessage({...config,libs,chip:model,digits,images});
  }
  function start(cpu=false){
    stop();
    try{
      if(cpu){
        dispatch({cpu,mode,source:files[mode==='matrix'?'tiles.fox2':'batch.fox2']});return;
      }
      clear();
      kernel=mode==='matrix'?el('Strategy').value:mode==='code'?el('Example').value:mode;
      const src=mode==='code'?el('Source').value:fresh(kernel).replace(/\.waves \d+/,'.waves '+waves);
      binary=G7.assemble(src);
      images=[];
      if(mode==='digits'){
        const n=+el('Batch').value;
        if(n===2000){
          testSet??=Uint8Array.from(atob(DIGIT_TEST),c=>c.charCodeAt(0));
          images=Array.from({length:n},(_,i)=>testSet.subarray(i*64,i*64+64));
        }else images=digits.examples.slice(0,n);
        const b=ref.digits.find(q=>q.n===n);baseline=b.cpu;refSeries=b.gpu[waves-1];
      }else if(mode==='matrix'){
        baseline=ref.matrix.cpu;refSeries=ref.matrix.gpu[kernel][waves-1];
      }
      groupBtns.forEach((b,i)=>btn(b,i+1===waves));
      recipe={mode,kernel,waves,source:src,width:+el('Size').value,view:el('View').value,iterations:limit};
      dispatch(recipe);
    }catch(e){error(e)}
  }
  function choose(name,options={}){
    stop();mode=Object.hasOwn(modes,name)?name:'matrix';
    const code=mode==='code',m=mode==='matrix',n=mode==='digits',art=mode==='fractal';
    const [titleText,note]=modes[mode];set('Name',titleText);set('Note',note);
    box.dataset.mode=mode;box.dataset.ready='false';zoom=false;
    nav.forEach(b=>btn(b,b.dataset.g7===mode));
    for(const [key,val] of Object.entries({Strategy:m,Batch:n,View:art,Size:art,Example:code,Groups:!code,CodeRow:code,Edit:!code}))
      show(key,val);
    box.scrollTop=0;
    if(code){
      kernel=el('Example').value;
      source(drafts.get(kernel)??options.src??fresh(kernel));
      set('CodeNote',codeInfo[kernel]||title);
    }
    waves=options.waves||(n?(+el('Batch').value===1?1:+el('Batch').value===10?2:4):4);
    start();
  }
  nav.forEach(b=>b.onclick=()=>choose(b.dataset.g7));
  timers.forEach(b=>b.onclick=()=>{scope=b.dataset.gtime;compare()});
  groupBtns.forEach((b,i)=>b.onclick=()=>{waves=i+1;start()});
  for(const id of ['Strategy','View','Size'])el(id).onchange=()=>start();
  for(const id of ['Batch','Example'])el(id).onchange=()=>choose(mode);
  el('Edit').onclick=()=>{el('Example').value=kernel;choose('code',{src:recipe?.source})};
  el('Cpu').onclick=()=>start(true);el('Run').onclick=()=>start();
  el('Cancel').onclick=()=>{stop();box.dataset.ready=String(!!result);set('Footnote','已停止。可以重新运行。')};
  el('Export').onchange=e=>{
    try{download(e.target.value)}catch(err){error(err)}finally{e.target.value=''}
  };
  el('Reset').onclick=()=>{source(fresh(kernel));start()};
  el('Source').oninput=e=>{
    drafts.set(kernel,e.target.value);numbers();clear();box.dataset.ready='false';
  };
  el('Source').onscroll=e=>{el('Nums').scrollTop=e.target.scrollTop};
  el('Source').onkeydown=e=>{
    if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();start()}
  };
  el('Load').onclick=()=>el('File').click();
  el('File').onchange=async e=>{
    const file=e.target.files?.[0];e.target.value='';
    if(!file)return;
    const target=kernel;
    try{
      checked(file.size<=262144,'文件过大');
      const src=/\.bfg7$/i.test(file.name)?G7.listing(G7.unpack(new Uint8Array(await file.arrayBuffer()))):await file.text();
      if(target!==kernel||mode!=='code'||!box.open)return;
      G7.assemble(src);source(src);start();
    }catch(e){error(Error(e.message))}
  };
  function open(deep=false){
    clearKeys();box.showModal();
    let target=mode,n;
    if(deep){
      target=query.get('mode')||'matrix';
      const w=+query.get('waves');if([1,2,3,4].includes(w))n=w;
      for(const [k,v] of Object.entries({Strategy:'kernel',Example:'kernel',View:'view',Batch:'batch',Size:'width'})){
        const val=query.get(v);
        if(Array.from(el(k).options).some(o=>o.value===val))el(k).value=val;
      }
    }
    choose(target,{waves:n});nav.find(b=>b.dataset.g7===mode)?.focus({preventScroll:true});
  }
  box.addEventListener('close',()=>{stop();clear();if(workersURL)URL.revokeObjectURL(workersURL);workersURL=''});
  $('#openG7').onclick=()=>open();
  if(query.get('lab')==='g7'&&!$('dialog[open]'))open(true);
  return {open};
})();
