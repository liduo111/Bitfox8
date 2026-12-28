// Original 512 x 128 RGB565 panorama. Build-time art only. The camera
// and all perspective, track, vehicles and HUD are Verilog operations.
module.exports=function panorama(){
  const W=512,H=128,pixels=Array(W*H);
  const rgb=s=>[0,2,4].map(k=>parseInt(s.slice(k,k+2),16));
  const mix=(a,b,t)=>a.map((v,i)=>v+(b[i]-v)*Math.min(1,Math.max(0,t)));
  let state=617901;
  function rand(n){state=(Math.imul(1664525,state)+1013904223)>>>0;return Math.floor(n*(state/4294967296))}
  function dot(x,y,c){
    if(x<0||x>=W||y<0||y>=H)return;
    pixels[x+y*W]=typeof c==='string'?rgb(c):c;
  }
  function box(x,y,w,h,c){for(let i=0;i<w;i++)for(let j=0;j<h;j++)dot(x+i,y+j,c)}
  function line(x,y,u,v,c){
    const n=Math.max(Math.abs(x-u),Math.abs(y-v),1);
    for(let i=0;i<=n;i++)dot(Math.round(x+(u-x)*i/n),Math.round(y+(v-y)*i/n),c);
  }
  function mountain(nodes,base,light,shadow){
    for(let j=1;j<nodes.length;j++){
      let [x0,y0]=nodes[j-1],[x1,y1]=nodes[j];
      for(let x=x0;x<x1;x++){
        let y=Math.round(y0+(y1-y0)*(x-x0)/(x1-x0));
        box(x,y,1,base-y,y1<y0?light:shadow);
      }
    }
  }
  const sunX=218,sunY=44;
  const stops=[[0,'182458'],[15,'464398'],[28,'a960aa'],[44,'f48985'],[61,'ffca86'],
               [67,'ffd797'],[68,'63c4ca'],[81,'328db3'],[107,'195880'],[128,'113660']];
  for(let y=0;y<H;y++){
    const h=stops.findIndex(p=>p[0]>y),[a,A]=stops[h-1],[b,B]=stops[h];
    let band=mix(rgb(A),rgb(B),(y-a)/(b-a));
    for(let x=0;x<W;x++){
      let dx=x-sunX,dy=y-sunY,k=dx*dx+dy*dy;
      let c=mix(band,rgb('ffcd80'),Math.exp(-dx*dx/6300-dy*dy/1000)*0.7);
      if(y<67){
        if(k<23*23) c=mix(rgb('fffdda'),rgb('ffb856'),(y-30)/39);
        if(k<23*23&&[47,52,53,58,59,60].includes(y))c=mix(c,band,.55);
        if(y<23&&rand(450)===7)c=rgb('fce8c3');
      }else{
        const d=y-67;
        c=mix(c,rgb('ffd397'),Math.exp(-dx*dx/(600+40*d))*.56);
      }
      dot(x,y,c);
    }
  }
  // Long high-altitude clouds broken by sunlit shards.
  for(const [x,y,w] of [[15,23,110],[82,33,77],[251,32,103],[301,22,100],[410,39,136],[154,45,43],[236,43,41]]){
    let paint=y>35?'ffcb93':y>25?'fc9d92':'c674a5';
    for(let k=0;k<18;k++){
      const t=rand(w-15),z=Math.round(8*Math.sin(Math.PI*t/w));
      const h=1+rand(z+1);
      box(x+t,y-h,18+rand(14),h,paint);
    }
    box(x-10,y,w+14,1,'ffd49e');box(x+11,y+3,Math.round(w*.54),1,'fba592');
  }
  for(let j=0;j<3;j++){
    let x=-25,chain=[];
    while(x<W+60){chain.push([x,Math.round(53+3*j+rand(10)-Math.min(22,Math.abs(x-218)*.12)*(.4+rand(6)/8))]);x+=11+rand(28)}
    mountain(chain,69,['e28b8c','ae729e','755e97'][j],['bf7fa3','996b9b','6b568d'][j]);
  }
  // Harbor skyline, arc towers and lights.
  for(let x=0;x<W;){
    let w=2+rand(7),h=2+rand(7)+Math.round(17*Math.pow(Math.sin(x*.019+.2),8));
    if(Math.abs(x-sunX)<33)h=2+rand(4);
    const c=['584879','535084','4f477b','715487'][rand(4)];
    box(x,68-h,w,h,c);
    box(x,68-h,w,1,'ffa68a');
    if(h>11){
      box(x+1,64-h,1,5,c);dot(x+1,64-h,'ffcd90');
      if(rand(2)===1)box(x+w-1,68-h,1,h,'8e729f');
    }
    for(let y=70-h;y<67;y+=3)if(rand(4)===1)box(x+1,y,Math.max(1,w-2),1,'ffb184');
    x+=w+rand(3);
  }
  for(let i=0;i<1180;i++){
    let x=rand(512),y=68+rand(60),len=1+rand(9);
    const glint=Math.abs(x-sunX)<rand(22)+(y-68)*.5;
    const c=glint?(rand(2)?'ffcd87':'ffe7a3'):(rand(2)?'64ced2':'377eac');
    box(x,y,len,1,mix(pixels[x+W*y],rgb(c),glint?.92:.15+rand(45)*.01));
  }
  for(let x of [50,112,360,460]){
    const y=69+rand(10),h=8+rand(9);
    line(x,y,x,y-h,'fff2d6');
    for(let j=1;j<h;j++)box(x-Math.floor(j*.53),y-h+j,Math.floor(j*.53),1,'ffe0b6');
    line(x+2,y-h+3,x+7,y-1,'ffe0b6');
    box(x-8,y,17,1,'172e5a');box(x-6,y+1,12,1,'304778');
  }
  // Edge cliffs, sea stacks and the suspension bridge.
  for(let x of [10,354]){
    const y=65;
    for(let i=-10;i<=144;i++){
      const k=((i%82)+82)%82;
      dot(x+i,y-6-Math.round((k-41)**2/89),'47396b');
      if(k%6===0)box(x+i,y-6-Math.round((k-41)**2/89),1,6+Math.round((k-41)**2/89),'504578');
    }
    box(x-14,65,165,2,'372e5a');box(x-14,64,165,1,'ffbe86');
    for(let j=0;j<=1;j++){
      box(x+82*j-1,37,4,36,'393462');
      box(x+82*j+2,38,1,26,'e59991');box(x+82*j,34,1,4,'fff0b5');
    }
  }
  mountain([[0,50],[34,35],[55,47],[72,61],[91,58],[117,73],[137,78],[158,86]],87,'544071','373666');
  mountain([[379,82],[398,74],[415,68],[446,71],[470,46],[501,33],[512,47]],85,'493b73','2a3365');
  // Small birds in the gap between the clouds.
  for(const [x,y] of [[173,27],[180,25],[189,28],[279,39],[285,37]]){
    dot(x,y,'443567');dot(x-1,y-1,'443567');dot(x+1,y-1,'443567');
  }
  return pixels;
};
