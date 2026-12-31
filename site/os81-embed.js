// The same offline workbench can also run inside the main console.
(()=>{
  const dialog=$('#systemLab'),frame=$('#systemView'),button=$('#openSystem');
  function open(){
    clearKeys();
    if(!dialog.open)dialog.showModal();
    if(!frame.hasAttribute('srcdoc')){
      const search=query.get('lab')==='system'?location.search:'';
      frame.srcdoc=SYSTEM_PAGE.replace('<html lang="zh-CN">',
        '<html lang="zh-CN" data-query="'+encodeURIComponent(search)+'">');
    }
    frame.focus();
  }
  button.onclick=open;
  window.addEventListener('message',e=>{
    if(e.source===frame.contentWindow&&e.data==='close-system'&&dialog.open)dialog.close();
  });
  dialog.addEventListener('close',()=>{
    frame.contentWindow.postMessage('pause-system','*');button.focus({preventScroll:true});
  });
  if(query.get('lab')==='system'&&!$('dialog[open]'))open();
})();
