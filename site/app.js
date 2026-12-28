const el=s=>document.querySelector(s), all=s=>[...document.querySelectorAll(s)];
const hex=(n,k=2)=>n.toString(16).toUpperCase().padStart(k,'0');
const W=320,H=192,N=W*H;
function report(e){
  el('#problem').hidden=false;
  el('#problem').textContent='仿真中止，请在支持 WebAssembly 的浏览器中重新打开。 '+(e.message||e);
}
window.addEventListener('error',report);
const chip=new WebAssembly.Instance(new WebAssembly.Module(Uint8Array.from(atob(B64),x=>x.charCodeAt(0)))).exports;
const m=new Uint32Array(chip.memory.buffer,chip.state(),20);
const pix=new Uint16Array(chip.memory.buffer,chip.image(),N);
const ram=new Uint8Array(chip.memory.buffer,chip.ram(),256);
const canvas=el('#js'),rtl=el('#rtl'),delta=el('#delta'),slider=el('#slider');
const j=canvas.getContext('2d',{alpha:false,willReadFrequently:true}),video=new Video(canvas);
const h=rtl.getContext('2d',{alpha:false}),heat=delta.getContext('2d',{alpha:false});
const mix=el('#wall').getContext('2d',{alpha:false});
const pic=h.createImageData(W,H),map=heat.createImageData(W,H);
let original,cart=0,view=0,playing=true,auto=true,rate=1,nextAt=0,held=0,tap=0,spot=null;
const descriptions=[
 '← → 接管方向。观察远处的弯道、晶体和车尾灯。',
 '↑ ↓ 移动左侧球拍。留意球的尾迹和碰撞闪光。',
 '← → 切换频比。看两屏如何连接同一组 64 个点。'
];
function choose(attr,v){for(const b of all('[data-'+attr+']'))b.setAttribute('aria-pressed',+b.dataset[attr]===v)}
function wipe(){
  const x=+slider.value;
  mix.drawImage(rtl,0,0);
  if(x)mix.drawImage(canvas,0,0,x,H,0,0,x,H);
  el('#line').style.left=(100*x/W)+'%';
}
slider.oninput=wipe;
function mode(v){
  view=v;choose('view',v);
  el('.left').hidden=el('.right').hidden=v===1;
  el('.wipe').hidden=v!==1;rtl.hidden=v===2;delta.hidden=v!==2;
  el('#rname').textContent=v===2?'像素差异':'Verilog PPU';
  el('#rmeta').textContent=v===2?'暗 ≤ 8  ·  蓝 → 橙 → 黄':'V3 · RGB565';
  el('#description').textContent=v===1?'拖动白线。左侧是原版 JS，右侧是 Verilog 像素流。':v===2?'按 RGB 三通道中最大的差值着色，越亮表示差异越大。':descriptions[cart];
  el('#tip').textContent=v===1?'左右拖动分界线 · 空格暂停':'移入画面放大取色 · 空格暂停';
  hideSample();if(v===1)wipe();if(v===2)heat.putImageData(map,0,0);
}
function render(){
  video.latch(cart,ram);
  original=j.getImageData(0,0,W,H).data;
  const p=pic.data,q=map.data;
  let sum=0,total=0;
  for(let k=0,i=0;k<N;k++,i+=4){
    const v=pix[k],r=v>>>11,g=(v>>>5)&63,b=v&31;
    p[i]=(r<<3)|(r>>>2);p[i+1]=(g<<2)|(g>>>4);p[i+2]=(b<<3)|(b>>>2);p[i+3]=255;
    const dr=Math.abs(p[i]-original[i]),dg=Math.abs(p[i+1]-original[i+1]),db=Math.abs(p[i+2]-original[i+2]);
    const d=Math.max(dr,dg,db);
    sum+=dr+dg+db;total+=+(d>8);
    const c=d<=8?0x101725:d<=20?0x2e457a:d<=40?0x567bcc:d<=75?0xc35e67:d<=128?0xff9154:0xffeb89;
    q[i]=c>>>16;q[i+1]=(c>>>8)&255;q[i+2]=c&255;q[i+3]=255;
  }
  h.putImageData(pic,0,0);
  if(view===1)wipe();if(view===2)heat.putImageData(map,0,0);
  el('#mae').textContent=(sum/(N*3)).toFixed(2);
  el('#diff').textContent=(100*total/N).toFixed(1)+'%';
  el('#fno').textContent='帧 '+String(m[12]).padStart(5,'0');
  if(spot)sample();
}
function advance(limit=4096){
  const rc=chip.advance(held|tap,+auto,limit);
  if(rc<0||(limit>1&&!rc))throw Error('电路没有正常输出一帧，状态码 '+rc);
  if(rc){tap=0;render()}
  return rc;
}
function setPlaying(p){
  playing=p;nextAt=0;el('#machine').classList.toggle('stopped',!p);
  el('#play span').textContent=p?'暂停':'继续';
  el('#play path').setAttribute('d',p?'M7 5v14M17 5v14':'M7 5l11 7-11 7z');
}
function buttons(){
  el('#auto').setAttribute('aria-pressed',auto);
  el('#auto span').textContent=auto?['自动驾驶','自动对打','自动变频'][cart]:'恢复自动';
  all('.arrow').forEach((a,i)=>a.classList.toggle('held',!!(held&(1<<i))));
}
function boot(id){
  cart=id;choose('cart',id);auto=true;held=tap=0;nextAt=0;
  chip.boot(cart);video.clear();buttons();
  el('.controls').classList.toggle('vertical',cart===1);
  all('.arrow').forEach((b,i)=>b.setAttribute('aria-label',(cart===1?['向上','向下']:['向左','向右'])[i]));
  mode(view);advance();
}
function loop(t){
  if(playing&&!el('dialog[open]')&&t>=nextAt-.5){
    const interval=1000/24/rate;
    nextAt=Math.max(nextAt+interval,t+interval*.45);
    advance();
  }
  requestAnimationFrame(loop);
}
function directional(mask,on){
  if(on){
    if(held&mask)return;
    auto=false;held|=mask;tap|=mask;
    if(!playing)advance();
  }else held&=~mask;
  buttons();
}
all('[data-cart]').forEach(b=>b.onclick=()=>boot(+b.dataset.cart));
all('[data-view]').forEach(b=>b.onclick=()=>mode(+b.dataset.view));
all('[data-rate]').forEach(b=>b.onclick=()=>{rate=+b.dataset.rate;choose('rate',rate);nextAt=0});
el('#play').onclick=()=>setPlaying(!playing);
el('#next').onclick=()=>{setPlaying(false);advance()};
el('#restart').onclick=()=>boot(cart);
el('#auto').onclick=()=>{auto=!auto;held=tap=0;buttons()};
all('.arrow').forEach((b,i)=>{
  b.onpointerdown=e=>{b.setPointerCapture(e.pointerId);directional(1<<i,true)};
  b.onlostpointercapture=b.onpointerup=b.onpointercancel=()=>directional(1<<i,false);
  b.onclick=e=>{if(!e.detail){directional(1<<i,true);directional(1<<i,false)}};
});
const binds={ArrowLeft:1,ArrowRight:2,ArrowUp:1,ArrowDown:2,KeyA:1,KeyD:2,KeyW:1,KeyS:2};
window.onkeydown=e=>{
  if(el('dialog[open]')||e.ctrlKey||e.altKey||e.metaKey)return;
  if(e.code==='Space'){e.preventDefault();if(!e.repeat)setPlaying(!playing)}
  if(binds[e.code]&&!(e.target===slider&&e.code.startsWith('Arrow'))){e.preventDefault();if(!e.repeat)directional(binds[e.code],true)}
};
window.onkeyup=e=>{if(binds[e.code])directional(binds[e.code],false)};
window.onblur=()=>{held=tap=0;buttons()};
function hideSample(){spot=null;el('#sample').hidden=true}
function sample(){
  const [x,y]=spot,idx=(y*W+x)*4;
  el('#xy').textContent=x+', '+y;
  [canvas,rtl].forEach((c,n)=>{
    const g=el('#mag'+n).getContext('2d'),p=n?pic.data:original;
    g.imageSmoothingEnabled=false;g.fillStyle='#000';g.fillRect(0,0,96,64);g.drawImage(c,x-6,y-4,12,8,0,0,96,64);
    g.strokeStyle='#fff';g.strokeRect(47.5,31.5,9,9);g.strokeStyle='#151b1c';g.strokeRect(46.5,30.5,11,11);
    el('#val'+n).textContent='#'+hex(p[idx])+hex(p[idx+1])+hex(p[idx+2]);
  });
}
for(const c of [canvas,rtl,delta]){
  c.onpointermove=e=>{
    const r=c.getBoundingClientRect(),s=el('#sample');
    spot=[Math.min(W-1,Math.max(0,Math.floor((e.clientX-r.left)*W/r.width))),Math.min(H-1,Math.max(0,Math.floor((e.clientY-r.top)*H/r.height)))];
    const top=e.clientY>el('.rack').getBoundingClientRect().top+el('.rack').offsetHeight*.55;
    s.style.top=top?'40px':'auto';s.style.bottom=top?'auto':'50px';s.hidden=false;sample();
  };
  c.onpointerleave=hideSample;
}
function scope(){
  const list=[['指令计数',m[0]],['PC · 操作','$'+hex(m[1])+' '+ASM[cart][m[1]]],['机器码','0x'+hex(m[2],4)],['帧号',m[12]],
   ['A / X',hex(m[3])+' / '+hex(m[4])],['Z / C',m[5]+' / '+m[6]],['地址','$'+hex(m[7])],['读入 / 写出',hex(m[8])+' / '+hex(m[9])],
   ['WE / SHOW',m[10]+' / '+m[11]],['上帧 PPU 周期',m[13]],['有效像素',m[14]],['累计时钟',m[18]]];
  el('#signals').replaceChildren(...list.map(([k,v])=>{
    const a=document.createElement('span'),b=document.createElement('b');b.textContent=v;a.append(k,b);return a;
  }));
  let html='<span></span>';
  for(let n=0;n<16;n++)html+='<span class="col">+'+hex(n,1)+'</span>';
  for(let n=0;n<256;n++){
    if(n%16===0)html+='<span class="row">'+hex(n)+'</span>';
    html+='<span title="$'+hex(n)+' = '+ram[n]+'" class="'+(m[17]&&n===m[15]?'last':ram[n]?'':'off')+'">'+hex(ram[n])+'</span>';
  }
  el('#memory').innerHTML=html;
  el('#lastwrite').textContent=m[17]?'#'+m[17]+'　$'+hex(m[15])+' ← '+hex(m[16]):'尚未写入';
}
el('#bus').onclick=()=>{scope();el('#scope').showModal()};
el('#step').onclick=()=>{setPlaying(false);advance(1);scope()};
el('#stepframe').onclick=()=>{setPlaying(false);advance();scope()};
const menu=el('#unit');
for(const name of Object.keys(archiveFiles))menu.add(new Option(name,name));
menu.onchange=()=>{el('#source').textContent=archiveFiles[menu.value];el('#source').scrollTop=0};
el('#files').onclick=()=>{menu.onchange();el('#archive').showModal()};
el('#download').onclick=()=>{
  const a=document.createElement('a'),url=URL.createObjectURL(new Blob([archiveFiles[menu.value]],{type:'text/plain;charset=utf-8'}));
  a.href=url;a.download=menu.value;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
all('[data-close]').forEach(b=>b.onclick=()=>b.closest('dialog').close());
all('dialog').forEach(d=>{d.onclose=()=>{nextAt=0};d.onclick=e=>{
  if(e.target!==d)return;
  const box=d.getBoundingClientRect();
  if(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom)d.close();
}});
choose('rate',rate);setPlaying(true);boot(0);requestAnimationFrame(loop);
