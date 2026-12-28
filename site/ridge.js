// Ridgeline cabinet. Only the CPU firmware advances the race. The right
// display receives the actual 640 x 480 V6 scan stream, bars cropped in CSS.
// Host experiment only. The ordinary race makes no network decisions or
// external writes. Launch via the same menu as a physical player and
// restore the user's auto-drive preference when leaving the cartridge.
let pilot=null,pilotSample=null,restoreAuto=false,pilotDecisions=0;
function togglePreset(){
  // Starting at menu row 5, go to settings, toggle AUTO and return to 5.
  for(const k of [2,4,4,8,1])step(k);
}
function resetPilot(){
  pilot=null;pilotSample=null;pilotDecisions=0;restoreAuto=false;
}
function startPilot(){
  clearKeys();onGrid=false;
  if(m[0]===6)step(8);
  if(m[0]!==3||m[1]!==5)throw Error('pilot launch');
  if(m[3]&1){togglePreset();restoreAuto=true}
  pilot=Driver8.attach(chip,INT8_MODEL);
  pilotSample=null;pilotDecisions=0;
  step(4);last=performance.now();
}
function pilotInput(key,level){
  if((key|level)&(1|2|16|32)||key&8){
    pilot=null;pilotSample=null;
  }else if(m[16]){
    if(key&4){pilotDecisions=0;pilotSample=null}
  }else if(!!m[4]===!!(key&4)){
    // Advance only on a real game update (including a resume or N).
    const previous=pilotSample?.level||0;
    pilotSample=pilot.decide(bytes);pilotDecisions++;
    level=pilotSample.level;key|=level&~previous;
  }
  return [key,level];
}
const outputNames=['左转','回正','右转','增压'];
const demand=p=>outputNames[p.turn]+(p.level&16?' ＋ 增压':'');
function inspectPilot(){
  clearKeys();$('#aiPilot').blur();
  const x=pilotSample?.x||Driver8.features(bytes);
  const {hidden,logits}=pilotSample||Driver8.kernel(INT8_MODEL,x);
  const decision=Driver8.action(logits);
  $('#featureCells').innerHTML=['横向位置','前车位置','追近进度','转向速度','车速','弯道','增压余量','碰撞保护']
    .map((label,i)=>'<div>'+label+' <b>'+x[i]+'</b></div>').join('');
  $('#hiddenCells').innerHTML=hidden.map((v,i)=>'<div title="H'+(i+1)+' = '+v+'"><b>'+v+'</b><i style="height:'+100*v/127+'%"></i></div>').join('');
  $('#pilotChoices').innerHTML=logits.map((v,i)=>'<div class="'+(i===decision.turn||i===3&&v>0?'chosen':'')+'">'+outputNames[i]+' <b>'+v+'</b></div>').join('');
  text('#pilotNext',(pilotSample?'上一条按键指令':'当前车况试算')+'　'+demand(decision));
  text('#pilotTrace',pilotSample?'第 '+pilotDecisions+' 次决策　·　输入写入 '+pilotSample.clocks[0]+' 拍，结果读回 '+pilotSample.clocks[1]+' 拍':'每次决策 192 次乘加　·　参数 272 字节');
  text('#pilotDetail','输入是缩放后的有符号整数。转向取前三个分数中的最大值，增压看第四项是否大于零。试驾时，输入和结果经 AXI 接口传入共享 SRAM。电脑代替未来的计算单元读取输入、计算并写回分数。按方向键即可接管，回到菜单时恢复原来的设置。');
  $('#pilotLab').showModal();
}
$('#aiPilot').onclick=inspectPilot;
$('#runPilot').onclick=()=>{$('#pilotLab').close();startPilot()};

let onGrid=false,rateFrames=0,rateAt=0,lastRaceAt=0;
const raceLab=$('#raceLab'),colorLap=surface($('#colorLap')),sliceLap=surface($('#sliceLap'));
const faceBar=$('#stepFace');
$('#rev').innerHTML='<i></i>'.repeat(20);
$('#passed').innerHTML='<i></i>'.repeat(8);
const revLeds=all('#rev i'),rankLeds=all('#passed i');
function displayRace(){
  document.body.dataset.view='gpu';
  $('#seam').hidden=$('#wipe').hidden=true;
  const p=gpuScreen.p;
  for(let i=30720;i<276480;i++)p[i]=table[fastOut[i]];
  gpuScreen.blit();
}
function telemetry(changed){
  const now=performance.now(),done=m[16];
  if(!rateAt||now-lastRaceAt>850||m[4]||done||bytes[12]===1&&bytes[15]===0){
    rateAt=now;rateFrames=0;text('#hostRate','— FPS');
  }else if(changed&&++rateFrames>=10){
    text('#hostRate',(rateFrames*1000/(now-rateAt)).toFixed(1)+' FPS');
    rateAt=now;rateFrames=0;
  }
  lastRaceAt=now;
  const n=bytes[5],auto=!!m[5];
  text('#km',30*bytes[7]);text('#place','P'+(9-n));text('#raceScore',n+' / 8');
  text('#liveChip',onGrid?'READY':done?'FINISH':m[4]?'PAUSE':pilot?'AI · HOST':auto?'AUTO':'MANUAL');
  text('#same',onGrid?'等待发车':done===1?'冠军':done?'挑战失败':m[4]?'暂停':pilot?'主机 AI':auto?'自动驾驶':'手动驾驶');
  text('#raceInfo',done===1?'率先冲线！用时 '+(bytes[15]+bytes[12]/30).toFixed(2)+' 秒。按 A 重玩，R 手动发车。':
    done?'比赛结束。'+(bytes[13]?'未在 40 秒内完成超车。':'车体受损，已退出比赛。'):
    bytes[18]?'已升至第一，冲向终点！':bytes[6]?'发生碰撞！短暂减速，注意护栏和前车。':
    '40 秒内超过 8 辆车。超车补充增压，撞击会损伤车体。');
  text('#aiPilot',pilot?'查看 AI':'AI 试驾');
  if(pilot&&!done)text('#raceInfo',pilotSample?'主机 INT8 · '+demand(pilotSample)+'。已完成 '+pilotDecisions+' 次决策，点击「查看 AI」检查分数。':'主机 INT8 试驾。正在等待第一条按键指令。');
  const cpu=cabinet.cpu();
  text('#commits',cpu.instructions);text('#faces',speed[15]);text('#drawClks',fmt(speed[0]));text('#rejected',fmt(speed[14]));
  text('#fwTag',(cpu.mode===2&&cpu.extended?'AXI · '+hex(activeImage?.crc||0,4):cpu.extended?'FOX · ROM':'ASM · 06')+' / '+currentLook[1]);
  text('#guide',onGrid?'方向键发车':done?'A 重玩 · B 返回':m[4]?'N 单帧 · A 继续':pilot||auto?'方向键接管 · R 手动发车':'空格暂停 · R 重新发车');
  text('#act',onGrid?'发车':done?'重玩':m[4]?'继续':'暂停');
  $('#one').hidden=onGrid||!m[4];
  $('#driveNow').disabled=onGrid;
  for(let i=0;i<20;i++)revLeds[i].classList.toggle('on',i<2*bytes[7]);
  for(let i=0;i<8;i++)rankLeds[i].classList.toggle('on',i<n);
}
function waitOnGrid(){
  // Sample brake once to switch off the CPU's autopilot. Pause via A.
  // The next driver input releases A and supplies the first direction.
  if(m[5])step(32,32);
  onGrid=true;step(4);
  last=performance.now();
}
function manualStart(){
  clearKeys();onGrid=false;
  if(m[0]!==6)return;
  step(8);step(4);
  waitOnGrid();document.activeElement?.blur();
}
$('#driveNow').onclick=manualStart;
$('#startGrid').onclick=()=>{if(onGrid){onGrid=false;step(4);last=performance.now()}};
$('#launchRace').onclick=()=>{
  clearKeys();$('#launchRace').blur();
  if(m[0]!==3||m[2])step(8);
  if(m[0]!==3)return;
  const n=(5+7-m[1])%7;
  for(let i=0;i<Math.min(n,7-n);i++)step(n>3?1:2);
  step(4);last=performance.now();
};
function triXY(i){
  const base=i*5,ext=packets[base+4],sign=v=>v&1024?v-2048:v;
  return [0,1,2].map(j=>{
    const v=packets[base+j+1],high=ext>>(j*4);
    return [sign((v&511)|((high&3)<<9)),sign((v>>9)|((high&12)<<7))];
  });
}
// A wire overlay for inspection only. The two Z views are reruns with
// the depth-display and disable-test flags of the hardware renderer.
function lapBlit(target,src){
  for(let i=0;i<61440;i++)target.p[i]=table[src[i]];
  target.blit();
}
function drawWire(){
  const g=sliceLap.g,number=+faceBar.value;
  g.fillStyle='#0c1720';g.fillRect(0,0,320,192);
  g.lineWidth=.55;g.strokeStyle='#6ed5c78c';
  for(let i=1;i<=number;i++){
    const [a,b,c]=triXY(i);
    g.beginPath();g.moveTo(...a);g.lineTo(...b);g.lineTo(...c);g.closePath();
    if(i===number){g.fillStyle='#fb764b';g.fill();g.strokeStyle='#ffe2a3';g.lineWidth=1.25}
    g.stroke();
  }
  text('#faceId',number+' / '+speed[15]);
  text('#sliceLabel','三角形 '+number+'　·　第 '+fmt(issue6[number])+' 拍');
  text('#sliceText','拖动滑块重放提交顺序。浏览器用 GPU 实际发出的投影坐标连线。当前三个顶点为 '+triXY(number).map(p=>'('+p.join(', ')+')').join('  ')+'。');
}
function viewSlice(kind){
  if(!['wire','depth','order'].includes(kind))kind='depth';
  for(const b of all('[data-slice]'))b.setAttribute('aria-pressed',String(b.dataset.slice===kind));
  $('#triangleTools').hidden=kind!=='wire';
  if(kind==='wire'){drawWire();return}
  const flags=kind==='depth'?1:2;
  if(chip.course_probe(flags)!==0)throw Error('course replay');
  lapBlit(sliceLap,new Uint16Array(buf,chip.v6_preview(),61440));
  text('#sliceLabel',flags===1?'深度　·　近处更亮':'关闭深度测试　·　原色');
  text('#sliceText',flags===1?'同一帧用倒数深度重新绘制。远处车道较暗，近处车身较亮。全景背景不参与深度测试，显示为黑色。':
    '关闭深度测试后，后画的三角形会覆盖先画的表面。观察车尾和路边的遮挡。两种诊断模式都绕过像素着色程序，仪表保留。');
}
function openLayers(kind){
  if(m[0]!==6||$('dialog[open]'))return;
  clearKeys();$('#layers').blur();
  text('#captureId',m[14]);faceBar.max=speed[15];faceBar.value=speed[15];
  lapBlit(colorLap,fastPages.subarray(61440*m[6]));
  text('#captureInfo','本帧由 CPU 执行 '+m[8]+' 条指令，GPU 提交 '+speed[15]+' 个三角形，深度测试剔除 '+fmt(speed[14])+' 个片元。检查时游戏保持冻结。');
  raceLab.showModal();viewSlice(kind);
}
$('#layers').onclick=()=>openLayers('depth');faceBar.oninput=drawWire;
for(const b of all('[data-slice]'))b.onclick=()=>viewSlice(b.dataset.slice);

// Opt-in audio output. The WASM voice is the same sample-clocked
// bf_motor6 used by bitfox_system. Web Audio queues its signed PCM.
const soundKey=$('#motor'),scope=$('#motorTrace').getContext('2d');
let speaker=null,soundOn=false,soundNext=0,amp=null;
function waveForm(data){
  const {width:w,height:h}=scope.canvas;
  scope.clearRect(0,0,w,h);scope.strokeStyle=data?'#87ffd1':'#66777c';scope.lineWidth=1.7;
  scope.beginPath();
  for(let x=0;x<w;x++){
    const y=h/2-(data?data[(x*data.length/w)|0]*h/30000:0);
    if(!x)scope.moveTo(0,y);else scope.lineTo(x,y);
  }
  scope.stroke();
}
function pumpSound(){
  if(!speaker||!soundOn)return;
  const t=speaker.currentTime;
  if(m[0]!==6||m[4]||m[16]||document.hidden||$('dialog[open]')){
    if(soundNext){amp.gain.setTargetAtTime(0,t,.012);soundNext=0;waveForm(null)}
    return;
  }
  if(!soundNext){amp.gain.setTargetAtTime(.52,t,.01);soundNext=t+.012}
  if(soundNext-t>.055)return;
  soundNext=Math.max(soundNext,t+.003);
  const count=Math.min(3600,Math.max(800,Math.round((t+.11-soundNext)*24000)));
  const data=new Int16Array(buf,chip.motor_pcm(count),count);
  const buffer=speaker.createBuffer(1,count,24000),channel=buffer.getChannelData(0);
  for(let i=0;i<count;i++)channel[i]=data[i]/32768;
  const node=speaker.createBufferSource();node.buffer=buffer;node.connect(amp);node.start(soundNext);
  soundNext+=buffer.duration;
  waveForm(data.subarray(0,512));
}
waveForm(null);
soundKey.onclick=async()=>{
  soundKey.blur();
  try{
    if(!speaker){
      speaker=new AudioContext();amp=speaker.createGain();amp.gain.value=0;amp.connect(speaker.destination);
    }
    if(speaker.state==='suspended')await speaker.resume();
    soundOn=!soundOn;
    if(!soundOn){amp.gain.setTargetAtTime(0,speaker.currentTime,.008);soundNext=0;waveForm(null)}
    soundKey.setAttribute('aria-pressed',String(soundOn));
    text('#soundText','引擎声 · '+(soundOn?'开':'关'));pumpSound();
  }catch{
    soundOn=false;soundKey.disabled=true;text('#soundText','声音不可用');
  }
};
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearKeys();pumpSound()});
