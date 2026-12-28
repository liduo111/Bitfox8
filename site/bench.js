// Fox workbench. No eval, external editor, network or privileged RAM
// writes. Only known UI markup and validated numeric data enter innerHTML.
const FoxBench=(()=>{
  const panel=$('#foxLab'),editor=$('#fxText'),example=$('#fxExample'),opt=$('#fxOpt');
  const screen=surface($('#fxScreen')),list=$('#fxList'),gutter=$('#fxGutter');
  const views={preview:$('#fxPreview'),debug:$('#fxDebug'),compare:$('#fxCompare')};
  const pristine={
    ridge:files['ridge.fox'],dot:files['dot.fox'],
    blank:'// See the answer in RAM at $20.\nu8 answer;\n\nvoid main() {\n    u8 a = 10;\n    answer = a + 5;\n    halt();\n}\n'
  };
  const drafts={...pristine},names={ridge:'ridge',dot:'dot',blank:'main'};
  const newChip=()=>{
    const w=new WebAssembly.Instance(model).exports;
    w.scan_mode(1);
    return {w,d:BFProgram.attach(w),pix:new Uint16Array(w.memory.buffer,w.v6_image()+61440,245760)};
  };
  const clean=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const tuning=/\bBOOST_SPEED\s*=\s*(10|12)\s*;/;
  let name='ridge',view='preview',preview,debug,artifact,binary,uploadLog;
  let previewed=null,paused=false,validVideo=false,frames=0,ended=false,lastView=0,animation=0;
  let breakpoint=-1,debugState=null,line=1,errorLine=0,rows=[],watches=[],editRevision=0;
  const feedback=(msg,type='ok')=>{
    text('#fxFeedback',msg);
    $('#fxFeedback').dataset.type=type;
  };
  const fileLabel=()=>names[name]+(editor.readOnly?'.bfx':'.fox');
  function syncScroll(){
    const paint=$('#fxPaint');
    paint.scrollTop=gutter.scrollTop=editor.scrollTop;
    paint.scrollLeft=editor.scrollLeft;
    const px=parseFloat(getComputedStyle(editor).lineHeight);
    $('#fxHighlight').style.transform='translateY('+((line-1)*px-editor.scrollTop)+'px)';
  }
  function focusLine(n,col=1){
    if(!n)return;
    const lines=editor.value.split('\n');
    const start=lines.slice(0,n-1).reduce((sum,x)=>sum+x.length+1,0)+col-1;
    editor.setSelectionRange(start,start);
    const px=parseFloat(getComputedStyle(editor).lineHeight);
    if(n*px-editor.scrollTop>editor.clientHeight-18||(n-1)*px<editor.scrollTop){
      editor.scrollTop=Math.max(0,(n-4)*px);
    }
    editor.scrollLeft=0;cursor(false);
  }
  function cursor(trace=true){
    const end=editor.selectionDirection==='backward'?editor.selectionStart:editor.selectionEnd;
    const before=editor.value.slice(0,end),next=before.split('\n').length;
    gutter.children[line-1]?.classList.remove('pick','error');
    line=next;
    const highlight=errorLine===line;
    gutter.children[line-1]?.classList.add(highlight?'error':'pick');
    $('#fxHighlight').classList.toggle('error',highlight);
    text('#fxCursor',line+' : '+(end-before.lastIndexOf('\n')));
    syncScroll();
    if(view==='debug'&&artifact&&rows.length)highlightRows(trace);
  }
  function paint(){
    // Escape even comments and file content. The overlay is a colored,
    // non-interactive twin of the native textarea and its selection.
    const re=/\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|\b(?:0x[\da-fA-F]+|0b[01]+|\d+)\b|\b[A-Za-z_]\w*\b|@/g;
    const code=editor.value;
    let out='',last=0;
    for(const t of code.matchAll(re)){
      const s=t[0],end=t.index+s.length;
      const kind=s[0]==='/'?'comment':/^\d/.test(s)?'literal':
        /^(u8|u16|void|const)$/.test(s)?'type':
        /^(if|else|return|for|while|continue|break|true|false)$/.test(s)?'keyword':
        /^\s*\(/.test(code.slice(end,end+32))?'function':s==='@'||/^[A-Z][A-Z_0-9]*$/.test(s)?'binding':'';
      out+=clean(code.slice(last,t.index))+(kind?'<span class="'+kind+'">'+clean(s)+'</span>':clean(s));
      last=end;
    }
    $('#fxPaint').innerHTML=out+clean(code.slice(last))+'\n';
    const count=code.split('\n').length;
    if(gutter.children.length!==count)gutter.innerHTML=Array.from({length:Math.min(count,32001)},(_,i)=>'<div>'+(i+1)+'</div>').join('');
    const tune=code.match(tuning);
    $('#fxTune').hidden=editor.readOnly||!tune;
    text('#fxTune',tune?.[1]==='12'?'还原 300 km/h':'改到 360 km/h');
    cursor(false);
  }
  function showTab(next){
    view=next;
    for(const [id,el] of Object.entries(views))el.hidden=id!==next;
    for(const b of all('[data-fx-view]'))b.setAttribute('aria-pressed',String(b.dataset.fxView===next));
    if(next==='debug'&&debugState)renderCPU(debugState,false);
    if(next==='preview'){
      if(artifact&&artifact!==previewed)runPreview();
      else schedule();
    }
  }
  function dirty(){
    editRevision++;errorLine=0;
    if(!editor.readOnly)drafts[name]=editor.value;
    artifact=null;debugState=null;validVideo=false;paused=true;breakpoint=-1;
    list.replaceChildren();rows=[];watches=[];
    for(const id of ['#fxWatch','#fxRegisters','#fxStep','#fxStop','#fxUsage'])$(id).replaceChildren();
    for(const id of ['#fxKmh','#fxRank','#fxRetired','#fxCycles'])text(id,'—');
    text('#fxRamTip','请重新编译');
    $('#fxCover').hidden=false;text('#fxCover','源码已更改，编译后更新预览');
    $('#fxPlay').disabled=$('#fxFrame').disabled=$('#fxReplay').disabled=true;
    text('#fxTip','修改只保留在当前页面。需要留存时，点击顶部的 ↓ .fox。');
    text('#fxFile',fileLabel()+' *');paint();
    feedback('尚未编译。按 Ctrl + Enter 更新预览。','dirty');
  }
  function compile(){
    errorLine=0;
    try{
      if(editor.readOnly){
        const listing=Array.from(binary.words,(word,pc)=>({pc,word,line:pc+1,text:BFMachine.disassemble(word)}));
        artifact={pkg:binary,listing,asm:listing.map(r=>r.text).join('\n'),layout:[]};
      }else{
        const code=Fox.compile(editor.value,{optimize:opt.checked});
        artifact={...code,pkg:BFProgram.image(code.words)};
      }
    }catch(e){
      artifact=null;errorLine=e.line||1;feedback(e.message,'error');
      text('#fxCover','编译未通过，请查看下方诊断');
      focusLine(errorLine,e.column||1);return false;
    }
    text('#fxFile',fileLabel());
    text('#fxUsage',artifact.pkg.words.length+' / 4096 字'+(artifact.layout.length?
      '　RAM '+artifact.ramBytes+' B':'')+'　CRC '+hex(artifact.pkg.crc,4));
    buildListing();initDebug();return true;
  }
  function reportFault(e,device){
    const v=device.d.cpu(),row=artifact?.listing[v.pc];
    const msg=v.fault?BFProgram.faults[v.fault]:e.message;
    errorLine=row?.line||0;
    feedback(msg+' · PC $'+hex(v.pc,3)+(errorLine?' · 第 '+errorLine+' 行':''),'error');
    if(errorLine)focusLine(errorLine);
    if(device===debug){debugState=v;renderCPU(v,true)}
  }
  function showFrame(){
    const {w,d,pix}=preview,rc=w.step(0,0,0);
    const v=d.cpu(),r=d.ram;
    if(rc<0)throw Error(rc===-1?'超过一帧的时钟预算':'视频流状态 '+rc);
    if(!rc){
      ended=true;paused=true;
      if(!validVideo){
        text('#fxCover','程序在 SHOW 之前停机，请在指令调试中查看 RAM。');
        $('#fxCover').hidden=false;
      }
      return;
    }
    frames++;validVideo=true;
    for(let i=0;i<pix.length;i++)screen.p[i]=table[pix[i]];
    screen.blit();$('#fxCover').hidden=true;
    text('#fxKmhLabel',v.cart===6?'时速 · km/h':'卡带');
    text('#fxRankLabel',v.cart===6?'名次':'渲染');
    text('#fxKmh',v.cart===6?30*r[7]:hex(v.cart));
    text('#fxRank',v.cart===6?'P'+(9-r[5]):'V6');
    text('#fxCycles',fmt(v.clocks));text('#fxRetired',fmt(v.instructions));
    ended=!!(r[14]||v.halted);
    if(ended)paused=true;
    const tag=r[14]===1?'冲线 ':r[14]?'结束 ':v.halted?'停机 ':'';
    text('#fxStep',tag+'#'+frames+' · '+(frames/30).toFixed(2)+'s');
    if(ended)text('#fxTip','本次程序完成 '+frames+' 帧。画面来自独立芯片的 RGB565 输出，时长按 30 次更新 / 秒换算。');
  }
  function playControls(){
    text('#fxPlay',paused?'继续':'暂停');
    $('#fxFrame').disabled=$('#fxPlay').disabled=ended||!validVideo;
    $('#fxReplay').disabled=!artifact;
  }
  function safeFrame(){
    try{showFrame()}
    catch(e){
      paused=true;ended=true;validVideo=false;
      text('#fxCover','程序已停止，原游戏未受影响');$('#fxCover').hidden=false;
      reportFault(e,preview);
    }
    playControls();
  }
  function schedule(){
    if(animation||!panel.open||view!=='preview'||paused||ended||!artifact)return;
    animation=requestAnimationFrame(t=>{
      animation=0;
      if(!panel.open||view!=='preview'||paused||ended||!artifact)return;
      if(!document.hidden&&t-lastView>=32){lastView=t;safeFrame()}
      schedule();
    });
  }
  function runPreview(){
    if(!artifact)return;
    previewed=artifact;preview??=newChip();
    preview.w.power();
    uploadLog=preview.d.load(artifact.pkg);preview.d.launch();
    frames=0;validVideo=false;ended=false;paused=false;
    feedback('AXI 已装载 · '+fmt(uploadLog.clocks)+' 周期 · '+uploadLog.writes+' 写 / '+uploadLog.reads+' 读');
    text('#fxTip',tuning.test(editor.value)?
      '预览由独立芯片运行。修改 BOOST_SPEED 后重新编译，或点击「装载并运行」进入主机，用方向键接管。':
      '预览由独立芯片运行。指令和周期按当前帧计数，时长按每秒 30 次更新换算。');
    safeFrame();
    if(ended&&!validVideo){
      showTab('debug');runDebug(false);
    }else{lastView=performance.now();schedule()}
  }

  function buildListing(){
    list.innerHTML=artifact.listing.map(r=>
      '<button class="fxRow" data-pc="'+r.pc+'" aria-pressed="false" title="点击设置或取消断点">'+
      '<span>○</span><span>'+hex(r.pc,3)+'</span><span>'+hex(r.word,4)+'</span>'+
      '<span>'+clean(r.text)+'</span><span>'+r.line+'</span></button>').join('');
    rows=Array.from(list.children);
    const vars=artifact.layout.length?[...artifact.layout]:Array.from({length:30},(_,i)=>
      ({name:'',addr:i*8,size:1,count:8}));
    const watch=$('#fxWatch');
    watch.replaceChildren();
    watches=vars.map(v=>{
      const node=document.createElement('div'),address=document.createElement('i');
      const key=document.createElement('span'),value=document.createElement('b');
      node.classList.toggle('long',v.count>1);
      address.textContent='$'+hex(v.addr);key.textContent=v.name;
      node.title=(v.scope?v.scope+'.':'')+v.name+' @ '+v.addr;
      node.append(address,key,value);watch.append(node);
      return {v,value};
    });
    watch.scrollTop=0;
    if(breakpoint>=rows.length)breakpoint=-1;
    updateBreak();
  }
  let chosen=[];
  function scrollToRow(row){
    if(!row||!list.clientHeight)return;
    const top=row.getBoundingClientRect().top-list.getBoundingClientRect().top;
    if(top<1||top>list.clientHeight-28)list.scrollTop+=top-list.clientHeight*.38;
  }
  function highlightRows(trace){
    for(const el of chosen)el.classList.remove('related');
    chosen=artifact.listing.filter(v=>v.line===line).map(v=>rows[v.pc]);
    for(const el of chosen)el.classList.add('related');
    if(trace)scrollToRow(chosen[0]);
  }
  function updateBreak(){
    for(const btn of list.querySelectorAll('[aria-pressed=true]')){
      btn.setAttribute('aria-pressed','false');btn.firstChild.textContent='○';
    }
    if(rows[breakpoint]){
      rows[breakpoint].setAttribute('aria-pressed','true');
      rows[breakpoint].firstChild.textContent='●';
    }
    text('#fxRamTip',breakpoint<0?'点击指令切换断点':'断点 $'+hex(breakpoint,3)+' · 再点一次取消');
  }
  function renderCPU(v,follow){
    list.querySelector('.active')?.classList.remove('active');
    rows[v.pc]?.classList.add('active');
    if(follow)focusLine(artifact.listing[v.pc]?.line);
    scrollToRow(rows[v.pc]);
    const regs=[['PC',hex(v.pc,3)],['A',hex(v.a)],['X',hex(v.x)],['Z',v.flags&1],['C',v.flags>>1],['SP',v.depth]];
    $('#fxRegisters').innerHTML=regs.map(([k,n])=>'<div><small>'+k+'</small><b>'+n+'</b></div>').join('');
    const tag=v.fault?'TRAP':v.halted?'HLT':v.rc===4&&v.pc===breakpoint?'断点':v.rc===1?'SHOW':v.rc===3?'单步':'就绪';
    text('#fxStop',tag+' · '+fmt(v.instructions)+' 条');
    for(const {v:r,value} of watches){
      const data=Array.from({length:r.count},(_,i)=>{
        const k=r.addr+r.size*i;
        const n=debug.d.ram[k]+(r.size===2?debug.d.ram[k+1]*256:0);
        return r.name?n:hex(n);
      }).join(' ');
      if(data!==value.textContent){
        value.classList.toggle('changed',!!v.instructions);
        value.textContent=data;
      }
    }
  }
  function initDebug(){
    debug??=newChip();
    debug.w.power();debug.d.load(artifact.pkg);debug.d.launch();
    for(const {value} of watches)value.classList.remove('changed');
    try{
      debugState=debug.d.run({stop:artifact.pkg.entry});
      renderCPU(debugState,false);
    }catch(e){reportFault(e,debug)}
  }
  function runDebug(single=false){
    if(!artifact&&!compile())return;
    if(!debugState||debugState.halted||debugState.fault)initDebug();
    if(debugState.fault)return;
    try{
      let v=debugState;
      if(single||v.pc===breakpoint){
        v=debug.d.run({start:!v.running,budget:1});
        if(!single&&v.rc===3&&!v.halted)v=debug.d.run({start:false,stop:breakpoint});
      }else v=debug.d.run({start:!v.running,stop:breakpoint});
      debugState=v;renderCPU(v,true);
      if(!single&&v.rc===3){
        text('#fxStop','预算用尽');feedback('已执行 65,536 条指令，暂停调试。可继续运行。','dirty');
      }else{
        const result=artifact.layout.find(item=>item.name==='result'&&!item.scope);
        const number=result?debug.d.ram[result.addr]+(result.size===2?debug.d.ram[result.addr+1]*256:0):0;
        feedback((v.halted&&result?'result = '+number+' · ':'')+'调试 CPU · '+fmt(v.clocks)+' 周期 · 等待 '+v.wait+' · 私有访问 '+v.local);
      }
    }catch(e){reportFault(e,debug)}
  }
  function assembleAndPreview(){
    if(!compile())return false;
    showTab('preview');return true;
  }
  function launch(){
    if(!artifact||artifact!==previewed){if(!assembleAndPreview())return}
    if(!validVideo){
      // A calculation that halts without SHOW has no video to send to
      // the cabinet. Always take the user back to its RAM and registers.
      showTab('debug');
      if(!frames&&!debugState?.fault)runDebug(false);
      return;
    }
    try{startCartridge(artifact.pkg);panel.close()}
    catch(e){feedback(e.message,'error')}
  }
  function select(id,build=true){
    name=id;example.value=id;
    editor.readOnly=name==='binary';
    opt.disabled=$('#fxSource').disabled=editor.readOnly;
    $('#fxRestore').disabled=!Object.hasOwn(pristine,id);
    editor.value=drafts[id];
    editor.setSelectionRange(0,0);editor.scrollTop=editor.scrollLeft=0;
    dirty();
    if(build)assembleAndPreview();
  }
  function download(ext){
    let data;
    if(ext==='fox')data=editor.value;
    else{
      if(!artifact&&!compile())return;
      data=ext==='bfx'?BFProgram.pack(artifact.pkg):artifact.asm+'\n';
    }
    const link=document.createElement('a');
    link.href=URL.createObjectURL(new Blob([data],{type:ext==='bfx'?'application/octet-stream':'text/plain;charset=utf-8'}));
    link.download=names[name]+'.'+ext;link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),1500);
  }
  async function openFile(file){
    if(!file)return;
    const revision=editRevision;
    try{
      const isCode=/\.fox$/i.test(file.name);
      if(!isCode&&!/\.bfx$/i.test(file.name))throw Error('支持 .fox 源码和 .bfx 程序');
      if(file.size>(isCode?393216:8202))throw Error('文件过大');
      const content=isCode?await file.text():BFProgram.unpack(new Uint8Array(await file.arrayBuffer()));
      if(revision!==editRevision)return;
      const id=isCode?'source':'binary';
      if(!isCode)binary=content;
      names[id]=file.name.slice(0,-4)||'program';
      drafts[id]=isCode?content:Array.from(binary.words,BFMachine.disassemble).join('\n');
      let item=example.querySelector('[value="'+id+'"]');
      if(!item){item=new Option('',id);example.add(item)}
      item.textContent='导入 · '+file.name;
      select(id);
    }catch(e){feedback('无法打开 · '+e.message,'error')}
  }
  function compare(){
    const stats=[FOX_STATS.classic,FOX_STATS.unoptimized,FOX_STATS.boot];
    const labels=['手写汇编','Fox · 关闭优化','Fox · 开启优化'];
    const gain=1-stats[2].clocks/stats[0].clocks;
    text('#fxGain','−'+(100*gain).toFixed(1)+'%');
    $('#fxBars').innerHTML=stats.map((v,i)=>'<div><span>'+labels[i]+'<b>'+fmt(v.clocks)+'</b></span>'+
      '<i style="width:'+v.clocks/stats[0].clocks*100+'%"></i></div>').join('');
    const metrics=[['程序字数','words'],['执行指令','instructions'],['总线等待','wait'],['最慢帧周期','peak'],['总线读写',null]];
    const cells=[['指标','汇编','未优化','已优化'],...metrics.map(([name,key])=>
      [name,...stats.map(v=>fmt(key?v[key]:v.reads+v.writes))])];
    $('#fxTable').innerHTML=cells.map(row=>'<div>'+row.map(s=>'<span>'+s+'</span>').join('')+'</div>').join('');
  }
  function open(){
    clearKeys();$('#openFox').blur();panel.showModal();panel.scrollTop=0;
    $('#fxOpen').blur();
    if(!editRevision){
      if(query.get('cpu')==='turbo')drafts.ridge=pristine.ridge.replace('BOOST_SPEED = 10','BOOST_SPEED = 12');
      select(query.get('example')==='dot'?'dot':'ridge');
      if(query.get('tab')==='compare')showTab('compare');
      if(query.get('tab')==='debug')showTab('debug');
    }else{paint();showTab(view);schedule()}
  }
  $('#openFox').onclick=open;
  editor.addEventListener('scroll',syncScroll);
  for(const evt of ['keyup','click','select','pointerup'])editor.addEventListener(evt,()=>cursor());
  editor.oninput=dirty;
  editor.onkeydown=e=>{
    if(e.key==='Tab'&&!e.shiftKey&&!editor.readOnly){
      e.preventDefault();editor.setRangeText('    ',editor.selectionStart,editor.selectionEnd,'end');dirty();
    }
  };
  panel.addEventListener('keydown',e=>{
    if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();assembleAndPreview()}
    if(e.key.toLowerCase()==='s'&&(e.ctrlKey||e.metaKey)){e.preventDefault();download(editor.readOnly?'bfx':'fox')}
  });
  panel.addEventListener('close',()=>{cancelAnimationFrame(animation);animation=0});
  window.addEventListener('resize',()=>{if(panel.open)syncScroll()});
  $('#fxBuild').onclick=assembleAndPreview;
  $('#fxLaunch').onclick=launch;
  $('#fxOpen').onclick=()=>$('#fxUpload').click();
  $('#fxUpload').onchange=e=>{openFile(e.target.files[0]);e.target.value=''};
  $('#fxSave').onclick=()=>download('bfx');
  $('#fxAsm').onclick=()=>download('asm');
  $('#fxSource').onclick=()=>download('fox');
  $('#fxPlay').onclick=()=>{paused=!paused;playControls();schedule()};
  $('#fxFrame').onclick=()=>{paused=true;safeFrame()};
  $('#fxReplay').onclick=()=>{if(artifact)runPreview()};
  $('#fxTune').onclick=()=>{
    const match=tuning.exec(editor.value);
    if(!match)return;
    const at=match.index+match[0].indexOf(match[1]);
    editor.setRangeText(match[1]==='10'?'12':'10',at,at+2,'select');
    dirty();editor.focus();focusLine(editor.value.slice(0,at).split('\n').length);
    editor.setSelectionRange(at,at+2);
  };
  $('#fxRestore').onclick=()=>{drafts[name]=pristine[name];select(name)};
  example.onchange=()=>select(example.value);
  opt.onchange=()=>{dirty();assembleAndPreview()};
  list.onclick=e=>{
    const row=e.target.closest('.fxRow');if(!row)return;
    const pc=+row.dataset.pc;
    breakpoint=pc===breakpoint?-1:pc;
    updateBreak();focusLine(artifact.listing[pc].line);
  };
  $('#fxSingle').onclick=()=>runDebug(true);
  $('#fxContinue').onclick=()=>runDebug(false);
  $('#fxRestart').onclick=()=>{
    if(!artifact&&!compile())return;
    initDebug();renderCPU(debugState,true);feedback('已重新装载调试芯片 · PC $'+hex(debugState.pc,3));
  };
  $('#fxOld').onclick=()=>{panel.close();startCartridge(null,0)};
  $('#fxNew').onclick=()=>{panel.close();startCartridge(null,1)};
  for(const b of all('[data-fx-view]'))b.onclick=()=>showTab(b.dataset.fxView);
  compare();
  if(query.get('lab')==='fox'&&!$('dialog[open]'))open();
  return {open};
})();
