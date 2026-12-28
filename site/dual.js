// Presentation only. All game images, command packets and clock counters
// originate from the same SHOW on three independently compiled RTL paths.
const gpuOut=new Uint16Array(buf,chip.gpu_image(),307200);
const gpuRaster=new Uint32Array(buf,chip.gpu_pixels(),420000);
const gpuPages=new Uint16Array(buf,chip.gpu_pages(),122880);
const packets=new Uint32Array(buf,chip.commands(),514*5);
const bytes=new Uint8Array(buf,chip.ram(),256);
const gg=[surface($('#g0')),surface($('#g1'))];
const fmt=n=>n.toLocaleString('en-US');
const fastOut=new Uint16Array(buf,chip.v6_image(),307200);
const fastRaster=new Uint32Array(buf,chip.v6_pixels(),420000);
const fastPages=new Uint16Array(buf,chip.v6_pages(),122880);
const speed=new Uint32Array(buf,chip.v6_stats(),32),issue6=new Uint32Array(buf,chip.v6_timing(),514);
const upload=new Uint32Array(buf,chip.v6_program(),8);
const query=new URLSearchParams(location.search);
let currentLook=ShaderISA.presets[0],mode='pair';
const modes=all('[data-view]');
const paths=$('#compareMode');
function displayFrame(){
  if(m[0]===6){displayRace();return}
  const active=m[0]!==3,view=active?mode:'ppu';
  document.body.dataset.view=view;
  for(const b of modes)b.setAttribute('aria-pressed',String(b.dataset.view===mode));
  $('#seam').hidden=$('#wipe').hidden=view!=='wipe';
  const use5=active&&paths.value==='56',use6=paths.value!=='p5';
  const l=use5?gpuOut:out,r=use6?fastOut:gpuOut;
  const p=screen4.p,g=gpuScreen.p;
  for(let i=0;i<out.length;i++){
    p[i]=table[l[i]];
    g[i]=table[r[i]];
  }
  if(view==='delta'){
    for(let i=0;i<p.length;i++){
      const a=l[i],b=r[i];
      if(a===b){p[i]=0xff14100d;continue}
      const d=Math.min(255,Math.abs((a>>>11)-(b>>>11))*4+
        Math.abs(((a>>>5)&63)-((b>>>5)&63))*2+Math.abs((a&31)-(b&31))*4);
      p[i]=(0xff000000|((200-d*0.6)<<16)|((45+0.75*d)<<8)|Math.min(255,32+2*d))>>>0;
    }
  }
  screen4.blit();gpuScreen.blit();
  const left=use5?'V5':'PPU',right=use6?'V6':'V5';
  text('button[data-view=ppu]',left);text('button[data-view=gpu]',right);
  text('#leftName',view==='delta'?'差异热图':left);
  text('#rightName',right);
  text('#pTime',view==='delta'?'暗色相同 · 越亮差异越大':fmt(use5?m[17]:m[10])+' CLK');
  text('#gTime',fmt(use6?speed[0]:m[17])+' CLK');
  text('#gain6',speed[0]?(m[17]/speed[0]).toFixed(2)+'×':'—');
  text('#lookName',currentLook[1]);text('#writes',fmt(speed[1]));
  let delta=use5?speed[10]:m[21];
  if(active&&paths.value==='p6'){
    delta=0;
    for(let i=m[6]*61440;i<(m[6]+1)*61440;i++)delta+=fastPages[i]!==pages[i];
  }
  text('#changed',(delta/614.4).toFixed(1)+'%');
}
paths.onchange=()=>{paths.blur();displayFrame()};
for(const b of modes)b.onclick=()=>{
  mode=b.dataset.view;displayFrame();b.blur();
};
function advanceOne(){
  if(!m[4]||onGrid)return;
  clearKeys();step(4);
  if(!m[16])step(4);
  last=performance.now();
}
$('#one').onclick=()=>{advanceOne();$('#one').blur()};
$('#art').onchange=()=>{$('#art').blur();if(m[4])advanceOne()};
const wipe=$('#wipe');
wipe.oninput=()=>$('.screen').style.setProperty('--cut',wipe.value+'%');
$('#accelerated').onclick=()=>{if(m[4]||m[16])queue.push(4)};
const why=[
  '车位 $02 · 晶体深度 $03 · 车道 $04 · 红晶 $0A。GPU 使用直道，PPU 计算弯道透视。',
  '球心 $00 / $01 · 双拍 $04 / $05。GPU 以精灵和几何图形取代程序化球体和拖尾。',
  '频比 $01 · 相位 $02 · 目标 $0A。GPU 连接同一组 64 个顶点，PPU 还维护余辉缓存。',
  '',
  '信标距离 $00 · 环高 $01 · 飞机高度 $02。两边共用飞机贴图，场景、气流和投递标记分别绘制。',
  '目标 $00 / $01 · 炮台 $02 · 锁定 $04。两边使用同一套命中逻辑和飞行器贴图。',
  '里程 $00–01 · 我车 $02 · 追近进度 $03 · 前车 $04 · 超车 $05 · 速度 $07 · 弯道 $09 · 增压 $0A · 耐久 $0D。'
];
$('#memSource').onchange=()=>{
  const memory=[fastPages,gpuPages,pages][$('#memSource').selectedIndex];
  for(let i=0;i<2;i++){
    const g=gg[i];
    for(let j=0;j<61440;j++)g.p[j]=table[memory[i*61440+j]];
    g.blit();text('#g'+i+' + span','AB'[i]+' · '+(i===m[6]?'当前显示':'后台缓冲'));
  }
};
$('#inspectGPU').onclick=()=>{
  clearKeys();$('#inspectGPU').blur();
  const racing=m[0]===6;
  text('#indexCol',racing?'序号':'V5');
  text('#timingHelp',racing?'赛车仅运行 V6。坐标按屏幕原点给出，可包含越界顶点。深度测试覆盖屏幕内像素。':'单位为仿真时钟。三条路径并行工作。加速比按同一帧的 V5 和 V6 渲染时钟计算，浏览器帧率取决于电脑性能。');
  $('#memSource').disabled=racing;
  if(racing)$('#memSource').selectedIndex=0;
  text('#snapInfo',game[m[0]]+'　·　同帧 #'+m[14]+(m[22]&&[1,4,5].includes(m[0])?'　·　共用背景':'')+'　·　CPU 本帧 '+m[8]+' 条指令　·　'+(racing?'提交 '+speed[15]+' 个三角形':'V5 / V6 相差 '+fmt(speed[10])+' 个像素'));
  const times=[m[10],m[17],speed[0]];
  text('#phase6','V6　清除掩码 '+fmt(speed[4])+' 拍　·　绘制 '+fmt(speed[3])+' 拍　·　合成阶段 '+fmt(speed[5])+' 拍　·　回送 '+fmt(speed[6])+' 组');
  $('#timings').innerHTML=times.map((v,i)=>racing&&i!==2?'':'<div class="timing"><b>'+['PPU','V5','V6'][i]+'</b><div><i style="width:'+100*v/Math.max(...times)+'%"></i></div><span>'+fmt(v)+' CLK</span></div>').join('');
  $('#memSource').onchange();
  text('#fifoInfo',racing?'ZTRI · '+speed[15]+' 条':'FIFO '+speed[9]+'/8 · '+speed[8]+' 条');
  text('#regsHelp',why[m[0]]);
  $('#regs').innerHTML=Array.from({length:16},(_,i)=>{
    const k=i===15?247:i;
    return '<span>$'+hex(k)+'<b>'+hex(bytes[k])+'</b></span>';
  }).join('');
  const names=['PRESENT','CLEAR','IMAGE','RECT','LINE','TRI','SPRITE','ZTRI'];
  let rows='';
  for(let i=0;i<m[18];i++){
    const at=i*5,v=packets[at],op=(v>>>16)&15,arg=v&65535;
    const xy=[1,2,3].map(k=>{const w=packets[at+k];return '('+(w&511)+','+(w>>9)+')'});
    if(racing){
      const desc=op===0?'提交画面':op===2?'全景 #9　位移 '+(arg>>8):
        '0x'+hex(arg,4)+' '+triXY(i).map(p=>'('+p.join(',')+')').join(' ');
      rows+='<tr><td>'+i+'</td><td>'+fmt(issue6[i])+'</td><td>'+names[op]+'</td><td>'+desc+'</td></tr>';
      continue;
    }
    const desc=op===0?'提交画面':op===2?'背景 #'+arg:op===6?
      '#'+(arg&31)+' ×'+(1<<((arg>>8)&3))+' '+['','↔','↕','↔↕'][arg>>10&3]+' '+xy[0]:
      '0x'+hex(arg,4)+' '+xy.slice(0,op===1?0:op===5?3:2).join(' ');
    rows+='<tr><td>'+fmt(packets[at+4])+'</td><td>'+fmt(issue6[i])+'</td><td>'+names[op]+'</td><td>'+desc+'</td></tr>';
  }
  $('#packets').innerHTML=rows;$('.packetList').scrollTop=0;
  $('#gpuDialog').showModal();
};
chip.scan_mode(query.get('scan')==='full'?0:1);
reset();
configureBoot(query);
if(['56','p5','p6'].includes(query.get('pair')))paths.value=query.get('pair');
const bootLook=ShaderISA.presets.find(p=>p[0]===query.get('shader'));
if(bootLook){
  currentLook=bootLook;
  const words=ShaderISA.compile(bootLook[2]).words;
  upload.fill(0);upload.set(words);
  if(chip.set_shader(words.length)!==0)throw Error('AXI shader');
}
$('#art').checked=query.get('art')==='shared';
const initial=['road','orbit','bloom','sky','guard','ridge'].indexOf(query.get('game'));
if(initial>=0){
  if(modes.some(b=>b.dataset.view===query.get('view')))mode=query.get('view');
  for(let j=0;j<Math.min(initial,7-initial);j++)step(initial>3?1:2);
  if(initial===5&&query.get('drive')==='int8')startPilot();
  else step(4);
  if(m[0]===6){
    if(query.get('drive')==='manual')waitOnGrid();
    else if(query.get('lab')==='race')openLayers(query.get('slice')||'depth');
  }
}
requestAnimationFrame(loop);
