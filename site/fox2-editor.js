// Only paint visible rows. All user text, including comments and filenames,
// goes through text nodes, never through HTML parsing.
function fox2Editor(onEdit,onBreak){
  const area=$('#xEditor'),gutter=$('#xGutter'),ink=$('#xPaint');
  const names=new Set(['i8','u8','i16','u16','i32','u32','if','else','for','while','void',
    'use','const','return','continue','break','true','false']);
  const opcodes=new Set([...Object.keys(B32.ops),'LI','MOV','J','CALL','RET']);
  const token=/\/\/.*|0x[\da-f]+|0b[01]+|\d+|[a-z_]\w*|[@+*=<>!%-]/ig;
  const asmToken=/;.*|#.*|\/\/.*|0x[\da-f]+|[-+]?\d+|\.?[a-z_]\w*:?/ig;
  const height=22;
  let src=[],asm=false,here=0,broken=0,wrong=0;
  function color(line){
    const row=document.createElement('div');
    let end=0;
    for(const m of line.matchAll(asm?asmToken:token)){
      if(m.index>end)row.append(line.slice(end,m.index));
      const s=m[0],word=s.toUpperCase();
      end=m.index+s.length;
      const cls=/^[;#/]/.test(s)?'cm':/^[+-]?\d/.test(s)?'num':
        asm?(opcodes.has(word)?'fn':/^(R\d+|SP|LR|FP|ZERO)$/.test(word)?'sym':'kw'):
        names.has(s)?'kw':/^\s*\(/.test(line.slice(end))?'fn':
        /^[A-Z_]+$/.test(s)?'sym':/^\W/.test(s)?'op':'';
      if(cls){
        const span=document.createElement('span');span.className=cls;span.textContent=s;row.append(span);
      }else row.append(s);
    }
    row.append(line.slice(end));return row;
  }
  function paint(){
    const top=area.scrollTop,first=Math.floor(top/height);
    const visible=Math.min(src.length,first+2+Math.ceil(area.clientHeight/height));
    const shift=top%height,fg=document.createDocumentFragment(),fi=document.createDocumentFragment();
    for(let i=first;i<visible;i++){
      const row=i+1,num=document.createElement('div'),line=color(src[i]);
      num.dataset.row=row;num.textContent=row;
      if(row===broken)num.classList.add('xBreakLine');
      if(row===here){num.classList.add('xHere');line.classList.add('xHere')}
      if(row===wrong)line.classList.add('xWrong');
      num.style.transform='translateY(-'+shift+'px)';
      line.style.transform='translate(-'+area.scrollLeft+'px,-'+shift+'px)';
      fg.append(num);fi.append(line);
    }
    gutter.replaceChildren(fg);ink.replaceChildren(fi);
  }
  function point(row,follow=true,error=false){
    here=row;wrong=error?row:0;
    if(follow&&row){
      const y=(row-1)*height;
      if(y<area.scrollTop||y+height+28>area.scrollTop+area.clientHeight)
        area.scrollTop=Math.max(0,y-area.clientHeight*.3);
    }
    paint();
  }
  function display(str,assembly,lock=false){
    asm=assembly;here=broken=wrong=0;
    area.readOnly=lock;
    area.value=str;area.scrollTop=area.scrollLeft=0;
    area.setAttribute('aria-label',lock?(asm?'编译生成的 B32 汇编':'Fox 标准库只读源码'):asm?'B32 汇编源码':'Fox 2.0 源码');
    src=area.value.split('\n');paint();
  }
  area.oninput=()=>{
    if(area.readOnly)return;
    src=area.value.split('\n');here=wrong=broken=0;
    onEdit(area.value);paint();
  };
  area.onkeydown=e=>{
    if(e.key==='Tab'&&!e.shiftKey&&!area.readOnly){
      e.preventDefault();area.setRangeText('    ',area.selectionStart,area.selectionEnd,'end');
      area.dispatchEvent(new Event('input'));
    }
  };
  area.onscroll=paint;
  gutter.onclick=e=>{if(e.target.dataset.row)onBreak(Number(e.target.dataset.row))};
  gutter.onwheel=e=>{area.scrollTop+=e.deltaY;e.preventDefault()};
  new ResizeObserver(paint).observe(area);
  return {point,paint,display,area,
    reveal(index){if(index>=0){area.scrollTop=index*height;paint()}},
    mark(row){broken=row;paint()},
    cursor(){return area.value.slice(0,area.selectionStart).split('\n').length}};
}
