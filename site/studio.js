const shaderLab=$('#shaderLab'),sampleView=surface($('#sampleView')),source6=$('#source6');
const shadeStats=new Uint32Array(buf,chip.v6_lab(),32);
const shadeRGB=new Uint16Array(buf,chip.v6_preview(),61440);
const unlit=new Uint16Array(buf,chip.v6_before(),61440);
let compiled,px6=148,py6=116,viewRaw=false,compiledText='';
function blit565(surface,words){
  for(let i=0;i<words.length;i++)surface.p[i]=table[words[i]];
  surface.blit();
}
function showTap(){
  if(!compiled)return;
  const regs=new Uint32Array(buf,chip.inspect_pixel(px6,py6),21);
  const colors=i=>'<span class="register"><i style="background:#'+hex(regs[i],6)+'"></i>'+hex(regs[i],6)+'</span>';
  let rows='<div class="regRow regLegend"><span>位置</span><span>指令</span><span>机器码</span><span>A</span><span>B</span></div>';
  ['输入',...compiled.lines].forEach((line,i)=>{
    rows+='<div class="regRow"><span>'+(i?String(i).padStart(2,'0'):'—')+'</span><span>'+line+'</span><span>'+
      (i?hex(compiled.words[i-1],8):'—')+'</span>'+colors(i*2)+colors(i*2+1)+'</div>';
  });
  $('#opRows').innerHTML=rows;
  text('#coords','x '+px6+'　y '+py6+'　·　'+(regs[19]?'前景':'背景'));
  text('#result565','T '+regs[20]+'　·　输出 0x'+hex(regs[18],4)+'　RGB565');
  $('#samplePos').style.left=(px6+.5)/3.2+'%';
  $('#samplePos').style.top=(py6+.5)/1.92+'%';
}
function previewFrame(){
  $('#rawSwitch').setAttribute('aria-pressed',String(viewRaw));
  text('#rawSwitch',viewRaw?'返回预览':'查看着色前');
  blit565(sampleView,viewRaw?unlit:shadeRGB);
}
function chooseLook(s){
  for(const b of all('[data-look]'))b.setAttribute('aria-pressed',String(ShaderISA.presets.find(p=>p[0]===b.dataset.look)[2]===s));
}
function compile6(){
  const s=source6.value;
  try{
    const p=ShaderISA.compile(s);
    upload.fill(0);upload.set(p.words);
    const rc=chip.preview_shader(p.words.length);
    if(rc)throw Error('RTL '+rc);
    compiledText=s;compiled=p;
    const n=p.words.length;
    text('#slotCount',n+' / 8　·　'+(n>4?'双遍':'单遍'));
    text('#compileLog',fmt(shadeStats[0])+' 拍 · '+(m[0]===6?shadeStats[15]+' 个三角形':(m[17]/shadeStats[0]).toFixed(2)+'× V5 渲染速度'));
    $('#compileLog').classList.remove('err');
    $('#saveLook').disabled=$('#useLook').disabled=false;
    viewRaw=false;chooseLook(s);previewFrame();showTap();
    return true;
  }catch(e){
    text('#compileLog',e.message);$('#compileLog').classList.add('err');
    $('#saveLook').disabled=$('#useLook').disabled=true;
    return false;
  }
}
for(const [key,label,code] of ShaderISA.presets){
  const b=document.createElement('button');b.textContent=label;b.dataset.look=key;
  b.onclick=()=>{source6.value=code;compile6()};
  $('#looks').append(b);
}
function saveText(name,content){
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'}));a.download=name;
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
}
$('#saveLook').onclick=()=>{
  if(source6.value!==compiledText&&!compile6())return;
  const code=compiled.lines.map((line,i)=>line.padEnd(30)+' ; '+hex(compiled.words[i],8));
  const header='; Bitfox 8 / V6   |   '+code.length+' words   |   AXI 40003000, length 40003020';
  saveText('Bitfox8-V6-shader.asm',[header,...code,''].join('\n'));
};
$('#compileLook').onclick=compile6;
$('#rawSwitch').onclick=()=>{viewRaw=!viewRaw;previewFrame()};
source6.oninput=()=>{
  $('#saveLook').disabled=$('#useLook').disabled=true;text('#compileLog','已修改 · Ctrl + Enter 编译预览');
  $('#compileLog').classList.remove('err');chooseLook(source6.value);
};
source6.onkeydown=e=>{
  if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();compile6()}
};
const sample=$('.sample');
sample.onpointerdown=e=>{
  const r=sample.getBoundingClientRect();
  px6=Math.min(319,Math.max(0,Math.floor((e.clientX-r.left)*320/r.width)));
  py6=Math.min(191,Math.max(0,Math.floor((e.clientY-r.top)*192/r.height)));
  sample.focus({preventScroll:true});showTap();
};
sample.onkeydown=e=>{
  if(!e.key.startsWith('Arrow'))return;e.preventDefault();
  px6=Math.max(0,Math.min(319,px6+(e.key==='ArrowRight')-(e.key==='ArrowLeft')));
  py6=Math.max(0,Math.min(191,py6+(e.key==='ArrowDown')-(e.key==='ArrowUp')));showTap();
};
$('#useLook').onclick=()=>{
  if(source6.value!==compiledText&&!compile6())return;
  const preset=ShaderISA.presets.find(p=>p[2]===compiledText);
  const rc=chip.set_shader(compiled.words.length);
  if(rc)throw Error('AXI write '+rc);
  currentLook=preset||['custom','自定义',compiledText];
  if(paths.value==='p5')paths.value='56';
  if(mode==='ppu')mode='pair';
  shaderLab.close();
  if(!m[16]){
    if(m[4])advanceOne();else step();
  }else text('#lookName','下局生效');
  last=performance.now();
};
$('#openShader').onclick=()=>{
  if(m[0]===3)return;
  clearKeys();$('#openShader').blur();
  source6.value=currentLook[2];shaderLab.showModal();compile6();shaderLab.scrollTop=0;
};
if(query.get('lab')==='shader'&&m[0]!==3&&!$('dialog[open]'))$('#openShader').click();
