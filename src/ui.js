const el=s=>document.querySelector(s),all=s=>Array.from(document.querySelectorAll(s));
const programs=[
 {name:'暮色飞驰',file:'road',rate:1370,label:'自动驾驶',keys:['左转','右转'],hint:'收集蓝色晶体',help:'按 ← → 接管方向　空格暂停'},
 {name:'月面双打',file:'orbit',rate:3100,label:'自动对打',keys:['上移','下移'],hint:'控制左侧球拍',help:'按 ↑ ↓ 接管球拍　空格暂停'},
 {name:'光轨花园',file:'bloom',rate:52000,label:'自动变换',keys:['减小频率比','增大频率比'],hint:'改变光轨的形状',help:'按 ← → 调整图案　空格暂停'}
];
const tapes=ROM.slice(),drafts=ROM.slice(),video=new Video(el('#display')),codeBox=el('#code');
let cart=0,vm,playing=true,speed=1,lastTime=0,carry=0,refresh=0,tab=0,resume=true;
const keys=[el('#left'),el('#right')];
function artwork(){
  all('.tape canvas').forEach((canvas,i)=>{
    const ctx=canvas.getContext('2d');
    const rect=(color,x,y,w,h)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h)};
    const ball=(color,x,y,r)=>{ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill()};
    rect(['#582166','#0c183c','#0a1b22'][i],0,0,44,32);
    if(!i){
      rect('#cf456f',0,8,44,17);rect('#ff865b',0,14,44,8);ball('#ffe89d',23,12,9);
      for(let j=0;j<4;j++)rect('#eb7750',13,12+j*2,20,1);
      rect('#20173d',0,19,44,13);
      for(let j=0;j<13;j++){rect('#fc6a5a',18-j*1.4,19+j,2,1);rect('#fc6a5a',24+j*1.4,19+j,2,1);if(j%5<3)rect('#fff1bf',21,19+j,2,1)}
    }else if(i===1){
      ball('#728bcc',22,16,10);ball('#444675',25,18,8);
      rect('#8fffe0',4,5,3,12);rect('#ff935f',37,16,3,12);rect('#ffdf99',17,13,4,4);
      for(let j=0;j<18;j++)rect('#ffeddd',j*19%44,j*7%32,1,1);
    }else{
      for(let k=0;k<320;k++){
        const a=k*.02;
        rect('hsl('+(k+140)+',90%,71%)',Math.round(21.5+17*Math.sin(a)),Math.round(15+11*Math.sin(3*a+.7)),1,1);
      }
    }
  });
}
const bitRows=['PC','A','X'].map(label=>{
  const row=document.createElement('div');row.className='reg';
  row.innerHTML='<span>'+label+'</span><div class="bits">'+'<span></span>'.repeat(8)+'</div><strong></strong>';
  el('#registers').append(row);
  return {cells:Array.from(row.querySelectorAll('.bits span')),out:row.lastElementChild};
});
function matrix(){
  const cv=el('#matrix'),box=cv.getBoundingClientRect(),d=Math.min(window.devicePixelRatio||1,2);
  const W=Math.round(box.width*d),H=Math.round(box.height*d);
  if(W<10||H<10)return;
  if(cv.width!==W||cv.height!==H){cv.width=W;cv.height=H}
  const ctx=cv.getContext('2d'),cols=Math.round(Math.sqrt(W/H*gates.length)),rows=Math.ceil(gates.length/cols);
  const dx=W/cols,dy=H/rows,space=Math.max(1,Math.round(d*1.4));
  ctx.clearRect(0,0,W,H);
  for(let i=0;i<gates.length;i++){
    const b=vm.cpu.w[gates[i][0]],u=i%cols,v=Math.floor(i/cols);
    ctx.fillStyle=b?'#7be4b4':'#32423c';
    ctx.fillRect(Math.round(u*dx),Math.round(v*dy),Math.max(1,Math.floor(dx)-space),Math.max(1,Math.floor(dy)-space));
  }
}
function monitor(){
  const c=vm.cpu;
  matrix();
  [c.pc,c.a,c.x].forEach((n,j)=>{
    const {cells,out}=bitRows[j];out.textContent=hex(n);
    cells.forEach((e,i)=>{const v=(n>>(7-i))&1;if(e.textContent!==String(v)){e.textContent=v;e.className=v?'on':''}});
  });
  el('#flags').textContent='Z '+c.z+'   C '+c.c;
  el('#clocks').textContent=c.ticks.toLocaleString('en-US')+' CLK';
  el('#ip').textContent='$'+hex(vm.last);
  el('#ins').textContent=vm.list[vm.last]?.text||'NOP';
  el('#ins').style.fontSize=el('#ins').textContent.length>13?'13px':'';
  el('#binary').textContent=hex(vm.rom[vm.last],4);
}
function status(){
  const warn=vm.cpu.halt?'已停机':vm.wait>=200000?'等待显示信号':'';
  el('.machine').classList.toggle('paused',!playing);
  el('#status').textContent=warn||(playing?'运行中':'已暂停');
  el('#overlay').hidden=playing;
  el('#overlay').textContent=warn||'已暂停 · '+vm.cpu.ticks.toLocaleString('en-US')+' 拍';
  el('#pause span').textContent=vm.cpu.halt||warn?'重启':playing?'暂停':'继续';
  el('#pause svg').innerHTML=playing?'<path d="M8 5v14M16 5v14" stroke-width="4"/>':'<path d="M6 4l14 8-14 8z" fill="currentColor"/>';
  el('#step').disabled=!!vm.cpu.halt;
}
function pause(on){
  playing=!on;lastTime=performance.now();carry=0;status();monitor();
}
function toggle(){
  if(vm.cpu.halt||vm.wait>=200000)boot(cart);else pause(playing);
}
function manual(auto){
  vm.auto=auto;
  if(auto){vm.pendingKeys=0;vm.keysSeen=0}
  el('#auto').setAttribute('aria-pressed',String(auto));
  el('#auto span').textContent=auto?programs[cart].label:'手动控制';
}
function release(i){vm.keys&=~(1<<i);keys[i].classList.remove('pressed')}
function press(i){
  if(codeBox.open||vm.cpu.halt)return;
  manual(false);
  vm.keys|=1<<i;
  vm.pendingKeys|=1<<i;
  keys[i].classList.add('pressed');
}
function advance(){
  if(vm.tick())video.latch(cart,vm.latched);
  return !vm.cpu.halt && vm.wait<200000;
}
function boot(index,prepared){
  cart=index;
  vm=prepared||new Console8(tapes[cart]);
  video.clear();release(0);release(1);manual(true);
  all('.tape').forEach((btn,i)=>btn.setAttribute('aria-pressed',String(i===cart)));
  el('.pad').classList.toggle('vertical',cart===1);
  keys.forEach((b,i)=>{b.title=programs[cart].keys[i];b.setAttribute('aria-label',b.title)});
  el('#hint').textContent=programs[cart].hint;
  el('#help').textContent=programs[cart].help;
  let ok=true;
  while(!vm.frame&&ok&&vm.cpu.ticks<4000)ok=advance();
  pause(!ok);
}
function loop(t){
  const delta=Math.min(75,Math.max(0,t-lastTime));lastTime=t;
  if(playing&&!document.hidden){
    carry+=delta*programs[cart].rate*speed/1000;
    let ticks=Math.floor(carry);carry-=ticks;
    while(ticks-->0)if(!advance()){pause(true);break}
    if(t-refresh>75){monitor();refresh=t}
  }
  requestAnimationFrame(loop);
}
all('.tape').forEach((btn,i)=>btn.onclick=()=>boot(i));
el('#reset').onclick=()=>boot(cart);
el('#pause').onclick=toggle;
el('#step').onclick=()=>{if(!vm.cpu.halt)advance();pause(true)};
el('#auto').onclick=()=>{release(0);release(1);manual(!vm.auto)};
all('[data-speed]').forEach(btn=>btn.onclick=()=>{
  speed=+btn.dataset.speed;
  all('[data-speed]').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
});
keys.forEach((btn,i)=>{
  btn.addEventListener('pointerdown',e=>{e.preventDefault();btn.setPointerCapture(e.pointerId);press(i)});
  for(const event of ['lostpointercapture','pointerup','pointercancel'])btn.addEventListener(event,()=>release(i));
  btn.onclick=e=>{if(e.detail===0){press(i);setTimeout(()=>release(i),140)}};
});
const direction=code=>['ArrowLeft','KeyA','ArrowUp','KeyW'].includes(code)?0:['ArrowRight','KeyD','ArrowDown','KeyS'].includes(code)?1:-1;
document.addEventListener('keydown',e=>{
  if(codeBox.open||e.ctrlKey||e.altKey||e.metaKey)return;
  const dir=direction(e.code);
  if(dir>=0){e.preventDefault();if(!e.repeat)press(dir)}
  else if(e.code==='Space'){e.preventDefault();if(!e.repeat)toggle()}
});
document.addEventListener('keyup',e=>{const i=direction(e.code);if(i>=0)release(i)});
window.addEventListener('blur',()=>{release(0);release(1)});
window.addEventListener('resize',matrix);
document.addEventListener('visibilitychange',()=>lastTime=performance.now());
el('#big').onclick=async()=>{
  try{
    if(document.fullscreenElement)await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  }catch{el('#big').hidden=true}
};
if(!document.fullscreenEnabled)el('#big').hidden=true;
document.addEventListener('fullscreenchange',()=>{
  const title=document.fullscreenElement?'退出全屏':'全屏显示';
  el('#big').title=title;el('#big').setAttribute('aria-label',title);
});
function page(i){
  tab=i;el('#message').textContent='';
  all('[data-page]').forEach((b,j)=>b.setAttribute('aria-pressed',String(i===j)));
  el('#editor').value=[drafts[cart],RTL,GUIDE][i];el('#editor').readOnly=i!==0;
  el('#editor').scrollTop=0;
  el('#editorHead').textContent=[programs[cart].name+' · 可修改，关掉网页后恢复原版','bitfox8.v · 实际用于综合的 Verilog 源码','赤狐 8 · 体系结构与显示接口'][i];
  el('#run').hidden=el('#undo').hidden=i!==0;
}
el('#source').onclick=()=>{resume=playing;pause(true);page(0);codeBox.showModal()};
el('#editor').oninput=e=>{if(!tab)drafts[cart]=e.target.value};
all('[data-page]').forEach((b,i)=>b.onclick=()=>page(i));
el('#close').onclick=()=>codeBox.close();
codeBox.addEventListener('close',()=>{if(resume)pause(false)});
el('#run').onclick=()=>{
  try{
    const prepared=new Console8(drafts[cart]);
    tapes[cart]=drafts[cart];resume=false;codeBox.close();boot(cart,prepared);
  }catch(err){el('#message').textContent=err.message}
};
el('#undo').onclick=()=>{drafts[cart]=ROM[cart];page(0);el('#message').textContent='已恢复原版文本，点“汇编并运行”生效。'};
el('#save').onclick=()=>{
  const a=document.createElement('a'),url=URL.createObjectURL(new Blob([el('#editor').value],{type:'text/plain;charset=utf-8'}));
  a.href=url;a.download=[programs[cart].file+'.asm','bitfox8.v','bitfox8.txt'][tab];a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
artwork();boot(0);requestAnimationFrame(loop);
