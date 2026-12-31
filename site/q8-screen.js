// Output, ownership and timing come from the readback and bus monitor.
// These functions set only display colours and geometry.
const Q8Screen=(()=>{
  const colors=['#5ce0bc','#ffa36c','#8cafff','#ffd563'],empty='#1a323c';
  const ramps=[['#16354b','#448eae','#72e1d6','#ffe899','#ff815d','#c96188','#899eff','#08151e'],
    ['#224752','#3fd6b5','#85ebd4','#ffdc89','#fa8563']];
  const parse=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16));
  const tables=ramps.map(stops=>Array.from({length:256},(_,i)=>{
    const p=i*(stops.length-1)/255,k=Math.min(stops.length-2,Math.floor(p)),a=parse(stops[k]),b=parse(stops[k+1]);
    return '#'+a.map((v,j)=>Math.round(v+(b[j]-v)*(p-k)).toString(16).padStart(2,'0')).join('');
  }));
  function prepare(canvas){
    const w=canvas.clientWidth||500,h=canvas.clientHeight||300,d=Math.min(window.devicePixelRatio||1,2);
    const width=Math.round(d*w),height=Math.round(d*h);
    if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height}
    const c=canvas.getContext('2d');c.setTransform(d,0,0,d,0,0);c.clearRect(0,0,w,h);c.imageSmoothingEnabled=false;
    function text(s,x,y,fill='#a7c2c5',align='left',size=11){
      c.fillStyle=fill;c.font='500 '+size+'px "Cascadia Mono",Consolas,monospace';c.textAlign=align;c.textBaseline='middle';c.fillText(s,x,y);
    }
    function rect(x,y,a,b,fill){c.fillStyle=fill;c.fillRect(x,y,a,b)}
    function select(x,y,a,b){
      c.strokeStyle='#09161c';c.lineWidth=3;c.strokeRect(x-1,y-1,a+2,b+2);
      c.strokeStyle='#fff';c.lineWidth=1.5;c.strokeRect(x-1,y-1,a+2,b+2);
    }
    return {w,h,c,text,rect,select};
  }
  function output(canvas,probe,r,u){
    const {w,h,c,text,rect,select}=prepare(canvas);
    const {t,mode,cycle,fmt,selected,hex}=u;
    const {stats:s,raw,ticks,owners,hidden,hiddenOwners,hiddenTicks,input}=r;
    const task=s.task,nn=task==='digits'||task==='latency',total=s.clocks;
    const split=task==='latency',batch=nn&&raw.length>12;
    const index=selected,probeAt=task==='team'?32+index:batch?12*index+11:nn?10:index;
    const show=i=>ticks[i]&&ticks[i]<=cycle;
    const current=show(probeAt),color=i=>colors[owners[i]-1]||'#89a2ab';
    const shade=i=>tables[1][Math.round(255*ticks[i]/total)]||empty;
    const paint=(i,value)=>!show(i)?empty:mode==='owners'?color(i):mode==='time'?shade(i):value;
    let hit=()=>null;
    if(task==='matrix'||task==='fractal'||batch){
      const matrix=task==='matrix',n=batch?raw.length/12:raw.length;
      const cols=batch?(n>50?50:Math.min(n,5)):128,rows=Math.ceil(n/cols);
      const scale=Math.min((w-24)/cols,(h-26)/rows);
      const width=Math.floor(cols*scale),height=Math.floor(rows*scale);
      const x=Math.round((w-width)/2),y=Math.round((h-height)/2);
      const surface=document.createElement('canvas');surface.width=cols;surface.height=rows;
      const g=surface.getContext('2d'),pixels=g.createImageData(cols,rows),data=pixels.data;
      const cache=new Map();
      for(let i=0;i<n;i++){
        const at=batch?12*i+11:i;
        let base;
        if(matrix){
          const a=Math.min(1,Math.sqrt(Math.abs(raw[i])/140000));
          base=tables[1][Math.round(117+Math.sign(raw[i])*a*117)];
        }else if(batch){
          const miss=n===2000&&raw[at-1]!==Math.floor(i/200);
          base=miss?'#ff774c':tables[1][35+raw[at-1]*12];
        }else{
          const iter=raw[i];
          base=iter===48?'#060f19':tables[0][Math.round(245*Math.pow(Math.min(1,Math.max(0,(iter-1)/48)),.56))];
        }
        const code=paint(at,base);
        if(!cache.has(code))cache.set(code,parse(code));
        const rgb=cache.get(code);
        const intensity=matrix&&mode==='owners'&&show(at)?
          Math.min(1,.4+.6*Math.sqrt(Math.abs(raw[i])/112000)):1;
        data[4*i]=rgb[0]*intensity;data[4*i+1]=rgb[1]*intensity;data[4*i+2]=rgb[2]*intensity;data[4*i+3]=255;
      }
      g.putImageData(pixels,0,0);
      rect(x-1,y-1,width+2,height+2,'#36505b');
      c.drawImage(surface,x,y,width,height);
      if(matrix&&mode==='owners'){
        for(let i=1;i<8;i++){
          rect(x+width*i/8,y,1,height,'#14363824');rect(x,y+height*i/8,width,1,'#14363824');
        }
        // Locate each marker on a cell actually owned by that core, even
        // for thin stripes or noncontiguous dynamic chunks.
        for(let j=1;j<=s.cores;j++){
          let cx=0,cy=0,n=0;
          for(let i=0;i<owners.length;i++)if(owners[i]===j&&show(i)){cx+=i%128;cy+=i>>7;n++}
          if(n<100)continue;
          let close=Infinity,at=0;
          for(let i=0;i<owners.length;i++)if(owners[i]===j&&show(i)){
            const distance=(i%128-cx/n)**2+((i>>7)-cy/n)**2;
            if(distance<close){close=distance;at=i}
          }
          const a=x+width*(at%128+.5)/128,b=y+height*((at>>7)+.5)/128;
          rect(a-17,b-12,34,24,'#102129ef');text('H'+(j-1),a,b,colors[j-1],'center',14);
        }
      }
      if(batch&&n===2000){
        for(let i=1;i<10;i++)rect(x,y+height*i/10,width,1,'#101f25bb');
        if(mode==='values')for(let i=0;i<n;i++){
          if(raw[12*i+10]===Math.floor(i/200)||!show(12*i+11))continue;
          rect(x+(i%cols)*width/cols,y+Math.floor(i/cols)*height/rows,width/cols,height/rows,'#ff643e');
        }
      }
      const location=(col,row)=>[x+col*width/cols,y+row*height/rows];
      select(...location(index%cols,Math.floor(index/cols)),width/cols,height/rows);
      text(batch?'0':'0,0',x,y-8);text(batch?fmt(n-1):cols+' × '+rows,x+width,y-8,'#9cbac2','right');
      hit=(mx,my)=>{
        const col=Math.floor((mx-x)*cols/width),row=Math.floor((my-y)*rows/height);
        const i=col+row*cols;
        return col>=0&&col<cols&&row>=0&&i<n?i:null;
      };
    }else if(task==='signal'){
      const a=new Int32Array(input.buffer),samples=1024,left=w<360?40:49,bottom=13,slot=(h-bottom)/5;
      const labels=['ADC','FIR','Δ','ENV','TRIG'],span=w-left-4;
      for(let j=0;j<5;j++){
        const center=(j+.5)*slot;
        rect(left,j*slot,span,slot-3,j%2?'#12272f':'#152c34');
        rect(left,center,span,1,'#304954');
        text(labels[j],1,center,j?colors[j-1]:'#abc4cc');
        let last=null;
        for(let i=0;i<samples;i++){
          const pos=(j-1)*1024+i;
          if(j&&!show(pos)){last=null;continue}
          const x=left+span*i/1023,value=j?raw[pos]:a[2+i],y=center-value*slot/3840;
          if(last){
            c.beginPath();c.strokeStyle=j?paint(pos,colors[j-1]):'#8ca3af';c.lineWidth=1.4;c.moveTo(...last);c.lineTo(x,y);c.stroke();
          }
          last=[x,y];
        }
      }
      const x=left+span*(index%1024)/1023;
      rect(x,0,1.4,h-bottom,'#f8fdfa');text('0',left,h-6);text('1023',w-4,h-6,'#9ab5bd','right');
      hit=(x,y)=>Math.max(0,Math.min(3,Math.floor(y/slot)-1))*1024+Math.min(1023,Math.max(0,Math.round((x-left)/span*1023)));
    }else if(nn){
      // Each private SW or shared QSW writes four adjacent activations.
      // Reveal the group on its store cycle, even before the logits exist.
      text('64  →  24',4,14);
      for(let j=0;j<24;j++){
        const space=(w-10)/24;
        rect(4+j*space,32,Math.max(1,space-2),h*.22,empty);
        const size=h*.22*hidden[j]/127;
        const group=j>>2,stamp=hiddenTicks[group];
        if(stamp&&stamp<=cycle){
          const ink=mode==='owners'?colors[hiddenOwners[group]-1]:
            mode==='time'?tables[1][Math.round(255*stamp/total)]:'#6fdabe';
          rect(4+j*space,32+h*.22-size,Math.max(1,space-2),size,ink);
          rect(4+j*space,32+h*.22,Math.max(1,space-2),2,ink);
        }
        if(index===j+10)rect(4+j*space,27,space-2,2,'#fff');
      }
      text('24  →  10',4,h*.22+53);
      const best=Math.max(...Array.from(raw.slice(0,10),Math.abs),1),axis=h*.665;
      rect(5,axis,w-9,1,'#67828e');
      for(let j=0;j<10;j++){
        const a=(w-12)/10,x=6+j*a;
        const level=raw[j]*h*.205/best;
        if(show(j))rect(x,axis-level,Math.max(2,a-4),level,paint(j,current&&j===raw[10]?'#ffaf6b':'#67cbb4'));
        text(j,x+a*.5-2,h-14,j===index?'#fff':j===raw[10]&&current?'#ffaf6b':'#a6c6cf','center',13);
      }
      hit=(x,y)=>y<h*.22+42?10+Math.max(0,Math.min(23,Math.floor((x-4)*24/(w-10)))):
        Math.min(9,Math.max(0,Math.floor((x-6)*10/(w-12))));
    }else{
      const team=task==='team',cols=team?Math.min(8,w<325?4:8):8,rows=Math.ceil((team?31:64)/cols);
      const dx=w/cols,dy=(h-22)/rows;
      text(team?'31 JOBS  /  TICKET ORDER':'XRAM  /  0x0000 – 0x00ff',4,9);
      for(let i=0;i<(team?31:64);i++){
        const p=team?32+i:i,x=(i%cols)*dx+2,y=22+Math.floor(i/cols)*dy+2;
        const fill=paint(p,team?color(p):'#416b79');
        rect(x,y,dx-4,dy-4,fill);
        if(show(p))text(team?raw[p]&65535:(raw[p]>>>0).toString(16).slice(-4),x+dx/2-2,y+dy/2-2,
          team||mode==='owners'?'#0d242c':'#fff','center',Math.max(9,Math.min(15,dx/3.6)));
        if(index===i)select(x,y,dx-4,dy-4);
      }
      hit=(x,y)=>{const k=Math.floor(x/dx)+cols*Math.floor((y-22)/dy);return k>=0&&k<(team?31:64)?k:null};
    }
    probe.replaceChildren();
    function add(tag,str,cls){
      const el=document.createElement(tag);if(cls)el.className=cls;el.textContent=str;probe.append(el);return el;
    }
    function pair(k,v,col){
      const item=add('div',k,'kv'),b=document.createElement('b');
      b.textContent=v;if(col)b.style.color=col;item.append(b);
    }
    function digit(i){
      const canvas=add('canvas','');canvas.width=canvas.height=8;canvas.setAttribute('aria-label',t('输入灰度图','Input image'));
      const g=canvas.getContext('2d'),px=new Uint8Array(input.buffer,2048+i*64,64);
      for(let j=0;j<64;j++){
        const alpha=px[j]/63;g.fillStyle='rgb('+[18+212*alpha,43+208*alpha,54+180*alpha].map(Math.floor).join(',')+')';
        g.fillRect(j%8,j>>3,1,1);
      }
    }
    const dash='—';
    if(nn){
      const sample=batch?index:0;
      add('span','BXF9  /  '+(batch?sample:split?u.index:0),'label');digit(sample);
      const value=raw[sample*12+10];
      add('strong',t('预测 ','Class ')+(current?value===10?'∅':value:dash));
      if(batch&&s.correct!==null){
        pair(t('标签','Label'),Math.floor(sample/200));pair(t('吻合','Correct'),fmt(s.correct)+' / 2,000');
        const button=add('button',t('下一张错例 →','Next miss →'));
        button.onclick=()=>{for(let j=1;j<=2000;j++){const next=(sample+j)%2000;if(raw[next*12+10]!==Math.floor(next/200)){u.pick(next);return}}};
      }else if(!batch){
        if(index<10)pair(t('分数 ','Score ')+index,show(index)?fmt(raw[index]):dash);
        else{
          const stamp=hiddenTicks[(index-10)>>2];
          pair(t('激活值 ','Hidden ')+(index-10),stamp&&stamp<=cycle?fmt(hidden[index-10]):dash);
        }
      }
    }else{
      const label=task==='matrix'?'C['+(index>>7)+', '+(index%128)+']':
        task==='fractal'?'X '+(index%128)+'  /  Y '+(index>>7):
        task==='signal'?['FIR','Δ','ENV','TRIG'][index>>10]+'['+(index%1024)+']':
        task==='team'?'JOB '+index:hex(index*4);
      add('span',label,'label');
      add('strong',current?task==='team'?'#'+(raw[probeAt]&65535):fmt(raw[probeAt]):dash);
      if(task==='signal')pair('ADC',new Int32Array(input.buffer)[2+index%1024]);
      if(task==='team')pair('Σ i²',cycle===total?fmt(raw[0]):dash);
      if(task==='fractal')pair(t('迭代上限','Iteration cap'),'48');
      if(task==='matrix')pair('INT8 × INT8','INT32');
      if(task==='custom')pair('u32',current?String(raw[index]>>>0):dash);
    }
    const activation=nn&&!batch&&index>=10,group=(index-10)>>2,at=nn&&!batch?index:probeAt;
    const stamp=activation?hiddenTicks[group]:ticks[at],writer=(activation?hiddenOwners[group]:owners[at])-1;
    const visible=stamp&&stamp<=cycle;
    pair(t('写入核','Writer'),visible?'H'+writer:dash,visible?colors[writer]:undefined);
    pair(t('写入拍','Clock'),visible?fmt(stamp):dash);
    const legend=add('div','','legend');
    if(mode==='owners'||task==='team'){
      for(let i=0;i<s.cores;i++){
        const item=document.createElement('span'),mark=document.createElement('i');
        mark.className='dot';mark.style.background=colors[i];item.append(mark,'H'+i);legend.append(item);
      }
    }else if(mode==='time'||task==='matrix'){
      legend.style.cssText='height:7px;border-radius:2px;min-width:100px;background:linear-gradient(90deg,'+ramps[1].join(',')+')';
      pair(mode==='time'?t('较早','Early'):t('负','Negative'),mode==='time'?t('较晚','Late'):t('正','Positive'));
    }
    if(task==='matrix'&&mode==='owners')add('p',t('颜色代表写入核，亮度表示绝对值大小。','Hue shows the writer, brightness the magnitude.'));
    else if(batch&&s.correct!==null&&mode==='values')add('p',t('橙色代表预测错误。移动或轻触可查看输入。','Orange marks misclassifications. Hover or tap to inspect.'));
    else add('p',t('在图中移动或轻触，检查写回值。','Hover or tap to inspect a write.'));
    return hit;
  }
  return {colors,prepare,output};
})();
