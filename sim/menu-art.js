({covers,fox})=>{
  const canvas=document.createElement('canvas'),w=320;
  canvas.width=w;canvas.height=405;
  const g=canvas.getContext('2d',{alpha:false,willReadFrequently:true});
  const block=(x,y,w,h,c)=>{g.fillStyle=c;g.fillRect(x,y,w,h)};
  function print(s,x,y,size,color='#fff6da',face='Microsoft YaHei UI',weight='bold'){
    g.fillStyle=color;g.font=weight+' '+size+'px "'+face+'"';g.fillText(s,x,y);
  }
  function band(x,y,w,h,c,d){
    const grad=g.createLinearGradient(x,y,x,y+h);
    grad.addColorStop(0,c);grad.addColorStop(1,d);block(x,y,w,h,grad);
  }
  const accent=['#ff9860','#8ae9fa','#e0aaff','#ffcf67','#ff85b8','#78edc9'];
  const label=['暮色飞驰','月面双打','光轨花园','天空邮差','极光守卫','系统设置'];
  const white='#fff5df',sub='#a5b4d2',green='#75efbf',dark='#121831';
  const paths=new DOMParser().parseFromString(fox,'image/svg+xml').querySelectorAll('path');
  function header(tab){
    band(0,0,320,192,'#1a2341','#0b1022');
    for(let x=1;x<320;x+=6)for(let y=3;y<192;y+=6)block(x,y,1,1,'#263052');
    block(0,0,320,35,'#12192c');block(0,34,320,1,'#36405b');
    g.save();g.translate(13,6);
    for(const p of paths){g.fillStyle=p.getAttribute('fill');g.fill(new Path2D(p.getAttribute('d')))}
    g.restore();
    print('BITFOX',43,24,19,white,'Arial Black','900');
    print('8',122,24,19,'#ff8542','Arial Black','900');
    print(tab?'系统设置':'游戏卡带',239,22,12,sub);
    for(let k=0;k<3;k++)block(292+k*5,18-k*3,3,5+k*3,k===0?'#328374':green);
  }
  header(0);
  const image=g.getImageData(0,0,320,192);
  for(let i=0;i<5;i++){
    const data=atob(covers[i]);
    for(let y=0;y<43;y++)for(let x=0;x<88;x++){
      const row=i<3?Math.floor(y*72/43):y;
      const o=2*(88*row+x),v=data.charCodeAt(o)+256*data.charCodeAt(o+1),p=4*((43+y+(i>=3?75:0))*320+16+i%3*100+x);
      image.data[p]=(v>>>11)*255/31;image.data[p+1]=((v>>>5)&63)*255/63;image.data[p+2]=(v&31)*255/31;
    }
  }
  g.putImageData(image,0,0);
  band(216,118,88,43,'#304965','#19415a');
  for(let i=0;i<3;i++){
    const y=131+i*9;
    block(240,y,40,2,sub);block(240+[10,27,16][i],y-2,6,6,green);
  }
  for(let i=0;i<6;i++){
    const x=16+i%3*100,y=i<3?43:118;
    block(x,y+43,88,20,'#283451');block(x,y+42,88,1,accent[i]);
    print(i===5?'//':'0'+(i+1),x+6,y+57,11,accent[i],'Consolas');
    print(label[i],x+25,y+57,12,white);
  }
  g.save();g.translate(0,192);header(1);
  for(let i=0;i<4;i++){
    const t=41+i*35;
    block(16,t+3,288,25,'#263351');print(['01','02','03','‹'][i],25,t+19,12,i===3?white:green,'Consolas');
    print(['自动操控','扫描线','游戏速度','返回游戏库'][i],50,t+20,12);
    if(i<3)print(['AUTO PLAY','SCANLINES','GAME RATE'][i],132,t+19,10,sub,'Consolas');
    else print('BACK',257,t+19,11,sub,'Consolas');
  }
  g.restore();
  const parts=Array.from(g.getImageData(0,0,320,384).data);
  for(let i=0;i<6;i++){
    const on=i&1;
    block(0,384,44,16,on?'#67e3bc':'#435475');
    print(i<4?(on?'开 启':'关 闭'):(on?'慢 速':'正 常'),9,396,10,on?dark:white);
    parts.push(...g.getImageData(0,384,44,16).data);
  }
  // Choose a 256-entry shared palette with weighted median cuts in RGB565.
  const rgb=[],counts=new Map();
  for(let k=0;k<parts.length;k+=4){
    const v=((parts[k]>>3)<<11)|((parts[k+1]>>2)<<5)|(parts[k+2]>>3);
    rgb.push(v);counts.set(v,(counts.get(v)||0)+1);
  }
  function bucket(colors){
    const range=[0,1,2].map(d=>Math.max(...colors.map(c=>c[d]))-Math.min(...colors.map(c=>c[d])));
    const dim=range.indexOf(Math.max(...range)),wt=colors.reduce((s,c)=>s+c[3],0);
    return {colors,dim,wt,score:range[dim]**2*wt};
  }
  const buckets=[bucket([...counts].map(([k,n])=>[(k>>11)*2,(k>>5)&63,(k&31)*2,Math.sqrt(n),k]))];
  while(buckets.length<256){
    buckets.sort((a,b)=>a.score-b.score);
    const {colors,dim,wt}=buckets.pop();colors.sort((a,b)=>a[dim]-b[dim]);
    let j=0,n=0;while(j<colors.length-1&&n<wt/2)n+=colors[j++][3];
    buckets.push(bucket(colors.slice(0,j)),bucket(colors.slice(j)));
  }
  const map=new Map();
  const palette=buckets.map(({colors,wt},i)=>{
    for(const c of colors)map.set(c[4],i);
    const [r,g,b]=[0,1,2].map(d=>Math.round(colors.reduce((s,c)=>s+c[3]*c[d],0)/wt/(d===1?1:2)));
    return r<<11|g<<5|b;
  });
  return {atlas:rgb.map(c=>map.get(c)),palette};
}
