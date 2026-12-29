// Fox 2.0 offline compiler and B32 hardware debugger.
const Fox2Lab=(()=>{
  const box=$('#fox2Lab'),el=id=>$('#x'+id),set=(id,v)=>text('#x'+id,v);
  const fmt=n=>Number(n).toLocaleString('en-US').replace('-','−');
  const node=(tag,msg='',cls='')=>{
    const e=document.createElement(tag);e.textContent=msg;if(cls)e.className=cls;return e;
  };
  const hex=n=>B32.hex(n,4);
  const con=surface(el('Screen')),picker=el('Example'),modes=el('Mode');
  const defaults={dispatch:files['dispatch.fox2'],tiles:files['tiles.fox2'],ridge:files['ridge.fox2'],matrix:files['matrix.fox2'],
    heap:files['heap.fox2'],buffers:files['buffers.fox2'],signal:files['signal.fox2'],digits:files['digits.fox2'],
    dot:files['dot.fox2'],stack:files['stack.fox2'],blank:'i32 result @ 0;\n\nvoid main() {\n    result = 10 + 5;\n}\n'};
  const originals=new Map(),drafts=new Map(),fileNames=new Map();
  const isHand=m=>['hand','handScalar','tuned'].includes(m);
  const pair=name=>name==='ridge'||name==='matrix';
  const mobile=()=>matchMedia('(max-width:880px)').matches;
  let selected='ridge',mode='fast',page='live',which='source',fileKey='',fileASM=false;
  let unit=null,d=null,state=null,profile=null,dirty=true,active=false,init=false;
  let breakAt=-1,atBreak=false,frames=0,prev=0,frameCost=0,codeLines=[];
  let timer=0,lastTick=0,stallBudget=0,importToken=0,oldRegs=new Uint32Array(16);
  let signed=true,addr=0,importName='',importASM=false;
  const edit=fox2Editor(changed,row=>safely(()=>breakRow(row)));
  const views=fox2Views({el,set,node,fmt,download,choose:(name,m)=>safely(()=>select(name,m))});
  const runtime=fox2RuntimeUI({el,set,node,fmt,metrics:views.metrics,hex,download,
    start:()=>safely(start),rewind:n=>safely(()=>rewind(n)),stop:pause,
    locate:a=>{addr=a&~3;tab('memory')},library:()=>safely(openLibrary),
    compare:()=>{tab('compare');views.compare('matrix')}});
  const libraryFile=el('Module'),examples=['heap','buffers','signal','digits'];
  const recovery=new Map();
  const keys={ArrowLeft:1,ArrowRight:2,ArrowDown:32,ArrowUp:16},touches=new Map();
  let held=0,pressed=0,manual=false,context,gain,sound=false,audioTime=0;
  const sounds=new Set();
  function pad(){
    let n=held;
    for(const bit of touches.values())n|=bit;
    return n;
  }
  function lights(){
    const pins=pad();
    for(const b of all('[data-x-key]'))b.classList.toggle('xDown',!!(pins&+b.dataset.xKey));
  }
  function release(){held=pressed=0;touches.clear();lights()}
  function silence(){
    for(const src of sounds)src.stop();
    sounds.clear();audioTime=0;
  }
  function motor(){
    if(!sound||!context||!active||page!=='live'||!frames||d.scene[247]!==6)return;
    const now=context.currentTime;
    if(audioTime>now+.05)return;
    audioTime=Math.max(audioTime,now+.004);
    const n=Math.min(3200,Math.max(800,Math.round((now+.105-audioTime)*24000)));
    const sample=context.createBuffer(1,n,24000),pcm=d.pcm(n),out=sample.getChannelData(0);
    for(let j=0;j<n;j++)out[j]=pcm[j]/32768;
    const src=context.createBufferSource();src.buffer=sample;src.connect(gain);
    src.onended=()=>sounds.delete(src);sounds.add(src);src.start(audioTime);audioTime+=n/24000;
  }
  el('Sound').onclick=async()=>{
    try{
      if(!context){
        context=new AudioContext();gain=context.createGain();gain.gain.value=.46;gain.connect(context.destination);
      }
      if(context.state==='suspended')await context.resume();
      sound=!sound;if(!sound)silence();else motor();
      el('Sound').setAttribute('aria-pressed',String(sound));set('Sound',sound?'引擎声 开':'引擎声 关');
    }catch{sound=false;el('Sound').disabled=true;set('Sound','声音不可用')}
  };
  function note(msg,bad=false){
    set('Note',msg);el('Note').classList.toggle('xBad',bad);
  }
  function status(){
    const bad=!!state?.fault&&!dirty;
    const label=dirty?'待编译':bad?'异常':active?'运行中':atBreak?'断点':state?.halted?'已停机':finished()?'已完赛':'已暂停';
    set('State',label);el('State').classList.toggle('xBad',bad);
    set('Play',active?'暂停':dirty||finished()||state?.halted||bad?'重跑':'继续');
    set('Build',fileASM?'汇编运行':'编译运行');
    el('Step').disabled=el('Frame').disabled=active;
    el('PC').disabled=!unit||dirty;
    el('Dot').disabled=!unit||dirty||!unit.listing.some(r=>r.word>>>24===B32.ops.DOT8);
    el('TraceExport').disabled=!state?.retired||dirty;
    el('Map').disabled=fileASM||dirty||!unit;
    el('Asm').disabled=fileASM;
    el('Assembly').hidden=fileASM;
    el('Src').setAttribute('aria-pressed',String(which==='source'));
    el('Asm').setAttribute('aria-pressed',String(which==='asm'));
    el('Lib').hidden=fileASM||!unit?.runtime;
    el('Lib').setAttribute('aria-pressed',String(which==='library'));
    el('Original').hidden=which==='library';
    libraryFile.hidden=which!=='library';el('Filename').hidden=which==='library';
    set('Image',unit&&!dirty?'BFX2   '+fmt(unit.words.byteLength)+' B   /   CRC '+hex(unit.crc):'B32   /   64 KiB');
  }
  function safely(fn){
    try{return fn()}catch(e){
      pause();note(e.message,true);
      if(e.line){
        showCode('source');if(mobile())tab('source');edit.point(e.line,true,true);
      }
      status();
    }
  }
  function pause(){
    active=false;cancelAnimationFrame(timer);silence();release();status();
  }
  function finished(){return !dirty&&frames>0&&d?.scene[247]===6&&!!d.scene[14]}
  function download(filename,data,type='text/plain;charset=utf-8'){
    const a=node('a'),url=URL.createObjectURL(new Blob([data],{type}));
    a.download=filename;a.href=url;a.click();setTimeout(()=>URL.revokeObjectURL(url),1200);
  }
  function tab(name){
    if(name!=='live'){pause();release()}
    if(name!=='compare')views.cancel();
    page=name;
    for(const btn of all('[data-x-tab]'))btn.setAttribute('aria-pressed',String(btn.dataset.xTab===name));
    for(const part of all('[data-x-pane]'))part.hidden=part.dataset.xPane!==name;
    $('.xGrid').classList.toggle('xSourceMode',page==='source');
    if(name==='compare')views.compare(selected==='buffers'?'matrix':pair(selected)?selected:'ridge');
    if(name==='debug'||name==='memory'){
      if(dirty||!state)boot();
      if(name==='debug')debug();else memory();
    }
    if(name==='source')edit.paint();
    if(name==='live'&&!dirty)render();
  }
  function changed(value){
    pause();importToken++;drafts.set(fileKey,value);
    dirty=true;unit=null;breakAt=-1;atBreak=false;codeLines=[];state=null;
    set('Loc','未编译');el('Cover').hidden=false;
    if(['live','debug','memory'].includes(page)){
      if(page!=='live')tab('live');
      el('Race').hidden=el('Mat').hidden=el('Runtime').hidden=true;el('Result').hidden=false;
      const desc=node('p','修改后按 Ctrl + Enter 重新编译，或点击「编译运行」。');
      el('Result').replaceChildren(node('h3','源码已修改'),desc);
    }
    note('源码已修改 · 当前编辑内容尚未运行。');status();
  }
  function compile(){
    const src=drafts.get(fileKey);
    const result=fileASM?{asm:src,...B32.assemble(src)}:Fox2.compile(src,Fox2Programs.options[mode]);
    const asm=B32.assemble(result.asm);
    result.listing??=asm.list.map(x=>({line:x.row,text:B32.disassemble(x.word,x.pc,result.words.byteLength),word:x.word,pc:x.pc}));
    result.rows=asm.list.map(x=>x.row);result.crc=B32.image(result).crc;
    // A .bfx2 file has no variable map. Only infer an example layout when
    // the entry and the entire program match, even after changing the name.
    if(fileASM&&selected==='file'){
      for(const [key,stats] of Object.entries(FOX2_STATS.matrix)){
        if(result.crc!==stats.crc||result.words.byteLength!==stats.codeBytes)continue;
        const expected=isHand(key)?B32.assemble(Fox2Programs.assembly('matrix',key,files)):
          Fox2.compile(files['matrix.fox2'],Fox2Programs.options[key]);
        if(result.entry===expected.entry&&result.words.every((w,i)=>w===expected.words[i])){
          result.matrixMode=key;break;
        }
      }
    }
    if(selected==='file'&&fileASM&&!result.matrixMode){
      // Reattach only a byte-identical program, including its entry PC.
      // Keep the assembly listing and PC mapping of the imported file.
      for(const name of examples){
        if(!recovery.has(name))recovery.set(name,Fox2.compile(defaults[name]));
        const ref=recovery.get(name);
        if(result.entry!==ref.entry||result.words.length!==ref.words.length||
           !result.words.every((w,i)=>w===ref.words[i]))continue;
        const {runtime,layout,staticEnd}=ref;
        result.listing.forEach((r,i)=>r.fn=ref.listing[i].fn);
        Object.assign(result,{runtime,layout,staticEnd,recovered:name});break;
      }
    }
    return result;
  }
  function boot(){
    pause();
    if(!d)d=B32Host.attach(new WebAssembly.Instance(model).exports);
    unit=compile();
    d.power();d.load(unit);state=d.launch();
    const exact=unit.recovered||examples.find(k=>defaults[k].trim()===drafts.get(fileKey).trim());
    const digit=selected==='digits'&&unit.runtime?.tasks.includes('task_scan')&&
      ['received','prediction','elapsed','scores','hidden'].every(n=>unit.layout.some(x=>x.name===n));
    runtime.bind(d,unit,exact||(digit?'digits':null),!!exact);
    const prevFile=libraryFile.value;
    libraryFile.replaceChildren();
    if(unit.runtime&&!fileASM){
      for(const m of unit.runtime.modules){
        const option=node('option',m.name+'.fox2');option.value=m.file;libraryFile.append(option);
      }
      if(unit.runtime.modules.some(m=>m.file===prevFile))libraryFile.value=prevFile;
    }
    profile=Fox2Profile.open(d,unit);
    dirty=atBreak=manual=false;frames=prev=frameCost=stallBudget=0;
    oldRegs.set(d.regs);el('Cover').hidden=false;el('Address').value=hex(addr);
    if(breakAt>=unit.words.byteLength)breakAt=-1;
    showCode(which);position(false);status();
    note('编译完成 · '+fmt(unit.words.length)+' 个指令字 · AXI 装载成功');
  }
  function openLibrary(){
    pause();
    if(mobile())tab('source');
    const file=unit.listing[state.pc>>>2]?.file;
    if(file)libraryFile.value=file;
    showCode('library');
  }
  function showCode(kind,highlight=true){
    which=kind==='asm'&&!fileASM?'asm':kind==='library'&&unit?.runtime&&!fileASM?'library':'source';
    if(which==='asm'&&dirty)boot();
    const assembly=which==='asm',lib=which==='library';
    const src=assembly?unit.asm:lib?unit.runtime.modules.find(x=>x.file===libraryFile.value).content:drafts.get(fileKey);
    edit.display(src,assembly||fileASM,assembly||lib);
    set('Filename',assembly?fileNames.get(fileKey).replace(/\.(?:fox2|fox)$/i,'.b32'):fileNames.get(fileKey));
    codeLines=unit?(assembly?unit.rows:unit.listing.map(x=>
      lib?(x.file===libraryFile.value?x.fileLine:0):x.file?0:x.line)):[];
    status();if(highlight)position(true,state?.pc,false);
  }
  function position(follow,pc=state?.pc,switchFile=true){
    if(!unit||dirty)return;
    const slot=pc>>>2,row=unit.listing[slot];
    if(switchFile&&follow&&row&&which!=='asm'&&!fileASM){
      if(row.file&&(which!=='library'||libraryFile.value!==row.file)){
        libraryFile.value=row.file;showCode('library',false);
      }else if(!row.file&&which==='library')showCode('source',false);
    }
    const line=codeLines[slot]||0;
    edit.mark(breakAt<0?0:codeLines[breakAt>>>2]);
    edit.point(line,follow,!!state?.fault);
    const loc=row?.file?row.file.slice(4)+' · '+row.fileLine+' 行':line?'第 '+line+' 行':'PC';
    set('Loc',breakAt>=0?'断点 '+hex(breakAt):loc+' · '+hex(pc));
  }
  function revealKernel(){
    if(which!=='source'||fileASM||!(pair(selected)||selected==='digits')||originals.get(fileKey)!==drafts.get(fileKey))return;
    const start=selected==='ridge'?'i32 predict()':selected==='digits'?'u32 classify()':'u32 start = cycles()';
    edit.reveal(edit.area.value.split('\n').findIndex(s=>s.includes(start)));
  }
  function breakRow(row){
    pause();
    if(dirty||!unit)boot();
    let index=codeLines.indexOf(row);
    if(index===-1){
      let best=Infinity;
      codeLines.forEach((l,i)=>{if(l>row&&l<best){best=l;index=i}});
    }
    if(index===-1){note('该行之后没有可执行指令。');return}
    breakAt=breakAt===index*4?-1:index*4;atBreak=false;
    position(false);status();
    note(breakAt<0?'断点已清除。':'第 '+codeLines[index]+' 行 · '+hex(breakAt)+' · 下一次运行至此处时暂停');
  }
  function setExample(name,m){
    if(!Object.hasOwn(defaults,name))name='ridge';
    const custom=name==='file';
    if(!Fox2Programs.modes.includes(m)||!pair(name)&&isHand(m))m='fast';
    selected=name;mode=m;fileASM=isHand(m)||custom&&importASM;
    picker.value=name;el('Hands').disabled=el('Hands').hidden=!pair(name);
    modes.disabled=custom&&importASM;modes.value=mode;
    fileKey=selected+(isHand(mode)?'-'+mode:'');
    if(!originals.has(fileKey)){
      const src=isHand(m)?Fox2Programs.assembly(name,m,files):defaults[name];
      originals.set(fileKey,src);drafts.set(fileKey,src);
      fileNames.set(fileKey,custom?importName:fileKey+(fileASM?'.b32':'.fox2'));
    }
    unit=null;state=null;dirty=true;breakAt=-1;atBreak=false;addr=0;which='source';
    showCode('source');
  }
  function select(name,m='fast',play=true){
    pause();views.cancel();importToken++;setExample(name,m);
    if(play)start();else {boot();tab('debug')}
  }
  function race(){
    const live=frames>0&&d.scene[247]===6;
    set('RaceFrame',live?'更新 '+fmt(frames)+' · '+fmt(frames-1)+' 次决策':'等待首帧');
    set('Drive',finished()?(d.scene[14]===1?'第 1 名 · '+d.scene[13]+' HP':'挑战结束'):manual?'手动接管':'方向键接管 · 松开恢复');
    set('Kernel',frames>1?fmt(d.peek(36)):'—');
    set('FrameCost',live?fmt(frameCost):'—');set('GpuCost',live?fmt(d.gpu[0]):'—');
    const action=d.peek(32),ch=action&1?0:action&2?2:1;
    set('Action',frames<2?'等待决策':(manual?'模型建议 ':'')+['向左','保持','向右'][ch]+(action&16?' · 增压':' · 不增压'));
    const scores=el('Scores');scores.replaceChildren();
    ['左转','保持','右转','增压'].forEach((label,i)=>{
      const n=d.peek(552+i*4)|0;
      const card=node('div',label,frames<2?'':i===ch||i===3&&action&16?'xWin':n<0?'xNeg':'');
      card.append(node('b',frames>1?fmt(n):'—'));scores.append(card);
    });
  }
  function result(){
    const target=el('Result');target.replaceChildren();
    const values=unit.layout?.filter(v=>!v.file).map(v=>Fox2Profile.read(d,v))||[];
    const head=(selected==='tiles'&&state.halted&&values.find(v=>v.name==='corner'))||values.find(v=>v.name==='result')||values[0];
    const top=node('div',head?head.type+'　'+head.name:'RAM　0x0000','xResultHero');
    top.append(node('b',fmt(head?head.data[0]:d.peek(0)|0)));
    target.append(top);
    const p=profile.profile;
    const stats=node('div','','xMetrics');
    for(const [label,n] of [['CPU 周期',state.cycles],['提交指令',state.retired],['栈峰值 / B',p.stackPeak]]){
      const part=node('div',label);part.append(node('b',fmt(n)));stats.append(part);
    }
    target.append(stats);
    const report=node('p','实际执行 '+fmt(p.dot8)+' 条 DOT8 和 '+fmt(p.mac)+' 条 MAC。数据读取 '+fmt(p.loads)+' 次，写入 '+fmt(p.stores)+' 次。');
    target.append(report);
    if(head){
      for(const v of values.slice(0,12)){
        const item=node('div',hex(v.addr)+'　'+v.name,'xResultRow');
        item.append(node('b',v.data.slice(0,8).map(fmt).join(', ')+(v.count>8?' …':'')));target.append(item);
      }
    }
    if(p.dot8)target.append(node('p','按「看 DOT8」停在第一条四路点积之前。切到生成汇编，核对对应的机器指令。'));
  }
  function render(){
    if(!unit||dirty||!state)return;
    const live=frames&&d.scene[247]===6||selected==='ridge'&&!state.halted;
    const panel=!live&&runtime.render(state,profile.profile,frames);
    el('Runtime').hidden=!panel;
    if(panel){el('Race').hidden=el('Mat').hidden=el('Result').hidden=true;return}
    const elapsed=unit.layout?.find(v=>v.name==='elapsed');
    const matrix=!live&&state.halted&&(unit.matrixMode||fileASM&&selected==='matrix'||
      elapsed&&['a','c','bt'].every(k=>unit.layout.some(x=>x.name===k)));
    const ok=matrix&&views.matrix(d,unit.layout,profile.profile,
      elapsed?Fox2Profile.read(d,elapsed).data[0]:
      unit.matrixMode&&!isHand(unit.matrixMode)?d.peek(6144):d.regs[12]);
    el('Race').hidden=!live;el('Mat').hidden=!ok;el('Result').hidden=!!(live||ok);
    if(live)race();else if(!ok)result();
  }
  const number=n=>signed?fmt(n|0):B32.hex(n).slice(2);
  function debug(){
    if(!state||dirty)return;
    const index=state.pc>>>2,row=unit.listing[index],h=el('Current');
    const line=row?' · '+(row.fn||'B32')+' · '+(row.file||'')+' 第 '+(row.fileLine||row.line)+' 行':'';
    h.textContent=hex(state.pc)+'　'+(!state.valid&&!state.halted&&!state.fault?'等待取指':row?.text||'—')+line;
    views.metrics('DebugScores',[['周期',fmt(state.cycles)],['提交',fmt(state.retired)],['等待',fmt(state.stalls)]]);
    const w=row?.word,isDot=(w>>>24)===B32.ops.DOT8;
    const lane=el('Lanes');lane.hidden=!isDot;
    if(isDot){
      const byte=(reg,i)=>d.regs[reg]<<(24-i*8)>>24;
      const to=w>>>20&15,a=w>>>16&15,b=w>>>12&15,acc=d.regs[to]|0;
      let val=acc;const terms=[];
      for(let i=0;i<4;i++){
        const x=byte(a,i),y=byte(b,i);val+=x*y;
        terms.push('('+x+' × '+y+')');
      }
      lane.textContent='r'+to+' ← '+acc+' + '+terms.join(' + ')+' = '+fmt(val|0);
    }
    const regs=el('Registers');regs.replaceChildren();
    d.regs.forEach((v,i)=>{
      const name=i===13?'r13 SP':i===15?'r15 LR':'r'+i;
      const cell=node('div',name,v!==oldRegs[i]?'xLast':'');
      cell.append(node('b',number(v)));cell.title=B32.hex(v)+' · '+(v|0)+' · '+v;regs.append(cell);
    });
    const trace=el('Trace');trace.replaceChildren();
    for(const ev of d.trace(12).reverse()){
      const item=node('button'),asm=unit.listing[ev.pc>>>2]?.text;
      const impact=ev.dest===0?'—':ev.dest===16?'OUT '+(ev.address&255):
        ev.dest===17?'写 '+hex(ev.address):'r'+ev.dest+' ← '+number(ev.value);
      for(const value of [fmt(ev.cycle),hex(ev.pc),asm,impact])item.append(node('span',value));
      item.title=[ev.cycle,hex(ev.pc),asm,impact].join('　');
      item.onclick=()=>{if(mobile())tab('source');position(true,ev.pc)};
      trace.append(item);
    }
  }
  function memory(){
    if(!state||dirty)return;
    const bar=el('RamBar'),statics=unit.staticEnd||0,stack=Math.min(16384,profile.profile.stackPeak);
    bar.replaceChildren();
    for(const size of [statics,stack]){
      const part=node('span');part.style.width=100*size/16384+'%';bar.append(part);
    }
    set('RamLegend',(unit.layout?'静态区末端 '+hex(statics):'汇编 · 无类型映射')+'　SP '+hex(d.regs[13])+'　栈峰值 '+fmt(stack)+' B');
    const words=el('Words');words.replaceChildren();el('Address').value=hex(addr);
    for(let i=addr;i<Math.min(addr+64,16384);i+=4){
      const card=node('div',hex(i)),word=d.peek(i);
      card.append(node('b',B32.hex(word).slice(2)));card.title=(word|0)+' · '+word;words.append(card);
    }
    const vars=el('Globals');vars.replaceChildren();
    if(!unit.layout)vars.append(node('p','纯汇编和机器码不保留全局变量名。可直接检查上方 32 位内存字。'));
    for(const v of unit.layout||[]){
      const row=node('button'),values=Fox2Profile.read(d,{...v,count:Math.min(8,v.count)}).data;
      const tags=[hex(v.addr),v.name,v.type+(v.count===1?'':'['+v.count+']'),values.join(', ')+(v.count>8?' …':'')];
      for(const tag of tags)row.append(node('span',tag));
      row.title=(v.file?v.file+'　':'')+tags.join('　');
      row.onclick=()=>{addr=v.addr&~3;memory()};vars.append(row);
    }
  }
  function dispatch(steps=16384,stop=breakAt){
    const hit=atBreak&&state.pc===stop;
    atBreak=false;oldRegs.set(d.regs);
    const key=runtime.pins(frames),heldNow=key===null?pad()|pressed:0,edges=key||0;pressed=0;
    if(!state.running)manual=!!heldNow;
    let next;
    if(hit){
      next=profile.run({held:heldNow,edges,budget:1});
      steps--;
    }
    if(steps&&(!next||next.rc===3))next=profile.run({held:heldNow,edges,budget:steps,stop});
    state=next;
    if(state.rc===1){
      frameCost=state.cycles-prev;prev=state.cycles;frames++;stallBudget=0;
    }else stallBudget=state.cycles-prev;
    return state.rc;
  }
  function draw(){
    if(d.scene[247]!==6)return;
    const raw=d.draw();
    for(let i=0;i<raw.length;i++)con.p[i]=table[raw[i]];
    con.blit();el('Cover').hidden=true;
  }
  function runChunk(kind){
    const step=kind==='step';
    let rc=dispatch(step?1:kind==='frame'?262144:16384,step?-1:breakAt);
    if(kind==='run'&&runtime.streaming()){
      const start=state.cycles;
      for(let i=0;i<7&&rc===1&&state.cycles-start<16384;i++)rc=dispatch();
    }
    if(rc===1)draw();
    if(rc===1&&finished()){
      pause();note((d.scene[14]===1?'完赛':'挑战结束')+' · '+fmt(state.cycles)+' 个 CPU 周期 · '+fmt(frames)+' 次更新');
    }else if(rc===2){
      pause();note('HLT · '+fmt(state.cycles)+' 个 CPU 周期 · 已提交 '+fmt(state.retired)+' 条指令');
    }else if(rc===4){
      atBreak=true;pause();tab('debug');note('停在 '+hex(state.pc)+' · 下一条指令尚未执行');
    }else if(rc===6){
      pause();tab('debug');const row=unit.listing[state.pc>>>2];
      note((row?.detail||state.reason)+' · PC '+hex(state.pc)+(row?' · 第 '+row.line+' 行':''),true);
    }else if(step||kind==='frame')note(step?'单指令 · PC '+hex(state.pc):rc===1?'已提交一帧':'本次执行预算已用完，可按继续恢复。');
    else if(stallBudget>=4194304||rc===5||rc===0){
      pause();stallBudget=0;prev=state.cycles;note('本次执行预算已用完，按继续保留寄存器与内存。');
    }
    if(page==='live'&&(rc!==3||!active))render();
    if(!active){
      position(true);status();
      if(rc===2&&page==='live'&&['matrix','digits'].includes(selected))revealKernel();
      if(page==='debug')debug();if(page==='memory')memory();
    }
  }
  function tick(now){
    if(!active||!box.open)return;
    if(!frames||now-lastTick>=runtime.delay()||state.rc===3){
      lastTick=now;safely(()=>runChunk('run'));
    }
    if(active){motor();timer=requestAnimationFrame(tick)}
  }
  function play(){
    if(dirty||!state||state.halted||state.fault||finished())boot();
    tab('live');active=true;status();lastTick=0;
    note('B32 执行中 · '+fmt(unit.words.length)+' 个指令字 · '+(unit.stats?'自动展开 '+unit.stats.unrolled+' 处，四列分块 '+unit.stats.tiled+' 处':'手写汇编'));
    timer=requestAnimationFrame(tick);
  }
  function start(){boot();play();revealKernel()}
  function rewind(n){
    boot();
    const total=runtime.limit();
    if(!total||!Number.isInteger(n)||n<1||n>total){play();return}
    for(let i=0;i<n;i++)if(dispatch(262144,-1)!==1)throw Error('程序没有到达指定的 SHOW');
    tab('live');position(true);status();
    note('已从入口重新执行 · 第 '+n+' 次 SHOW · '+fmt(state.cycles)+' 个 CPU 周期');
  }
  function step(kind){
    pause();
    if(dirty||!state||state.halted||state.fault)boot();
    tab(kind==='step'?'debug':'live');runChunk(kind);
  }
  function seekDot(){
    boot();
    const isDot=x=>x.word>>>24===B32.ops.DOT8;
    if(!unit.listing.some(isDot)){note('这份程序没有 DOT8 指令。');return}
    // Library functions and conditional paths can put an unused DOT8 at
    // a lower address. Probe real retirement batches, then replay with a
    // PC breakpoint so the chosen instruction has not yet executed.
    let first;
    while(frames<512&&state.cycles<4194304){
      const rc=dispatch(64,-1);
      if(profile.profile.dot8){first=d.trace(64).find(isDot);break}
      if(rc!==3&&(rc!==1||finished()))break;
    }
    if(!first){tab('debug');status();note('当前输入在搜索预算内没有执行 DOT8。');return}
    breakAt=first.pc;
    boot();
    while(frames<512&&state.cycles<4194304){
      const rc=dispatch(16384);
      if(rc===4){
        atBreak=true;tab('debug');position(true);status();
        note('已停在第一条 DOT8 之前 · 按「单指令」查看累加结果。');return;
      }
      if(rc!==3&&(rc!==1||finished()))break;
    }
    tab('debug');status();note('执行路径未命中第一条 DOT8。');
  }
  function thirty(){
    boot();
    for(let i=0;i<31;i++)if(dispatch(65536,-1)!==1)throw Error('程序未按预期到达第 31 帧');
    draw();tab('live');position(false);revealKernel();status();
    note('第 30 次决策 · 增压分数为 '+fmt(d.peek(564)|0)+'。完整 32 位分数保留了符号。');
  }
  function open(){
    clearKeys();box.showModal();
    if(!init){
      init=true;
      const args=query.get('lab')==='fox2'?query:new URLSearchParams();
      const dot=args.get('break')==='dot';
      const name=args.get('example')||(dot?'dot':'ridge'),m=args.get('mode')||'fast';
      safely(()=>{
        setExample(name,m);
        if(name==='digits'&&args.has('sample'))runtime.choose(Number(args.get('sample')),false);
        const pane=args.get('tab');
        if(dot)seekDot();
        else if(name==='ridge'&&args.get('decision')==='30')thirty();
        else if(examples.includes(name)&&args.has('phase'))rewind(Number(args.get('phase')));
        else if(['compare','debug','memory','guide','source'].includes(pane)){
          boot();tab(pane==='source'&&!mobile()?'debug':pane);
          if(pane==='compare')revealKernel();
        }else start();
      });
    }else{edit.paint();status()}
    el('Play').focus({preventScroll:true});
  }
  async function upload(){
    const input=el('Upload'),file=input.files[0];input.value='';
    if(!file)return;
    const token=++importToken;
    pause();
    try{
      if(file.size>1048576)throw Error('文件超过 1 MiB');
      if(!/\.(?:fox2?|b32|bfx2)$/i.test(file.name))throw Error('请选择 .fox2、.b32 或 .bfx2。BFX1 请在 Fox 1 中打开。');
      const image=/\.bfx2$/i.test(file.name),assembly=image||/\.b32$/i.test(file.name);
      const src=image?B32.listing(B32.unpack(new Uint8Array(await file.arrayBuffer()))):(await file.text()).replace(/\r\n?/g,'\n');
      if(token!==importToken||!box.open)return;
      if(assembly)B32.assemble(src);else Fox2.compile(src);
      importName=file.name.replace(/\.bfx2$/i,'.b32');importASM=assembly;
      let item=$('#xExample option[value="file"]');
      if(!item){item=node('option');item.value='file';picker.append(item)}
      item.textContent='导入 · '+file.name;
      defaults.file=src;originals.delete('file');select('file','fast',false);
      note('已装入 '+file.name+'，按继续运行。');
    }catch(e){note(e.message,true)}
  }
  const safe=fn=>()=>safely(fn);
  const stem=()=>fileNames.get(fileKey).replace(/\.(?:fox2?|b32)$/i,'');
  el('Build').onclick=safe(start);
  el('Play').onclick=safe(()=>active?(pause(),position(false),note('已暂停 · 可以单步调试或切换视图。')):play());
  el('Reset').onclick=safe(()=>{boot();tab('debug')});
  el('Step').onclick=safe(()=>step('step'));
  el('Frame').onclick=safe(()=>step('frame'));
  el('Src').onclick=safe(()=>showCode('source'));
  el('Lib').onclick=safe(openLibrary);
  libraryFile.onchange=safe(()=>showCode('library'));
  el('Asm').onclick=safe(()=>{pause();showCode('asm')});
  el('PC').onclick=()=>{pause();position(true)};
  el('Dot').onclick=safe(seekDot);
  el('Break').onclick=safe(()=>breakRow(edit.cursor()));
  el('Original').onclick=safe(()=>{drafts.set(fileKey,originals.get(fileKey));breakAt=-1;showCode('source');start()});
  el('Thirty').onclick=safe(thirty);
  el('CompareNow').onclick=()=>{tab('compare');views.compare('ridge')};
  el('MatCompare').onclick=()=>{tab('compare');views.compare('matrix')};
  el('Hex').onclick=()=>{signed=!signed;set('Hex',signed?'显示十六进制':'显示十进制');debug()};
  el('Address').onchange=()=>{
    const n=Number(el('Address').value);
    if(!Number.isInteger(n)||n<0||n>=16384){note('请输入 0x0000 到 0x3FFF 的地址。',true);el('Address').value=hex(addr);return}
    addr=n&~3;memory();
  };
  el('Address').onkeydown=e=>{if(e.key==='Enter')el('Address').blur()};
  el('Stack').onclick=()=>{addr=Math.max(0,Math.min(16320,d.regs[13]&~3));memory()};
  el('TraceExport').onclick=()=>{
    const rows=d.trace().map(x=>[x.cycle,hex(x.pc),unit.listing[x.pc>>>2]?.line,B32.hex(x.word),x.dest,B32.hex(x.value),B32.hex(x.address)].join(','));
    download(stem()+'-trace.csv','cycle,pc,line,word,destination,value,address\n'+rows.join('\n')+'\n','text/csv');
  };
  el('Map').onclick=safe(()=>{
    const {asm,words,rows,...meta}=unit;
    download(stem()+'.map.json',JSON.stringify({...meta,codeBytes:words.byteLength},null,2)+'\n','application/json');
  });
  el('Open').onclick=()=>el('Upload').click();el('Upload').onchange=upload;
  el('Save').onclick=()=>download(fileNames.get(fileKey),drafts.get(fileKey));
  el('Assembly').onclick=safe(()=>download(stem()+'.b32',compile().asm+'\n'));
  el('Binary').onclick=safe(()=>{
    const bytes=B32.pack(compile());download(stem()+'.bfx2',bytes,'application/octet-stream');
    note('已导出 '+fmt(bytes.length)+' 字节的 BFX2 卡带。');
  });
  picker.onchange=safe(()=>select(picker.value));
  modes.onchange=safe(()=>select(selected,modes.value));
  for(const btn of all('[data-x-tab]'))btn.onclick=safe(()=>tab(btn.dataset.xTab));
  for(const b of all('[data-x-key]')){
    b.onpointerdown=e=>{
      e.preventDefault();b.setPointerCapture(e.pointerId);
      const bit=Number(b.dataset.xKey);touches.set(e.pointerId,bit);pressed|=bit;lights();
    };
    b.onpointerup=b.onpointercancel=b.onlostpointercapture=e=>{
      touches.delete(e.pointerId);lights();if(e.type==='pointercancel')pressed&=pad();
    };
  }
  box.addEventListener('keydown',e=>{
    if(e.metaKey||e.ctrlKey){
      if(e.key==='Enter'){e.preventDefault();safely(start)}
      if(e.key.toLowerCase()==='s'){e.preventDefault();el('Save').click()}
    }else if(e.key==='F10'){e.preventDefault();safely(()=>step('step'))}
    else if(e.key==='F9'){e.preventDefault();safely(()=>breakRow(edit.cursor()))}
    else if(page==='live'&&!e.target.matches('textarea,input,select,canvas')&&!e.altKey){
      if(active&&keys[e.key]){
        e.preventDefault();
        if(!e.repeat)pressed|=keys[e.key];
        held|=keys[e.key];lights();
      }else if(finished()&&!e.repeat&&['KeyZ','KeyX'].includes(e.code)){
        e.preventDefault();if(e.code==='KeyZ')safely(start);else box.close();
      }
    }
  });
  window.addEventListener('keyup',e=>{if(keys[e.key]){held&=~keys[e.key];lights()}});
  window.addEventListener('blur',release);
  document.addEventListener('visibilitychange',()=>{if(document.hidden){release();silence()}});
  box.addEventListener('close',()=>{pause();views.cancel();importToken++});
  matchMedia('(max-width:880px)').addEventListener('change',()=>{
    if(box.open&&page==='source'&&!mobile())tab('live');
  });
  $('#openFox2').onclick=open;
  if(query.get('lab')==='fox2'&&!$('dialog[open]'))open();
  return {open};
})();
