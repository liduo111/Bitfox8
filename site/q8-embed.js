// Lazy launch keeps the original console and all older workbenches available.
(()=>{
  const dlg=$('#q8Lab'),frame=$('#q8View');
  function open(){
    clearKeys();
    if(!dlg.open)dlg.showModal();
    if(!frame.hasAttribute('srcdoc')){
      const search=query.get('lab')==='quad'?location.search:'';
      frame.srcdoc=Q8_PAGE.replace('<html lang="zh-CN">','<html lang="zh-CN" data-query="'+encodeURIComponent(search)+'">');
    }
    frame.focus();
  }
  $('#openQ8').onclick=open;
  window.addEventListener('message',e=>{
    if(e.source===frame.contentWindow&&e.data==='q8-close'&&dlg.open)dlg.close();
  });
  dlg.addEventListener('close',()=>{
    frame.contentWindow.postMessage('q8-pause','*');
    $('#openQ8').focus({preventScroll:true});
  });
  if(query.get('lab')==='quad'&&!$('dialog[open]'))open();
})();
