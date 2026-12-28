// The lab drives a separate SoC. All geometry, depth and color work is in
// bf_geometry6, bf_raster8 and bf_shader8. JS only sends model packets,
// changes the camera and displays the RGB565 output.
const geo=$('#meshLab'),view3=$('#geoView'),surface3=surface(view3);
const yaw=$('#yaw'),pitch=$('#pitch'),zoom=$('#zoom'),material=$('#meshProgram');
let orbitFrame=0,geoChip,geoStats,geoRGB,pose=MESHES[0],spinning=false,matMode='lit',stamp3=0,geoDirty=false;
const angle=v=>((v+128)&255)-128;
function draw3(){
  if(!geo.open)return;
  const flags=0x80000000|($('#depthTest').checked?0:0x40000000)|
    (matMode==='z'?0x20000000:matMode==='raw'?0x08000000:0);
  const camera=flags|((+pitch.value&255)<<16)|((+yaw.value&255)<<8)|+zoom.value;
  const rc=geoChip.mesh_frame(camera,stamp3++);
  if(rc!==0)throw Error('3D '+rc);
  blit565(surface3,geoRGB);
  const f=geoStats,parts=[['绘制时钟',fmt(f[0])],['三角形',f[15]+' / '+pose.words.length/4],
      ['像素写入',fmt(f[1])],['深度剔除',fmt(f[14])]];
  $('#meshMeters').innerHTML=parts.map(p=>'<div>'+p[0]+'<b>'+p[1]+'</b></div>').join('');
  $('#passRate').style.width=100*f[1]/Math.max(1,f[1]+f[14])+'%';
  text('#yawValue',Math.round(+yaw.value*360/256)+'°');
  text('#pitchValue',Math.round(+pitch.value*360/256)+'°');
  text('#zoomValue',Math.round(+zoom.value*100/255)+'%');
}
function refresh3(){
  if(geoDirty||spinning)return;
  geoDirty=true;
  requestAnimationFrame(()=>{geoDirty=false;if(!spinning)draw3()});
}
function write3(offset,v){
  if(geoChip.access_word(0x40003000+offset,v,15,1)!==0)throw Error('AXI mesh '+offset);
}
function pushMesh(){
  write3(56,0);write3(52,2);
  const reversed=$('#reverse').checked;
  const a=pose.words;
  for(let i=0;i<a.length;i+=4){
    const base=reversed?a.length-i-4:i;
    for(let j=0;j<4;j++){write3(48,a[base+j]);write3(52,1)}
  }
}
function setOrbit(on){
  if(on===spinning)return;
  cancelAnimationFrame(orbitFrame);
  spinning=on;
  $('#orbit').setAttribute('aria-pressed',String(on));
  text('#orbit',on?'Ⅱ 停止旋转':'▶ 自动旋转');
  if(on){
    let last=performance.now();
    const frame=t=>{
      if(!geo.open||!spinning)return;
      if(t-last>=60&&!document.hidden){
        yaw.value=angle(+yaw.value+Math.min(4,Math.max(1,Math.round((t-last)*0.021))));
        last=t;draw3();
      }
      orbitFrame=requestAnimationFrame(frame);
    };
    orbitFrame=requestAnimationFrame(frame);
  }
}
function poseHome(){
  yaw.value=pose.yaw;pitch.value=pose.pitch;zoom.value=pose.scale;
}
function changeModel(item){
  setOrbit(false);pose=item;poseHome();
  $('#reverse').checked=false;$('#depthTest').checked=true;
  for(const b of all('[data-model]'))b.setAttribute('aria-pressed',String(b.dataset.model===item.id));
  $('#meshNote').classList.remove('err');
  text('#meshNote',item.id==='local'?'已在本地打包 '+item.words.length/4+' 个三角形，跳过 '+item.omitted+' 个量化后退化的面。源文件不会上传。':item.id==='cross'?'保持初始视角，切换「反转三角形提交顺序」。开启深度测试时遮挡关系保持不变，关闭后再试一次。':
      '顶点经 AXI4-Lite 送入独立芯片模型。GPU 计算旋转、透视和逐像素深度。三角形计数只包含投影后有效的面。');
  pushMesh();draw3();
}
function shadeMesh(){
  const source=material.value==='custom'?currentLook[2]:ShaderISA.presets[material.selectedIndex][2];
  const words=ShaderISA.compile(source).words;
  const reg=new Uint32Array(geoChip.memory.buffer,geoChip.v6_program(),8);
  reg.fill(0);reg.set(words);
  if(geoChip.set_shader(words.length)!==0)throw Error('AXI material');
}
for(const item of MESHES){
  const b=document.createElement('button');b.dataset.model=item.id;b.textContent=item.name;b.onclick=()=>changeModel(item);
  $('#meshes').append(b);
}
for(const p of ShaderISA.presets)material.add(new Option(p[1],p[0]));
const objFile=$('#objFile');
$('#importMesh').onclick=()=>{setOrbit(false);objFile.click()};
$('#meshData').onclick=()=>saveText('Bitfox8-'+pose.id+'.mem',pose.words.map(v=>hex(v,8)).join('\n')+'\n');
objFile.onchange=async()=>{
  const file=objFile.files[0];objFile.value='';
  if(!file)return;
  try{
    if(file.size>1048576)throw Error('模型文件不能超过 1 MiB');
    const model=meshFromOBJ(await file.text());
    if(!geo.open)return;
    let btn=$('[data-model=local]');
    if(!btn){
      btn=document.createElement('button');btn.dataset.model='local';btn.textContent=model.name;
      $('#meshes').append(btn);
    }
    btn.onclick=()=>changeModel(model);
    changeModel(model);
  }catch(e){
    $('#meshNote').classList.add('err');text('#meshNote',e.message);
    $('#meshNote').scrollIntoView({block:'nearest'});
  }
};
function materialMode(kind){
  matMode=kind;
  for(const el of all('[data-mat]'))el.setAttribute('aria-pressed',String(el.dataset.mat===kind));
  material.disabled=kind==='z';
  if(kind==='z')material.selectedIndex=0;
  shadeMesh();
}
for(const b of all('[data-mat]'))b.onclick=()=>{materialMode(b.dataset.mat);draw3()};
material.onchange=()=>{shadeMesh();draw3()};
$('#depthTest').onchange=draw3;
$('#reverse').onchange=()=>{pushMesh();draw3()};
$('#orbit').onclick=()=>setOrbit(!spinning);
$('#homePose').onclick=()=>{setOrbit(false);poseHome();draw3()};
for(const ctrl of [yaw,pitch,zoom])ctrl.oninput=()=>{setOrbit(false);refresh3()};
let drag3;
view3.onpointerdown=e=>{
  setOrbit(false);view3.setPointerCapture(e.pointerId);
  drag3=[e.clientX,e.clientY,+yaw.value,+pitch.value];view3.focus({preventScroll:true});
};
view3.onpointermove=e=>{
  if(!drag3||!view3.hasPointerCapture(e.pointerId))return;
  const d=260/view3.clientWidth;
  yaw.value=angle(drag3[2]+Math.round((e.clientX-drag3[0])*d));
  pitch.value=drag3[3]+Math.round((e.clientY-drag3[1])*d);refresh3();
};
view3.onlostpointercapture=()=>drag3=null;
view3.onkeydown=e=>{
  if(!e.key.startsWith('Arrow'))return;
  e.preventDefault();setOrbit(false);
  yaw.value=angle(+yaw.value+2*((e.key==='ArrowRight')-(e.key==='ArrowLeft')));
  pitch.value=+pitch.value+2*((e.key==='ArrowDown')-(e.key==='ArrowUp'));refresh3();
};
$('#saveMesh').onclick=()=>{
  const link=document.createElement('a');link.download='Bitfox8-'+pose.id+'.png';
  link.href=view3.toDataURL('image/png');link.click();
};
geo.addEventListener('close',()=>setOrbit(false));
$('#openMesh').onclick=()=>{
  clearKeys();$('#openMesh').blur();
  if(!geoChip){
    geoChip=new WebAssembly.Instance(model).exports;
    geoChip.power();geoStats=new Uint32Array(geoChip.memory.buffer,geoChip.v6_lab(),32);
    geoRGB=new Uint16Array(geoChip.memory.buffer,geoChip.v6_preview(),61440);
  }
  if(material.options.length>ShaderISA.presets.length)material.remove(ShaderISA.presets.length);
  if(currentLook[0]==='custom')material.add(new Option(currentLook[1],currentLook[0]));
  geo.showModal();geo.scrollTop=0;
  material.selectedIndex=0;materialMode('lit');
  changeModel(MESHES.find(p=>p.id===query.get('mesh'))||MESHES[0]);
  if(query.get('spin')==='1')setOrbit(true);
};
if(query.get('lab')==='3d'&&!$('dialog[open]'))$('#openMesh').click();
