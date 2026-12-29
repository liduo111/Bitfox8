// Interactive host for the B32 RTL. The console keeps its own module
// instance. Stop its scheduler while this native <dialog> is open.
const B32Lab=(()=>{
  const panel=$('#b32Lab'),editor=$('#bEditor'),gutter=$('#bGutter'),picker=$('#bExample');
  const surface32=surface($('#bScreen'));
  const el=id=>$('#b'+id),set=(id,v)=>text('#b'+id,v);
  const fmt=v=>v.toLocaleString('en-US').replace('-','−');
  const num=(v,width=8)=>(v>>>0).toString(16).toUpperCase().padStart(width,'0');
  const defaults={
    ridge:files['ridge.b32'],scalar:files['ridge.b32'].replace('USE_DOT, 1','USE_DOT, 0'),
    packed:files['packed.b32'],stack:files['stack.b32'],copy:files['copy.b32'],
    interrupt:files['interrupt.b32'],blank:'; 10 + 5 → RAM[0]\nMOVI r1, 10\nADDI r2, r1, 5\nSW r2, zero, 0\nHLT\n'
  };
  const descriptions={
    stack:'10! = 3,628,800。复位后单步，观察 sp 随递归调用变化。',
    packed:'四组 INT8 乘加。r3 为 DOT8 结果，r4 为标量 MAC 校验值。',
    interrupt:'定时器在除法期间到期。r8 保存返回地址，r9 为中断原因。',
    copy:'DMA 跨共享内存搬运 4 个字，CPU 在中断返回后把结果读到 RAM[0..15]。'
  };
  const drafts={...defaults},names={},savedBreaks={};
  for(const key of Object.keys(defaults))names[key]=key+'.b32';
  let current='ridge',tab='live',d,code,s,upload,dirty=true,loaded=false,active=false,initialized=false;
  let stopRow=0,position=0,scheduled=0,frames=0,lastFrame=0,spent=0,seen=0,trap=false;
  let kind=0,oldRegs=new Uint32Array(16),signed=false,base=0,importSeq=0;
  const arrows={ArrowLeft:1,ArrowRight:2,ArrowUp:16,ArrowDown:32};
  const fingers=new Map(),padButtons=all('[data-b-key]');
  let held=0,edges=0,input=0,touch=0;
  function showKeys(){
    touch=0;for(const bit of fingers.values())touch|=bit;
    for(const b of padButtons)b.classList.toggle('down',!!((held|touch)&Number(b.dataset.bKey)));
  }
  const clearPad=()=>{held=edges=0;fingers.clear();showKeys()};
  // Audio stays opt-in. Each B32 instance has its own synthesized motor
  // state, separate from the eight-bit console behind the dialog.
  let context,gain,next=0,audible=false;
  const playing=new Set();
  function silence(){
    for(const src of playing)src.stop();
    playing.clear();next=0;
  }
  function audio(){
    if(!audible||!active||!frames||tab!=='live'||!isRace()||!context)return;
    const now=context.currentTime;
    if(next-now>.055)return;
    next=Math.max(now+.005,next);
    const n=Math.min(3600,Math.max(800,Math.round((now+.11-next)*24000)));
    const sound=context.createBuffer(1,n,24000),pcm=d.pcm(n),samples=sound.getChannelData(0);
    for(let i=0;i<n;i++)samples[i]=pcm[i]/32768;
    const src=context.createBufferSource();
    src.buffer=sound;src.connect(gain);src.onended=()=>playing.delete(src);
    playing.add(src);src.start(next);next+=sound.duration;
  }
  el('Sound').onclick=async()=>{
    try{
      if(!context){
        context=new AudioContext();gain=context.createGain();
        gain.gain.value=.5;gain.connect(context.destination);
      }
      if(context.state==='suspended')await context.resume();
      audible=!audible;
      if(!audible)silence();
      el('Sound').setAttribute('aria-pressed',String(audible));
      set('Sound',audible?'引擎声 开':'引擎声 关');
      audio();
    }catch{
      audible=false;silence();el('Sound').disabled=true;set('Sound','声音不可用');
    }
  };
  const format=n=>signed?String(n|0):num(n);
  const isRace=()=>current==='ridge'||current==='scalar'||current==='file'&&d&&d.scene[247]===6;
  function node(tag,content,cls){
    const e=document.createElement(tag);e.textContent=content;if(cls)e.className=cls;return e;
  }
  function note(msg,bad=false){
    set('Note',msg);el('Note').classList.toggle('bError',bad);
  }
  function switchView(name){
    tab=name;
    if(name!=='live'){clearPad();silence()}
    for(const button of all('[data-b-tab]'))button.setAttribute('aria-pressed',String(button.dataset.bTab===name));
    $('.bColumns').classList.toggle('bSourceMode',name==='source');
    for(const v of all('[data-b-pane]'))v.hidden=v.dataset.bPane!==name;
    if(name==='debug'&&s)debug();
    if(name==='source')lines();
  }
  function goCode(){
    if(matchMedia('(max-width:810px)').matches)switchView('source');
  }
  const height=22;
  const sync=()=>{gutter.scrollTop=editor.scrollTop};
  const mnemonics=new Set([...Object.keys(B32.ops),'LI','MOV','J','RET','CALL']);
  function colorLine(line){
    const q=node('div','');
    q.style.height=height+'px';
    const token=/;.*|#.*|\/\/.*|\.?[a-z_]\w*:?|[-+]?(?:0x[a-f\d]+|0b[01]+|\d+)/ig;
    let offset=0;
    for(const m of line.matchAll(token)){
      if(m.index>offset)q.append(line.slice(offset,m.index));
      const word=m[0].toUpperCase();
      const cls=/^[;#/]/.test(word)?'com':mnemonics.has(word)?'op':
        /^(R\d+|SP|FP|LR|ZERO)$/.test(word)?'reg':/^[-+\d]/.test(word)?'lit':'bSymbol';
      q.append(node('span',m[0],cls));
      offset=m.index+m[0].length;
    }
    if(offset<line.length)q.append(line.slice(offset));
    return q;
  }
  function locate(row,jump=false){
    if(position)gutter.querySelector('.current')?.classList.remove('current');
    position=row;
    if(row)gutter.querySelector('[data-row="'+row+'"]')?.classList.add('current');
    const y=12+(row-1)*height;
    editor.style.backgroundImage=row?'linear-gradient(transparent '+y+'px,#1a3b39 '+y+'px,#1a3b39 '+(y+height)+'px,transparent '+(y+height)+'px)':'none';
    if(jump&&row&&(y<editor.scrollTop+15||y+26>editor.scrollTop+editor.clientHeight)){
      editor.scrollTop=Math.max(0,y-editor.clientHeight*.38);
    }
    sync();
  }
  function lines(){
    const rows=editor.value.split('\n'),n=rows.length;
    const first=Math.max(0,Math.floor(editor.scrollTop/height)-10);
    const last=Math.min(n,first+Math.ceil((editor.clientHeight||950)/height)+24);
    // Large source files keep a small line-number window. A CSS spacer
    // accounts for lines outside it without 16K interactive elements.
    const frag=document.createDocumentFragment();
    const spacer=n=>{const q=document.createElement('div');q.style.height=(n*height)+'px';return q};
    frag.append(spacer(first));
    for(let j=first+1;j<=last;j++){
      const e=node('div',j);
      e.dataset.row=j;if(j===stopRow)e.classList.add('break');if(j===position)e.classList.add('current');frag.append(e);
    }
    frag.append(spacer(n-last));gutter.replaceChildren(frag);sync();
    const ink=el('Ink'),visible=node('div','');
    ink.style.width=editor.clientWidth+'px';ink.style.height=editor.clientHeight+'px';
    visible.style.transform='translate('+(-editor.scrollLeft)+'px,'+(first*height-editor.scrollTop)+'px)';
    for(let j=first;j<last;j++)visible.append(colorLine(rows[j]));
    ink.replaceChildren(visible);
  }
  function focusRow(row){
    if(!row)return;
    goCode();
    const l=editor.value.split('\n'),offset=l.slice(0,row-1).reduce((n,v)=>n+v.length+1,0);
    editor.focus();editor.setSelectionRange(offset,offset+(l[row-1]?.length||0));
    locate(row,true);lines();
  }
  function breakpoint(row){
    stopRow=row===stopRow?0:row;
    set('Breakpoint',stopRow?'断点 · 第 '+stopRow+' 行':'点击行号设断点');
    set('Break',stopRow?'清除断点':'设断点');
    lines();
  }
  function addressForBreak(){
    if(!stopRow||!code)return -1;
    return code.list.find(v=>v.row>=stopRow)?.pc??-1;
  }
  function controls(){
    const ended=!!(s?.halted||s?.fault||isRace()&&d?.scene[14]);
    set('Play',active?'暂停':ended?'重跑':'继续');
    set('RunState',dirty?'待汇编':active?'运行中':trap?'异常':s?.halted?'已停机':kind===4?'断点':'已暂停');
    el('RunState').classList.toggle('bError',trap);
    for(const k of ['Step','Clock','Frame'])el(k).disabled=active;
    el('Thirty').hidden=!(current==='ridge'||current==='scalar');
    el('Follow').disabled=!loaded||dirty;
    el('TraceSave').disabled=!loaded||dirty||!s?.retired;
  }
  function pause(){
    if(active&&s)note('暂停 · PC '+B32.hex(s.pc,4)+' · '+fmt(s.retired)+' 条指令已提交');
    active=false;clearPad();silence();cancelAnimationFrame(scheduled);scheduled=0;controls();
  }
  function error(err){
    pause();trap=true;controls();
    note(err.message,true);
    if(err.line)focusRow(err.line);
  }
  function assemble(){
    const candidate=B32.assemble(editor.value);
    code=candidate;dirty=false;loaded=false;trap=false;
    set('Occupancy',fmt(code.words.length)+' / 16,384 字');
    return candidate;
  }
  function boot(){
    pause();
    if(dirty||!code)assemble();
    if(!d)d=B32Host.attach(new WebAssembly.Instance(model).exports);
    d.power();upload=d.load(code);s=d.launch();loaded=true;
    oldRegs.set(d.regs);trap=false;kind=0;frames=0;lastFrame=0;spent=0;seen=0;input=0;
    el('Cover').hidden=false;
    note('BFX2 · CRC '+num(upload.crc,4)+' · AXI 装载 '+fmt(upload.hostCycles)+' 周期 · 入口 '+B32.hex(code.entry,4));
    locate(code.list[s.pc>>>2]?.row||0,true);
    live();controls();if(tab==='debug')debug();
  }
  function select(key){
    pause();drafts[current]=editor.value;savedBreaks[current]=stopRow;
    current=key;picker.value=key;editor.value=drafts[key];editor.scrollTop=0;editor.scrollLeft=0;
    set('Filename',names[key]);dirty=true;code=null;loaded=false;trap=false;position=0;
    breakpoint(savedBreaks[key]||0);set('Occupancy','待汇编');
    base=key==='ridge'||key==='scalar'?552:0;
    el('Addr').value=B32.hex(base,4);
    controls();
  }
  function live(){
    const hasRace=frames>0&&d.scene[247]===6;
    el('Neural').hidden=!isRace();
    el('Sound').hidden=!isRace();
    set('FrameNo',frames?'更新 '+fmt(frames)+' · '+fmt(frames-1)+' 次决策':'等待首帧');
    const mode=d.peek(24)===1?'四路 DOT8':'标量 MAC';
    set('SceneName',hasRace?'云脊竞速 · '+mode:'GPU · 320 × 192');
    const manual=hasRace&&frames>1&&!!input;
    el('Pad').classList.toggle('manual',manual);
    set('Pad',manual?'手动接管 · '+Object.keys(arrows).map((k,i)=>input&arrows[k]?'←→↑↓'[i]:'').join(''):
      hasRace?'← → 转向　↑ 增压　↓ 制动':'');
    set('Cycles',frames?fmt(spent):'—');
    set('Decision',frames>1&&hasRace?fmt(d.peek(36)):'—');
    set('Gpu',frames?fmt(d.gpu[0]):'—');
    const pad=d.peek(32);
    const chosen=[pad&1,(pad&3)===0,pad&2,pad&16];
    all('.bScores>div').forEach((q,i)=>{
      q.classList.toggle('chosen',!!(frames>1&&chosen[i]));
      q.lastChild.textContent=frames>1?fmt(d.peek(552+i*4)|0):'—';
    });
    const boost=d.peek(564)|0;
    set('Intent',frames>1?(manual?'模型建议 · ':'')+['保持','左转','右转','左右'][pad&3]+(pad&16?' · 请求增压':' · 不增压'):'初始化');
    set('Explain',frames>1&&boost< -32768?'若只保留低 16 位，增压分数会变为 '+fmt(boost<<16>>16)+'。当前保留完整的 32 位分数。':'前三项取最高分，第四项大于 0 时请求增压。数字为仿真周期，CPU 本帧含网络决策。');
  }
  function refreshScreen(){
    const pix=d.draw();
    for(let i=0;i<pix.length;i++)surface32.p[i]=table[pix[i]];
    surface32.blit();el('Cover').hidden=true;
    frames++;spent=(s.cycles-lastFrame)>>>0;lastFrame=s.cycles;
    if(frames===1&&current==='file'&&isRace()&&active)switchView('live');
    live();
  }
  function watch(){
    const out=el('Memory');out.replaceChildren();
    for(let i=0;i<16&&base+4*i<16384;i++){
      const a=base+4*i,word=d.peek(a);
      const cell=node('span',format(word));cell.prepend(node('small',num(a,4)));
      cell.title='字节 '+[0,8,16,24].map(n=>num(word>>>n&255,2)).join(' ');
      out.append(cell);
    }
  }
  function debug(){
    if(!d||!s||!code)return;
    set('PC',B32.hex(s.pc,4));
    const next=code.words[s.pc>>>2];
    set('Insn',next===undefined?'—':B32.disassemble(next,s.pc,code.words.length*4));
    set('Phase',s.fault?'异常 · '+s.reason:s.halted?'停机':s.waiting?s.req?'访存等待':'运算等待':s.valid?'执行级 · 待提交':s.running?'取指级 · 流水线填充':'下一条指令');
    const stats=el('Stats');
    stats.replaceChildren();
    for(const [label,n] of [['时钟',s.cycles],['已提交',s.retired],['等待',s.stalls],['重定向',s.redirects],['AXI 读 / 写',s.reads+' / '+s.writes]]){
      const cell=node('span',label+' ');cell.append(node('b',fmt(n)));stats.append(cell);
    }
    set('Event',s.req?(s.wr?'写入 ':'读取 ')+B32.hex(s.address)+' · 字节掩码 '+num(s.lanes,1):
      '定时器 '+fmt(s.timer)+'　IRQ '+(s.irq&2?'处理中':s.irq&1?'已启用':'关闭')+'　EPC '+B32.hex(s.epc,4)+'　原因 '+['—','定时器','DMA'][s.cause]);
    const regs=el('Regs');regs.replaceChildren();
    d.regs.forEach((v,i)=>{
      const cell=node('div',i===13?'sp':i===14?'fp':i===15?'lr':'r'+i);
      cell.classList.toggle('changed',v!==oldRegs[i]);
      cell.append(node('b',format(v)));cell.title='r'+i+' · '+B32.hex(v)+' · '+(v|0)+' · '+v;
      regs.append(cell);
    });
    watch();
    const trace=el('Trace');trace.replaceChildren();
    for(const rec of d.trace(12).reverse()){
      const q=node('button','','bTraceRow');
      const {dest,value,address,pc}=rec;
      const effect=dest===0?'—':dest<16?'r'+dest+' ← '+format(value):
        dest===16?'OUT '+num(address,2)+' ← '+num(value,2):'W '+num(address,4);
      for(const n of [rec.cycle,num(pc,4),B32.disassemble(rec.word,pc,code.words.length*4),effect])q.append(node('span',n));
      q.onclick=()=>{pause();focusRow(code.list[pc>>>2]?.row)};
      trace.append(q);
    }
    if(!s.retired)trace.textContent='尚未提交指令。按「单周期」填充流水线，或按「单指令」执行一条。';
  }
  function update(follow=false){
    if(!code||!loaded)return;
    if(tab==='debug')debug();
    if(follow||!active)locate(code.list[s.pc>>>2]?.row||0,follow);
    controls();
  }
  function exec(action){
    const opts=action==='step'?{budget:1}:action==='clock'?{clocks:1}:{stop:addressForBreak()};
    if(!s.running){
      opts.held=held|touch;opts.edges=edges;input=held|touch|edges;edges=0;
    }
    oldRegs.set(d.regs);
    if(kind===4&&opts.stop===s.pc){
      // Continuing from a breakpoint retires the selected instruction
      // before the same breakpoint can trap a subsequent loop iteration.
      s=d.run({budget:1});
      if(s.rc===3)s=d.run(opts);
    }else s=d.run(opts);
    kind=s.rc;
    if(kind===1){
      refreshScreen();
      if(!active)note('第 '+frames+' 次 SHOW · GPU 提交 '+fmt(d.gpu[15])+' 个三角形');
      if(d.scene[14]&&isRace()){
        pause();
        note((d.scene[14]===1?'完赛':'本场结束')+' · P'+(9-d.scene[5])+' · HP '+d.scene[13]+' · '+frames+' 次更新 · '+fmt(s.cycles)+' 个 CPU 周期');
      }
    }else if(kind===6){
      pause();trap=true;switchView('debug');note('异常 '+s.fault+' · '+s.reason+' · PC '+B32.hex(s.pc,4),true);
    }else if(kind===4){
      pause();switchView('debug');note('已到断点 · PC '+B32.hex(s.pc,4)+' · 这条指令尚未执行');
    }else if(kind===2){
      pause();switchView('debug');
      note('HLT · '+fmt(s.cycles)+' 个周期 · '+(descriptions[current]||'程序执行结束'));
    }else if(action==='step'||action==='clock'){
      note((action==='step'?'单指令':'单周期')+' · PC '+B32.hex(s.pc,4)+' · '+(s.waiting?'等待结果':s.valid?'指令已取出':'等待取指'));
    }else{
      pause();switchView('debug');note('已达本次执行预算，保留当前状态。按继续可恢复。');
    }
    update(action==='step'||action==='clock'||kind===4||kind===6);
  }
  function animate(now){
    if(!active||!panel.open)return;
    if(now-seen>=32){
      seen=now;
      try{exec('run')}catch(e){error(e)}
    }
    if(active&&audible)audio();
    if(active)scheduled=requestAnimationFrame(animate);
  }
  function play(){
    if(!loaded||dirty||s.halted||s.fault||isRace()&&d.scene[14])boot();
    if(tab!=='debug')switchView(isRace()?'live':'debug');
    active=true;seen=0;controls();
    note('运行中 · '+fmt(code.words.length)+' 个指令字 · CRC '+num(upload.crc,4)+' · AXI 装载 '+fmt(upload.hostCycles)+' 周期');
    scheduled=requestAnimationFrame(animate);
  }
  function start(){
    boot();switchView(isRace()?'live':'debug');play();
  }
  function step(action){
    pause();if(!loaded||dirty||s.halted||s.fault)boot();
    switchView(action==='frame'&&isRace()?'live':'debug');
    exec(action);
  }
  function protect(fn){
    return (...args)=>{try{fn(...args)}catch(e){error(e)}};
  }
  function open(){
    clearKeys();el('Editor').blur();panel.showModal();
    if(!initialized){
      const link=query.get('lab')==='b32',example=link?query.get('example'):null;
      initialized=true;editor.value=drafts[current];
      select(Object.hasOwn(defaults,example)?example:current);
      if(link&&query.get('break')==='dot')el('TryDot').click();
      else if(link&&isRace()&&query.get('decision')==='30')el('Thirty').click();
      else protect(start)();
      const pane=link?query.get('tab'):null;
      if(['debug','compare','manual'].includes(pane)){pause();switchView(pane)}
    }else{lines();controls()}
    if(tab==='live')el('Play').focus({preventScroll:true});
  }
  function save(filename,data,mime){
    const url=URL.createObjectURL(new Blob([data],{type:mime}));
    const a=node('a','');a.href=url;a.download=filename;a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1200);
  }
  function saveSource(){
    save(names[current].replace(/\.bfx2$/i,'.b32'),editor.value,'text/plain;charset=utf-8');
  }
  function saveBinary(){
    const pkg=B32.pack(B32.assemble(editor.value));
    save(names[current].replace(/\.b32$/i,'')+'.bfx2',pkg,'application/octet-stream');
    note('已导出 '+fmt(pkg.length)+' 字节 BFX2，含 12 字节文件头。');
  }
  async function loadFile(){
    const input=el('Upload'),file=input.files[0];input.value='';
    if(!file)return;
    const id=++importSeq;
    pause();
    try{
      if(file.size>1048576)throw Error('文件超过 1 MiB');
      const image=/\.bfx2$/i.test(file.name);
      if(!image&&!/\.b32$/i.test(file.name))throw Error('请打开 .b32 汇编程序或 .bfx2 文件，8 位卡带请使用 Fox 工作台。');
      const text=image?B32.listing(B32.unpack(new Uint8Array(await file.arrayBuffer()))):await file.text();
      if(id!==importSeq||!panel.open)return;
      B32.assemble(text);
      let item=$('#bExample option[value="file"]');
      if(!item){item=node('option','');item.value='file';picker.append(item)}
      item.textContent='导入 · '+file.name;
      if(current==='file')editor.value=text;
      names.file=file.name.replace(/\.bfx2$/i,'.b32');
      defaults.file=drafts.file=text;savedBreaks.file=0;
      select('file');breakpoint(0);boot();switchView('debug');
      note('已装入 '+file.name+(image?' · 可编辑反汇编':'')+' · 按继续开始执行');
    }catch(e){note(e.message,true)}
  }
  function compare(){
    const scores=B32_STATS;
    for(const [key,name] of [['stream','8 位 · 共享权重'],['fixed','8 位 · 固定权重'],['scalar','B32 · 标量 MAC'],['dot','B32 · DOT8']]){
      const stat=scores[key],q=node('div','','bPerf');
      const label=node('span',name);label.append(node('small',fmt(stat.bytes)+' B'));
      const track=node('div',''),bar=node('i','');bar.style.width=100*stat.decisions/scores.stream.decisions+'%';
      track.append(bar);q.append(label,track,node('b',fmt(Math.round(stat.decisions/475))));
      q.title='平均 '+(stat.decisions/475).toFixed(2)+' 周期 · 范围 '+stat.min+' 至 '+stat.max;
      el('Bench').append(q);
    }
    for(const [a,b] of [[-128,-128],[2,4],[-3,5],[127,-1]]){
      const q=node('div',a+' × '+b);q.append(node('b',fmt(a*b)));el('Lanes').append(q);
    }
  }
  const notes={
    NOP:'空操作',HLT:'停机，保留 PC',SHOW:'提交画面，暂停到下次调度',TRAP:'触发异常 6',EI:'开中断',DI:'关中断',IRET:'返回 EPC 并开启中断',
    IN:'读取 KEY、EVENT、FRAME 或 HELD',OUT:'向 GPU 场景槽写一个字节',SIN:'查表，取低八位作为角度',
    CSRR:'读取系统寄存器',CSRW:'写 TIMER 或 VECTOR',ADD:'加法',SUB:'减法',AND:'按位与',OR:'按位或',XOR:'按位异或',
    SHL:'逻辑左移',SHR:'逻辑右移',SAR:'算术右移',ROR:'循环右移',SLT:'有符号小于',SLTU:'无符号小于',
    MIN:'有符号最小值',MAX:'有符号最大值',MINU:'无符号最小值',MAXU:'无符号最大值',CLZ:'前导零数',
    LUI:'载入高 16 位，低位清零',MOVI:'载入有符号 20 位立即数',SEXTB:'字节符号扩展',SEXTH:'半字符号扩展',
    MUL:'32 × 32 乘积低 32 位',MULH:'有符号乘积高 32 位',MULHU:'无符号乘积高 32 位',
    MAC:'d ← d + a × b',DOT8:'四路带符号 INT8 乘加，累加到 d',DIV:'有符号除法，向零取整',DIVU:'无符号除法',
    REM:'有符号余数',REMU:'无符号余数',LB:'读带符号字节',LBU:'读无符号字节',LH:'读带符号半字',LHU:'读无符号半字',
    LW:'读 32 位字',SB:'写字节',SH:'写半字',SW:'写 32 位字',BEQ:'相等时跳转',BNE:'不等时跳转',
    BLT:'有符号小于时跳转',BGE:'有符号大于等于时跳转',BLTU:'无符号小于时跳转',BGEU:'无符号大于等于时跳转',
    JAL:'链接跳转，d 保存返回地址',JALR:'跳到基址加偏移，d 保存返回地址'
  };
  function manual(){
    const search=el('Filter').value.trim().toUpperCase(),ops=el('Ops');
    ops.replaceChildren();
    for(const [name,n] of Object.entries(B32.ops)){
      const note=notes[name]||notes[name.slice(0,-1)]+' · 立即数';
      if(!(name+' '+note).toUpperCase().includes(search))continue;
      const q=node('div','');
      let syntax=B32.disassemble((n<<24)>>>0);
      if(name==='CSRW')syntax='CSRW r1, TIMER';
      else syntax=syntax.replace('r0','r1').replace('r0','r2').replace('r0','r3');
      q.append(node('span',num(n,2)),node('b',syntax),node('span',note));ops.append(q);
    }
    if(!ops.childElementCount)ops.textContent='没有匹配的指令';
  }
  const lineCursor=()=>editor.value.slice(0,editor.selectionStart).split('\n').length;
  editor.addEventListener('scroll',lines);
  gutter.onwheel=e=>{editor.scrollTop+=e.deltaY;e.preventDefault()};
  gutter.onclick=e=>{
    const row=Number(e.target.dataset.row);
    if(row)breakpoint(row);
  };
  editor.oninput=()=>{
    pause();code=null;dirty=true;loaded=false;trap=false;importSeq++;
    locate(0);breakpoint(0);controls();el('Cover').hidden=false;
    set('Occupancy','未汇编');note('源码已改变，按 Ctrl + Enter 重新汇编。');
  };
  panel.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.metaKey){
      if(e.key==='Enter'){e.preventDefault();protect(start)()}
      if(e.key.toLowerCase()==='s'){e.preventDefault();saveSource()}
    }else if(e.key==='F10'){e.preventDefault();protect(()=>step('step'))()}
    else if(e.key==='F9'){e.preventDefault();breakpoint(lineCursor())}
    else if(tab==='live'&&isRace()&&d?.scene[14]&&!e.target.matches('input,textarea,select')&&!e.repeat&&
            ['KeyZ','KeyX'].includes(e.code)){
      e.preventDefault();
      if(e.code==='KeyZ')protect(start)();else panel.close();
    }
    else if(active&&tab==='live'&&arrows[e.key]&&!e.altKey&&!e.target.matches('input,textarea,select')){
      e.preventDefault();
      if(!e.repeat)edges|=arrows[e.key];
      held|=arrows[e.key];showKeys();
    }
  });
  window.addEventListener('keyup',e=>{if(arrows[e.key]){held&=~arrows[e.key];showKeys()}});
  for(const b of padButtons){
    const bit=Number(b.dataset.bKey);
    b.onpointerdown=protect(e=>{
      if(e.button!==0)return;
      e.preventDefault();
      if(!active)play();
      b.setPointerCapture(e.pointerId);fingers.set(e.pointerId,bit);edges|=bit;showKeys();
    });
    b.onpointerup=b.onpointercancel=b.onlostpointercapture=e=>{
      fingers.delete(e.pointerId);showKeys();
    };
    b.onclick=protect(e=>{if(e.detail===0){if(!active)play();edges|=bit}});
  }
  window.addEventListener('blur',clearPad);
  panel.addEventListener('close',()=>{pause();importSeq++});
  window.addEventListener('resize',()=>{
    if(!panel.open)return;
    if(tab==='source'&&matchMedia('(min-width:811px)').matches)switchView(isRace()?'live':'debug');
    lines();
  });
  new ResizeObserver(()=>{if(panel.open&&editor.clientWidth)lines()}).observe(editor);
  document.addEventListener('visibilitychange',()=>{if(panel.open&&document.hidden)pause()});
  $('#openB32').onclick=open;
  for(const button of all('[data-b-tab]'))button.onclick=()=>{
    const name=button.dataset.bTab;
    if(['debug','manual','compare'].includes(name))pause();
    switchView(name);
  };
  picker.onchange=protect(()=>{importSeq++;select(picker.value);start();if(isRace())el('Play').focus()});
  el('Build').onclick=protect(start);
  el('Play').onclick=protect(()=>{
    if(!active)play();else{pause();note('暂停 · PC '+B32.hex(s.pc,4)+' · '+fmt(s.retired)+' 条指令已提交');update(false)}
  });
  el('Clock').onclick=protect(()=>step('clock'));
  el('Step').onclick=protect(()=>step('step'));
  el('Frame').onclick=protect(()=>step('frame'));
  el('Reset').onclick=protect(()=>{boot();switchView('debug');update(true)});
  el('Original').onclick=protect(()=>{
    if(editor.value!==defaults[current]&&!confirm('还原会丢弃本示例的编辑。确定还原吗？'))return;
    editor.value=defaults[current];breakpoint(0);select(current);start();
  });
  el('Break').onclick=()=>breakpoint(stopRow?0:lineCursor());
  el('Follow').onclick=()=>{pause();focusRow(code?.list[s.pc>>>2]?.row)};
  el('Thirty').onclick=protect(()=>{
    boot();switchView('live');
    const bp=stopRow;breakpoint(0);
    try{
      for(let i=0;i<31;i++){
        const v=d.run({clocks:65536});
        if(v.rc!==1)throw Error('此程序没有在预期时间内到达第 31 帧');
        s=v;kind=v.rc;
        if(i===30)refreshScreen();else{frames++;lastFrame=s.cycles}
      }
      note('第 30 次推理 · 观察第四项分数及 16 位截断的区别。');
    }finally{breakpoint(bp);update(false)}
  });
  el('TryDot').onclick=protect(()=>{
    const source=files['packed.b32'];
    if(current!=='packed')select('packed');
    if(editor.value!==source){
      note('已有自定义点积程序，保留你的编辑。请手动设置断点。');switchView('debug');return;
    }
    boot();switchView('debug');
    breakpoint(code.list.find(v=>v.op==='DOT8').row);exec('run');
  });
  el('Filter').oninput=manual;
  el('Radix').onclick=()=>{signed=!signed;set('Radix',signed?'十六进制':'有符号十进制');debug()};
  function memory(a){
    if(!Number.isInteger(a)||a<0||a>=16384||a%4){
      note('请输入 0x0000 到 0x3FFC 之间的 4 字节对齐地址。',true);
      el('Addr').value=B32.hex(base,4);return;
    }
    base=a;el('Addr').value=B32.hex(a,4);if(d)watch();
  }
  el('Zero').onclick=()=>memory(0);
  el('Stack').onclick=()=>memory(Math.max(0,Math.min(16320,(d?.regs[13]??16384)&~3)));
  el('Logits').onclick=()=>memory(552);
  el('Addr').onchange=()=>memory(Number(el('Addr').value));
  el('Addr').onkeydown=e=>{if(e.key==='Enter')el('Addr').blur()};
  el('TraceSave').onclick=()=>{
    const trace=['cycle,pc,instruction,destination,value,address'];
    for(const t of d.trace())trace.push([t.cycle,t.pc,B32.hex(t.word),t.dest,B32.hex(t.value),B32.hex(t.address)].join(','));
    save('b32-trace.csv',trace.join('\n')+'\n','text/csv');
  };
  el('Open').onclick=()=>el('Upload').click();el('Upload').onchange=loadFile;
  el('Source').onclick=saveSource;el('Binary').onclick=protect(saveBinary);
  compare();manual();
  if(query.get('lab')==='b32'&&!$('dialog[open]'))open();
  return {open};
})();
