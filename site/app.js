const $=s=>document.querySelector(s),all=s=>[...document.querySelectorAll(s)];
window.addEventListener('error',e=>{$('#problem').hidden=false;$('#problem').textContent='仿真中止。请使用支持 WebAssembly 的浏览器打开。 '+e.message});
const model=new WebAssembly.Module(Uint8Array.from(atob(B64),c=>c.charCodeAt(0)));
const chip=new WebAssembly.Instance(model).exports;
const buf=chip.memory.buffer,m=new Uint32Array(buf,chip.state(),32),out=new Uint16Array(buf,chip.image(),307200);
const raster=new Uint32Array(buf,chip.pixels(),420000),pages=new Uint16Array(buf,chip.pages(),122880);
const hist=new Uint32Array(buf,chip.trace(),64);
const game=['暮色飞驰','月面双打','光轨花园','游戏库','天空邮差','极光守卫','云脊竞速'];
const library=[game[0],game[1],game[2],game[4],game[5],game[6],'系统设置'];
const tips=['左右吃蓝避红 · 12 分','上下接球 · 先得 3 分','左右调到目标频比 · 锁定 5 次','','上下穿环 · 正中双分','左右对准飞行器 · 蓄满开火','← → 转向　↑ 增压　↓ 刹车'];
const hex=(x,w=2)=>x.toString(16).padStart(w,'0').toUpperCase();
const lcd=$('#lcd'),buttons=all('[data-key]');
function surface(node){
  const g=node.getContext('2d',{alpha:false});
  const img=g.createImageData(node.width,node.height);
  return {g,img,p:new Uint32Array(img.data.buffer),blit(){g.putImageData(img,0,0)}};
}
const gpuScreen=surface($('#accelerated')),screen4=surface(lcd),memories=[surface($('#page0')),surface($('#page1'))],time=surface($('#timing'));
const table=Uint32Array.from({length:65536},(_,v)=>{
  const r=v>>>11,g=(v>>>5)&63,b=v&31;
  return 0xff000000|((b*8+(b>>2))<<16)|((g*4+(g>>4))<<8)|(r*8+(r>>2));
});
let held=0,queue=[],last=0,probeX=320,probeY=240;
function text(s,v){const e=$(s);if(e.textContent!==String(v))e.textContent=v}
function render(changed){
  const race=m[0]===6;
  document.body.classList.toggle('racing',race);
  if(changed){
    displayFrame();
    if(!race)for(let i=0;i<2;i++){
      const c=memories[i],d=c.p;
      for(let n=0;n<61440;n++)d[n]=m[14]===1&&i!==m[6]?0xff191612:table[pages[i*61440+n]];
      c.blit();const tag=$('#page'+i).parentElement;
      tag.classList.toggle('front',i===m[6]);
      tag.querySelector('b').textContent=i===m[6]?'显示中':'待写入';
    }
  }
  const menu=m[0]===3,end=m[16]===1?'挑战成功':m[16]===2?'挑战失败':'';
  $('#artOption').hidden=![1,4,5].includes(m[0]);
  $('#art').disabled=!!m[16];$('#one').hidden=!m[4];
  document.body.classList.toggle('playing',!menu);
  text('#matchTitle',game[m[0]]);
  text('#same',(m[4]?'暂停':end|| (m[5]?'自动':'手动'))+' · 同帧 #'+m[14]);
  text('#name',m[2]?'系统设置':game[m[0]]);
  text('#status',menu?'启动固件':end?end:m[4]?'已暂停':m[5]?'自动操控':'手动操控');
  text('#bank','0x'+hex(m[0]));text('#ops',m[4]?'—':m[8]);text('#count',m[14]);
  text('#tip',menu?(m[2]?'上下选择 · A 切换':'选择卡带 · 六款游戏'):end||tips[m[0]]);
  text('#guide',menu?'Enter 确认 · Esc 返回':end?'A 重玩 · B 返回':m[4]?'N 单帧 · A 继续':m[5]?'方向键接管 · B 返回':'空格暂停 · Esc 返回');
  text('#act',menu?'确定':end?'重玩':m[4]?'继续':'暂停');
  $('.overlay').hidden=!m[4]||onGrid;
  $('#startGrid').hidden=!race||!onGrid;
  if(race)telemetry(changed);
  else if(menu)onGrid=false;
  $('.pad').classList.toggle('vertical',m[0]===1||m[0]===4||!!m[2]);
  lcd.style.cursor=menu||m[4]||end?'pointer':'default';
  lcd.setAttribute('aria-label',menu?(m[2]?'系统设置 · '+['自动操控','扫描线','游戏速度','返回游戏库'][m[1]]:'游戏库 · '+library[m[1]]):game[m[0]]);
}
function step(key=0,level=0){
  if(pilot&&m[0]===6)[key,level]=pilotInput(key,level);
  const rc=chip.step(key,level,+$('#art').checked);
  if(inspectProgram(rc))return 0;
  if(rc<0)throw Error('视频流状态 '+rc);
  render(rc);
  if(cartridgeHalted)text('#guide','程序已停机 · B 返回');
  if(m[0]===3&&restoreAuto){restoreAuto=false;togglePreset()}
  return rc;
}
function reset(){
  resetPilot();onGrid=false;clearKeys();mode="pair";currentLook=ShaderISA.presets[0];paths.value="56";$("#art").checked=false;powerProgram();step();last=performance.now();lights();
}
function loop(t){
  if(!$('dialog[open]')&&!document.hidden){
    const interval=m[0]===3?160:(m[3]&4)?1000/15:1000/30;
    if(queue.length||(!cartridgeHalted&&!m[4]&&!m[16]&&t-last>=interval-1)){
      last=t;step(queue.shift()||0,held);
    }
  }
  pumpSound();requestAnimationFrame(loop);
}
function lights(){buttons.forEach(b=>b.classList.toggle('held',!!(held&+b.dataset.key)))}
function press(k){
  if(held&k)return;
  held|=k;
  if(onGrid){onGrid=false;queue.push(k===8?8:k|4)}
  else queue.push(k);
  lights()
}
function release(k){held&=~k;lights()}
function clearKeys(){queue.length=0;held=0;pressedCodes.clear();lights()}
buttons.forEach(b=>{
  const k=+b.dataset.key;
  b.onpointerdown=e=>{if(e.button!==0)return;b.setPointerCapture(e.pointerId);press(k)};
  b.onpointerup=b.onpointercancel=b.onlostpointercapture=()=>release(k);
  b.onclick=e=>{if(!e.detail){press(k);release(k)}};
  b.oncontextmenu=e=>e.preventDefault();
});
const keys={ArrowLeft:1,ArrowUp:1,ArrowRight:2,ArrowDown:2,KeyA:1,KeyD:2,KeyW:1,KeyS:2,Enter:4,Space:4,KeyZ:4,Escape:8,Backspace:8,KeyX:8};
const pressedCodes=new Map();
function buttonId(code){
  if(m[0]===6){
    if(code==='ArrowUp'||code==='KeyW')return 16;
    if(code==='ArrowDown'||code==='KeyS')return 32;
  }
  return keys[code]
}
window.addEventListener('keydown',e=>{
  if($('dialog[open]')||e.ctrlKey||e.altKey||e.metaKey)return;
  if((e.code==='Enter'||e.code==='Space')&&e.target.matches('button')&&e.target.matches(':focus-visible'))return;
  if(e.target.matches('select,textarea'))return;
  if(e.target.matches('input[type=range]')&&e.code.startsWith('Arrow'))return;
  if(e.target.matches('#art')&&e.code==='Space')return;
  if(e.code==='KeyR'&&m[0]===6&&!e.repeat){e.preventDefault();manualStart();return}
  if(e.code==='KeyN'&&m[4]&&!onGrid&&!e.repeat){e.preventDefault();advanceOne();return}
  const k=buttonId(e.code);
  if(k){e.preventDefault();if(!e.repeat){pressedCodes.set(e.code,k);press(k)}}
});
window.addEventListener('keyup',e=>{
  const k=pressedCodes.get(e.code);
  if(k){pressedCodes.delete(e.code);if(![...pressedCodes.values()].includes(k))release(k)}
});
window.addEventListener('blur',clearKeys);
lcd.onclick=e=>{
  if(queue.length)return;
  if(m[0]!==3){if(m[4]||m[16])queue.push(4);return}
  const r=lcd.getBoundingClientRect(),x=(e.clientX-r.left)*320/r.width,y=(e.clientY-r.top)*240/r.height-24;
  let row=-1;
  if(m[2]&&y>=41&&y<181&&x>=11&&x<309)row=Math.floor((y-41)/35);
  if(!m[2]&&x>=10&&x<310){
    if(y>=39&&y<110)row=Math.floor((x-10)/100);
    if(y>=114&&y<185)row=3+Math.floor((x-10)/100);
  }
  if(!m[2]&&y>=4&&y<32&&x>=216&&x<311)row=6;
  if(row<0)return;
  const size=m[2]?4:7,n=(row+size-m[1])%size;
  for(let i=0;i<Math.min(n,size-n);i++)queue.push(n>size/2?1:2);
  queue.push(4);
};
$('#reset').onclick=()=>{reset();$('#reset').blur()};
$('#expand').onclick=async()=>{
  if(document.fullscreenElement)await document.exitFullscreen();
  else if($('#bezel').requestFullscreen)await $('#bezel').requestFullscreen();
  $('#expand').blur();
};
if(!document.fullscreenEnabled)$('#expand').hidden=true;
let probeGPU=0;
function position(x,y){
  x=probeX=Math.max(0,Math.min(799,Math.floor(x)));
  y=probeY=Math.max(0,Math.min(524,Math.floor(y)));
  const w=(probeGPU===2?fastRaster:probeGPU?gpuRaster:raster)[y*800+x],de=(w>>16)&1,hs=(w>>17)&1,vs=(w>>18)&1;
  $('#hairX').style.left=(x+.5)/8+'%';$('#hairY').style.top=(y+.5)*100/525+'%';
  text('#xy',x+', '+y);text('#word','0x'+hex(w&65535,4));
  text('#region',de?(y>=48&&y<432?'游戏画面':'黑边'):(vs?(hs?'消隐':'行同步'):(hs?'场同步':'行场同步')));
  text('#flags',[de,hs,vs].join(' / '));
  text('#symbols',Array.from(new Uint32Array(buf,chip.probe(x,y,+probeGPU),3),n=>n.toString(2).padStart(10,'0')).join('\n'));
}
function refreshProbe(){
  probeGPU=$('#probeMode').selectedIndex;
  for(let i=0;i<420000;i++){
    const w=(probeGPU===2?fastRaster:probeGPU?gpuRaster:raster)[i];
    time.p[i]=w&65536?table[w&65535]:!(w&262144)?0xffbd548e:!(w&131072)?0xffdd7438:0xff443833;
  }
  time.blit();position(probeX,probeY);
}
$('#probeMode').onchange=refreshProbe;
$('#probe').onclick=()=>{
  clearKeys();$('#probe').blur();$('#probeMode').selectedIndex=m[0]===6?2:m[0]===3?0:mode==='ppu'?(paths.value==='56'?1:0):(paths.value==='p5'?1:2);
  refreshProbe();$('#scope').showModal();
};
const graph=$('.graph');
function point(e){
  const r=graph.getBoundingClientRect();position((e.clientX-r.left)*800/r.width,(e.clientY-r.top)*525/r.height);
}
graph.onpointerdown=e=>{graph.setPointerCapture(e.pointerId);graph.focus();point(e)};
graph.onpointermove=e=>{if(e.buttons)point(e)};
graph.onkeydown=e=>{
  if(!e.code.startsWith('Arrow'))return;e.preventDefault();
  position(probeX+(e.key==='ArrowRight')-(e.key==='ArrowLeft'),probeY+(e.key==='ArrowDown')-(e.key==='ArrowUp'));
};
all('[data-pos]').forEach(b=>b.onclick=()=>position(...b.dataset.pos.split(',').map(Number)));
function instructions(){
  const rows=['最近执行的指令    最后一行为最新指令','FX 内置 Fox    LD 装载程序    00..06 原汇编卡带','','累计序号    源    PC     机器码    汇编'];
  for(let i=Math.max(0,m[7]-64);i<m[7];i++){
    const v=hist[i&63],id=v>>>28,pc=(v>>>16)&4095;
    const s=id<7?hex(id):id===7?'FX':'LD';
    const op=id<7?ASM[id][pc]:BFMachine.disassemble(v&65535);
    rows.push(String(i+1).padStart(8)+'    '+s+'    '+hex(pc,3)+'    '+hex(v&65535,4)+'      '+op);
  }
  return rows.join('\n');
}
const unit=$('#unit'),historyName='CPU 执行记录.txt';
for(const f of Object.keys(files))unit.add(new Option(f,f));
unit.onchange=()=>{
  $('#source').textContent=unit.value===historyName?instructions():files[unit.value];
  $('#source').scrollTop=unit.value===historyName?99999:0;
};
$('#code').onclick=()=>{clearKeys();$('#code').blur();$('#archive').showModal();unit.onchange()};
$('#download').onclick=()=>{
  const a=document.createElement('a'),url=URL.createObjectURL(new Blob([$('#source').textContent],{type:'text/plain;charset=utf-8'}));
  a.href=url;a.download=unit.value;a.click();setTimeout(()=>URL.revokeObjectURL(url),1200);
};
all('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
all('dialog').forEach(d=>{
  d.onclose=()=>{document.activeElement?.blur();last=performance.now()};
  d.onclick=e=>{const r=d.getBoundingClientRect();if(e.target===d&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))d.close()};
});
/*DUAL*/
