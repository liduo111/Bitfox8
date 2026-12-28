// Observe target completions. The lab runs the same synthesized SoC in
// a separate instance so a bad address never changes the player's game.
const fabric=$('#fabric'),busCanvas=$('#busChart');
let lab,busRows=[],busIndex=0,busTotal=0,busMode='game';
const busNames=['CPU','DMA','HOST'],busCodes=['OKAY','EXOKAY','SLVERR','DECERR'];
function busTarget(a){
  if(a<=0x3bc)return 'RAM '+hex(a/4);
  if(a>=0x10000000&&a<0x10001000)return '共享 SRAM';
  if(a>=0x40000000&&a<0x40000028)return ['KEY','AUTO','SIN','BANK','PREF','EVENT','LAST','DRAW','SHOW','PTR'][(a&255)/4];
  if(a>=0x40001000&&a<=0x40001010)return ['DMA 源','DMA 目标','DMA 字数','DMA 控制','DMA 进度'][(a&255)/4];
  if(a>=0x40002000&&a<0x40003000)return '状态寄存器';
  if(a>=0x40003000&&a<0x40003020)return '着色指令 '+((a&31)/4);
  if(a>=0x40003020&&a<=0x40003038)return ['提交长度','渲染时钟','前景写入','GPU 标识','顶点字','模型指针','相机'][(a-0x40003020)/4];
  if(a>=0x40004000&&a<=0x4000402c)return ['程序状态','开始装载','指令字','校验提交','程序选择','装载控制','PC / 错误','容量','指令数','CPU 周期','私有访问','等待周期'][(a-0x40004000)/4];
  return '未映射';
}
function experiment(mode){
  if(!lab)lab=new WebAssembly.Instance(model).exports;
  const s=new Uint32Array(lab.memory.buffer,lab.state(),32);
  lab.power();
  const mem=0x10000000,dma=0x40001000,sys=0x40002000;
  const io=(a,v,expect=0)=>{
    if(lab.access_word(a,v,15,+(v!==undefined))!==expect)throw Error('AXI response '+hex(a,8));
    return s[30];
  };
  if(mode==='program'){
    const img=activeImage||BFProgram.image(Fox.compile(files['ridge.fox']).words);
    const result=BFProgram.attach(lab).load(img);
    return '独立实验 · HOST 写入 '+img.words.length+' 个指令字，核对长度和 CRC $'+hex(img.crc,4)+
      ' 后切换程序槽。装载共 '+result.clocks+' 拍，包含 '+result.reads+' 次回读。';
  }
  if(mode==='shader'){
    const look=currentLook[0]==='identity'?ShaderISA.presets[1]:currentLook;
    const gpu=0x40003000,words=ShaderISA.compile(look[2]).words;
    if(io(gpu+44)!==0x06080408)throw Error('V6 device');
    words.forEach((word,i)=>io(gpu+i*4,word));
    io(gpu+32,words.length);
    if(io(gpu+32)!==words.length)throw Error('program length');
    words.forEach((word,i)=>{if(io(gpu+i*4)!==word)throw Error('program readback')});
    return '独立实验 · HOST 读取 V6 标识，再写入「'+look[1]+'」的 '+words.length+' 条机器码。写 40003020 一次提交，下次 SHOW 生效。长度及暂存区读回一致。';
  }
  if(mode==='fault'){
    io(sys,1,2);io(0x80000000,undefined,3);io(mem+1,undefined,2);
    if(io(sys+16)!==3||io(sys)!==0x42463835)throw Error('fault recovery');
    return '独立实验 · 写只读寄存器和非对齐读取返回 SLVERR，访问空地址返回 DECERR。随后读回 3 次错误和芯片标识，确认总线恢复。';
  }
  const words=[0x10203040,0xabcdefff,0xa5a55a5a,0x42463835,0xdeadbeef,0x12345678,0x01020408,0xfedcba98];
  words.forEach((v,i)=>{io(mem+i*4,v);io(mem+64+i*4,0)});
  io(dma,mem);io(dma+4,mem+64);io(dma+8,words.length);
  lab.begin_trace();
  io(dma+12,1);
  let status;
  for(let i=0;i<64;i++){status=io(dma+12);if(!(status&1))break;}
  if(status!==2||!s[31])throw Error('DMA completion');
  words.forEach((v,i)=>{if(io(mem+64+i*4)!==v)throw Error('DMA readback')});
  io(dma+12,2);
  if(s[31])throw Error('DMA interrupt');
  return '独立实验 · DMA 将 32 字节从 10000000 搬到 10000040。HOST 同时轮询，逐字读回 8/8 一致，已清除中断。记录从启动命令开始。';
}
function busPlot(){
  const w=busCanvas.width=Math.max(1,Math.round(busCanvas.clientWidth*2)),h=busCanvas.height=156;
  const c=busCanvas.getContext('2d');
  c.fillStyle='#304348';
  for(let j=0;j<3;j++)c.fillRect(0,25+j*52,w,2);
  for(let j=0;j<=8;j++)c.fillRect(Math.round((w-2)*j/8),0,2,h);
  const time=t=>Math.round((t/busTotal)*(w-6));
  for(const r of busRows){
    c.fillStyle=r.err?'#ff776b':r.write?'#ffc574':'#7ee8c7';
    c.fillRect(time(r.t),r.id*52+10,Math.min(13,Math.max(3,w/busTotal)),32);
  }
  const row=busRows[busIndex];
  c.fillStyle='#ffffffb5';c.fillRect(time(row.t)+1,0,2,h);
  c.strokeStyle='#fff';c.lineWidth=3;c.strokeRect(time(row.t)-5,row.id*52+4,15,44);
}
function busSelect(i){
  const list=$('#busRows'),r=busRows[i];
  if(!r)return;
  if(list.children[busIndex])list.children[busIndex].classList.remove('picked');
  busIndex=i;
  const line=list.children[i];line.classList.add('picked');
  list.scrollTop=line.offsetTop-list.clientHeight/2+line.offsetHeight/2;
  $('#busPrev').disabled=i===0;$('#busNext').disabled=i===busRows.length-1;
  text('#busDetail',(i+1)+' / '+busRows.length+'　'+busTarget(r.a)+' · '+busCodes[r.err]+
    (r.write?' · WSTRB '+r.strobe.toString(2).padStart(4,'0'):'')+' · 目标等待 '+r.wait+' 拍');
  busPlot();
}
function busView(mode){
  busMode=mode;
  for(const b of all('[data-bus]'))b.setAttribute('aria-pressed',b.dataset.bus===mode);
  const play=mode==='game',src=play?chip:lab;
  const story=play?game[m[0]]+' · 第 '+m[14]+' 帧。CPU 等待总线 '+m[28]+' 拍。最后一笔 SHOW 通知绘图电路开始工作。像素走独立通路。':experiment(mode);
  const device=play?src:lab,s=new Uint32Array(device.memory.buffer,device.state(),32);
  busTotal=s[23];
  const raw=new Uint32Array(device.memory.buffer,device.bus_log(),4*s[27]);
  busRows=Array.from({length:s[27]},(_,i)=>{
    const [t,a,v,b]=raw.subarray(i*4,i*4+4);
    return {t,a,v,id:b&3,write:(b>>2)&1,err:(b>>3)&3,strobe:(b>>5)&15,wait:b>>9};
  });
  text('#busStory',story+(s[29]?'（仅前 4096 笔）':''));
  $('#busStats').innerHTML=['总时钟','完成访问','读取','写入','错误'].map((n,i)=>
    '<div>'+n+'<strong>'+[busTotal,s[24]+s[25],s[24],s[25],s[26]][i]+'</strong></div>').join('');
  $('.bTicks').innerHTML=[0,1,2,3,4].map(i=>'<span>'+Math.round(i*busTotal/4)+'</span>').join('');
  $('#busRows').innerHTML=busRows.map(r=>'<button class="bRow '+(r.err?'bad':r.write?'bw':'br')+'">'+
    [r.t,busNames[r.id],r.write?'写':'读',hex(r.a,8),hex(r.v,8),busTarget(r.a),busCodes[r.err]].map(n=>'<span>'+n+'</span>').join('')+'</button>').join('');
  busSelect(play?busRows.length-1:mode==='program'?busRows.findIndex(r=>r.a===0x4000400c&&r.write):mode==='shader'?busRows.findIndex(r=>r.a===0x40003020&&r.write):mode==='dma'?busRows.findIndex(r=>r.id===1&&r.write):1);
}
$('#busRows').onclick=e=>{
  const node=e.target.closest('button');
  if(node)busSelect([...node.parentElement.children].indexOf(node));
};
$('#busPrev').onclick=()=>busSelect(busIndex-1);
$('#busNext').onclick=()=>busSelect(busIndex+1);
busCanvas.onclick=e=>{
  const x=(e.clientX-busCanvas.getBoundingClientRect().left)/busCanvas.clientWidth*busTotal;
  const dist=i=>Math.abs(busRows[i].t-x);
  busSelect(busRows.reduce((j,_,i)=>dist(i)<dist(j)?i:j,0));
};
$('#busSave').onclick=()=>{
  const csv=['cycle,initiator,operation,address,data,wstrb,response,target_wait',...busRows.map(r=>
    [r.t,busNames[r.id],r.write?'W':'R','0x'+hex(r.a,8),'0x'+hex(r.v,8),'0x'+hex(r.strobe,1),busCodes[r.err],r.wait].join(','))];
  const link=document.createElement('a');
  link.download='bitfox8-'+busMode+'.csv';
  link.href=URL.createObjectURL(new Blob([csv.join('\r\n')],{type:'text/csv'}));
  link.click();setTimeout(()=>URL.revokeObjectURL(link.href),1000);
};
for(const b of all('[data-bus]'))b.onclick=()=>busView(b.dataset.bus);
$('#bus').onclick=()=>{clearKeys();$('#bus').blur();fabric.showModal();busView('game')};
window.addEventListener('resize',()=>{if(fabric.open)busPlot()});
const startBus=query.get('bus');
if(['game','shader','dma','fault','program'].includes(startBus)){$('#bus').click();if(startBus!=='game')busView(startBus)}
