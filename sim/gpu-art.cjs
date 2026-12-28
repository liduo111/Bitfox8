// Offline art for the GPU. Five 160x96 pixel backdrops, 32 sprites 32x16.
// The first three sprites reuse the V4.1 aircraft, pilot ship and drone.
const fs=require('node:fs');
const rgb=c=>((c>>8)&0xf800)|((c>>5)&0x7e0)|((c>>3)&31);
const save=(n,data,w)=>fs.writeFileSync('rtl/'+n+'.mem',Array.from(data,x=>x.toString(16).padStart(w,'0')).join('\n')+'\n');
module.exports={rgb,save};
const sheet=new Uint16Array(32*512),frames=new Uint16Array(160*96*5);
sheet.set(fs.readFileSync('rtl/actors.mem','utf8').trim().split(/\s+/).map(x=>parseInt(x,16)));
let seed=803,p=0;
function rand(n){seed=Math.imul(seed,1664525)+1013904223>>>0;return (seed>>>8)%n}
function box(x,y,w,h,c){
  for(let t=Math.max(y,0);t<Math.min(96,y+h);t++)
    if(x+w>0&&x<160)frames.fill(rgb(c),p+t*160+Math.max(0,x),p+t*160+Math.min(x+w,160));
}
function mix(a,b,f){
  return [0,8,16].reduce((r,i)=>r|(Math.round(((a>>i)&255)*(1-f)+((b>>i)&255)*f)<<i),0);
}
function fade(y,h,a,b){
  for(let i=0;i<h;i++)box(0,y+i,160,1,mix(a,b,i/h));
}
function circle(x,y,r,c){
  for(let i=-r;i<=r;i++){
    const k=Math.floor(Math.sqrt(r*r-i*i));box(x-k,y+i,2*k+1,1,c);
  }
}
function stars(n,h){
  for(let i=0;i<n;i++){
    const x=rand(160),y=rand(h);
    if(i%19===0){box(x-1,y,3,1,0x8097d3);box(x,y-1,1,3,0x8097d3)}
    box(x,y,1,1,i%3?0x829cdd:0xfef7fb);
  }
}
function skyline(y,m,light,dark){
  for(let x=-2;x<160;){
    const w=3+rand(8),h=4+rand(m);
    box(x,y-h,w,h,dark);box(x,y-h,w,1,light);
    box(x+1,y-h-3,1,3,dark);
    for(let j=3;j<h;j+=3)for(let u=1;u<w-1;u+=2)
      if(rand(3)===1)box(x+u,y-h+j,1,1,light);
    x+=w+rand(2);
  }
}
fade(0,47,0x1c0f61,0xee3f83);stars(85,37);
for(let j=-18;j<=18;j++){
  const w=Math.floor(Math.sqrt(324-j*j));
  if(j<0||j%4!==1)box(80-w,28+j,2*w+1,1,mix(0xffed7a,0xff3978,(j+18)/36));
}
skyline(47,14,0xb762ed,0x452070);skyline(49,9,0x00e8f2,0x150e3f);
fade(49,47,0x422764,0x141738);
for(let i=0;i<47;i++){
  const w=44+(i>>1);
  box(80-w,49+i,2*w,1,i%6?0x292146:0x432864);
  for(let x of [77-w,80+w])box(x,49+i,3,1,i%8<4?0xff547f:0xe5abfe);
}
p+=15360;
fade(0,96,0x070f28,0x10778b);stars(205,90);
for(let r=37;r>=29;r--)circle(64,51,r,mix(0x57e7db,0x14465e,(r-29)/8));
circle(64,51,28,0x1d4761);circle(70,49,26,0x10273d);
for(let i=0;i<120;i++)box(8+i,70-(i>>2),2,1,i<35||i>82?0x91ebd5:0x22868a);
for(let y of [10,85]){box(13,y,134,1,0x34abae);box(26,y,12,1,0xc7ffdc);box(122,y,12,1,0xc7ffdc)}
p+=15360;
fade(0,96,0x100c2a,0x1c1441);
for(let i=0;i<160;i+=8)box(i,0,1,96,0x261b48);
for(let i=0;i<96;i+=8)box(0,i,160,1,0x261b48);
for(let r of [15,30,45])for(let n=0;n<360;n+=2)box(80+Math.round(r*Math.sin(n*Math.PI/180)),48+Math.round(r*Math.cos(n*Math.PI/180)),1,1,0x393263);
box(80,0,1,96,0x534064);box(0,48,160,1,0x534064);
p+=15360;
fade(0,66,0x9e64b2,0xffb679);circle(109,38,21,0xffb080);circle(109,38,17,0xffe6ab);
for(let i=0;i<50;i++)box(rand(160),15+rand(45),3+rand(14),1,0xffb6a6);
for(let k=0;k<2;k++)for(let x=0;x<160;x++){
  const y=52+7*k+Math.floor(Math.sin(x/11+3*k)*5+Math.cos(x/6)*4)+rand(3);
  box(x,y,1,70-y,k?0x67376e:0xbe5d82);
}
fade(67,29,0xe77688,0x442964);
for(let i=0;i<240;i++){
  const x=rand(160),y=68+rand(28);
  box(x,y,rand(7)+1,1,Math.abs(x-109)<14?0xffd480:0xf69599);
}
for(const [x,y] of [[12,81],[72,73],[142,86]]){
  box(x,y,12,2,0x251841);box(x+5,y-9,1,10,0x251841);
  for(let j=0;j<7;j++)box(x+6,y-8+j,j+1,1,0xffe8b5);
}
p+=15360;
fade(0,81,0x090c31,0x258fc4);stars(160,64);
circle(118,32,21,0x95e6ff);circle(121,30,18,0xc2fff9);
for(let x=0;x<160;x++){
  const y=48+Math.floor(9*Math.sin(x/13)+6*Math.sin(x/4))+rand(3);
  box(x,y,1,75-y,0x21477c);box(x,y,1,3,0x85dae5);
}
skyline(81,17,0x4ccad5,0x122963);skyline(81,10,0xff9a68,0x15133d);
fade(81,15,0x274688,0x100f36);
for(let y of [81,84,89,95])box(0,y,160,1,0x39aebf);
const palette={k:0x090e2c,v:0x483277,b:0x236cff,c:0x30efff,w:0xfffee5,p:0xfc3174,o:0xff9454,y:0xffe05d,r:0x950e52};
function icon(id,rows){
  rows.forEach((row,y)=>[...row].forEach((ch,x)=>{
    if(ch==='.'){return}
    if(!palette[ch]||x>=32||y>=16)throw Error(row);
    sheet[id*512+y*32+x+Math.floor((32-row.length)/2)]=rgb(palette[ch]);
  }));
}
icon(3,[
 '........kkkkkkkkkkkkkk........',
 '.......kppppwwwwppppppk.......',
 '......kkkccccccccccckkkk......',
 '.....kpkvbbbbbbbbbbvvkppk.....',
 '...kkprkkkkkkkkkkkkkkrppkkk...',
 'kkkpppppppoooooooopppppppppkkk',
 'kwwwwwwwwwwwwwwwwwwwwwwwwwwwwk',
 '.krrrkkkkkkkkkkkkkkkkkkkrrrrk.',
 '.kppkwwwoyyykppppkyyyowwwkppk.',
 '.krrkpppppppkrrrrkpppppppkrrk.',
 '.kkkkkkkkkkkwwwwwwkkkkkkkkkkk.',
 '.kvvkkkcckkkkkkkkkkkkcckkkvvk.',
 '..kkkkkwwkkk......kkkwwkkkkk..',
 '..kkk..cc............cc..kkk..',
 '.......b..............b.......']);
icon(4,['...........','.....w.....','....wcw....','...wcccw...','..wcccccw..','.wcwwwcbcw.','wcwwcccbcbw','.wcccbbbbw.','..wcbbbbw..','...wbbbw...','....wbw....','.....w.....']);
icon(5,['...........','....ppp....','..pprrrpp..','.pwwrrrwwp.','prrwwrwwrrp','prrrwwwrrrp','prrrwwwrrrp','prrwwrwwrrp','.pwwrrrwwp.','..pprrrpp..','....ppp....']);
icon(6,['......','...cw.','..cw..','.cw...','cw....','.cw...','..cw..','...cw.']);
icon(7,['...y.....y...','....w...w....','.y....y....y.','..w..ywy..w..','...yywwwyy...','..ywwwwwwwy..','...yywwwyy...','..w..ywy..w..','.y....y....y.','....w...w....','...y.....y...']);
icon(8,['.........','.........','.........','...www...','..wwwwy..','.wwwyyyo.','.wwyyyyy.','.wyyyyyo.','..yyyyo..','...ooo...']);
icon(9,['........wwwwwww..........','......wwwwwwwwww.........','.....wwwwwwwwwwww....ww..','..wwwwwwwwwwwwwwwwwwwwww.','wwwwwwwwwwwwwwwwwwwwwwwww']);
icon(10,['............','............','............','............','kkkkkkkkkkkk','kywwwwwwwwyk','kwoywwwwyowk','kwwoywwyowwk','kwwwoyyowwwk','kwwwwwwwwwwk','koowwwwwwook','kkkkkkkkkkkk']);
save('backdrops',frames,4);
save('sprites',sheet,4);
