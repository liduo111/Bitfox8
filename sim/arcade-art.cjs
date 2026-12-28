// Original RGB565 tiles. Background art is immutable. Flight, gates, radar,
// collision flashes, crosshairs and beams are composed at pixel time in RTL.
const fs=require('node:fs'),W=320,H=192;
const save=(name,tex)=>fs.writeFileSync('rtl/'+name+'.mem',Array.from(tex,c=>
  (((c>>8)&0xf800)|((c>>5)&0x7e0)|((c>>3)&31))).map(c=>c.toString(16).padStart(4,'0')).join('\n')+'\n');
let seed=8131;
const pick=n=>((seed=Math.imul(seed,1664525)+1013904223>>>0)>>>8)%n;
const mix=(a,b,f)=>[16,8,0].reduce((s,n)=>s|(Math.round(((a>>n)&255)*(1-f)+((b>>n)&255)*f)<<n),0);
const bg=new Uint32Array(W*H*2);
let base=0;
function block(x,y,w,h,c){
  for(let v=Math.max(0,y);v<Math.min(H,y+h);v++)
    if(x+w>0&&x<W)bg.fill(c,base+v*W+Math.max(x,0),base+v*W+Math.min(x+w,W));
}
function disc(x,y,r,c){
  for(let j=-r;j<=r;j++){
    const k=Math.floor(Math.sqrt(r*r-j*j));block(x-k,y+j,k*2+1,1,c);
  }
}
function grad(y,h,a,b){for(let j=0;j<h;j++)block(0,y+j,W,1,mix(a,b,j/h))}
grad(0,146,0x2999df,0xffedce);
disc(247,59,31,0xffedbf);disc(247,59,27,0xfffedc);
function cloud(x,y,r){
  for(const [dy,c] of [[5,0x90cdea],[2,0xffe8d7],[0,0xfff8ea]]){
    for(const [u,v,t] of [[-2,0,.55],[-1,-.3,.9],[0,-.8,1.2],[1,0,1],[2,0,.55]])
      disc(x+u*r,y+dy+Math.round(v*r),Math.round(t*r),c);
    block(x-2*r,y+dy,4*r,r>>1,c);
  }
}
for(let x=-10;x<350;x+=24)cloud(x,111+pick(12),10+pick(16));
cloud(33,53,11);cloud(164,47,7);cloud(307,69,12);
function range(y,amp,a,b){
  let dx=0,h=0;
  for(let x=0;x<W;x++){
    if(x%12===0)dx=pick(amp+1)-h;
    h+=dx/12;
    const v=y-(h|0);
    block(x,v,1,146-v,dx<0?a:b);
  }
}
range(140,34,0x88b0d2,0x6994c5);range(147,19,0x388bb0,0x277293);
grad(146,46,0x76eee6,0x1675b8);
for(let i=0;i<330;i++){
  const x=pick(320),y=146+pick(46);
  block(x,y,1+pick(13),1,Math.abs(x-242)<25?0xfff4ca:(i&1?0x8ee8ec:0x3ca3d2));
}
for(const [x,y,s] of [[84,154,1],[184,166,2],[291,157,1],[12,175,2]]){
  for(let j=0;j<8*s;j++)block(x-j,y+j,2*j+1,1,j<2*s?0x68c879:0x185578);
  block(x-11*s,y+8*s,22*s,2,0xffdd99);block(x-13*s,y+8*s+2,26*s,1,0xb8ffec);
  block(x-2*s,y-10*s,4*s,12*s,0xfff5d7);block(x-2*s,y-6*s,4*s,2*s,0xf24c34);
  block(x-3*s,y-11*s,6*s,2*s,0xe13a2d);block(x,y-14*s,1,3*s,0x1b4266);
}
base=W*H;
grad(0,127,0x100b36,0x922386);grad(127,65,0x4c155f,0x0d102d);
for(let x=0;x<W;x++){
  const y=48+Math.floor(15*Math.sin(x/35)+7*Math.sin(x/19))+pick(3);
  for(let j=0;j<46;j++){
    const p=base+(y-j)*W+x;
    bg[p]=mix(bg[p],0x21fcdb,Math.pow(1-j/46,2)*(.42+.3*Math.cos(x/41)));
  }
}
for(let i=0;i<200;i++){
  const x=pick(320),y=pick(120);
  block(x,y,1,1,0xf7ccff);
  if(i%17===0){block(x-2,y,5,1,0xe5ecff);block(x,y-2,1,5,0xe5ecff)}
}
disc(67,67,32,0xfe9db8);disc(67,67,30,0xffccb0);
for(let j=0;j<9;j++){
  const k=Math.floor(Math.sqrt(900-j*j*9));block(67-k,67+j*3,k*2+1,2,0xfa69ae);
}
for(let i=0;i<3;i++){
  for(let x=-2;x<320;){
    const w=6+pick(17),y=93+i*17+pick(33);
    const fill=[0x61227c,0x341857,0x131336][i];
    block(x,y,w,165-y,fill);
    block(x+3,y-6,w-6,7,fill);block(x+4,y-13,1,14,fill);
    block(x+4,y-14,1,2,0xff7bca);block(x,y,1,165-y,0xa346c7);
    for(let j=3;j<165-y;j+=5)for(let k=3;k<w-2;k+=4)
      if(!pick(4))block(x+k,y+j,2,2,pick(2)?0xff65c7:0x46bafa);
    x+=w+pick(4);
  }
}
grad(161,31,0x391356,0x0b1029);
for(let y=161;y<192;y++){
  for(let i=-15;i<16;i++)block(160+Math.floor((y-141)*i*.6),y,1,1,0x703396);
}
for(let y of [161,164,169,177,189])block(0,y,320,1,0x803bac);
block(0,160,320,1,0x4df4fb);
save('scenes',bg);
const palette={'.':0,k:0x142042,w:0xfff7d6,r:0xe63236,o:0xff8434,y:0xffd953,
  c:0x3befff,b:0x1683d8,m:0xff3684,p:0x852b99,v:0x874eff,s:0x8bcaff};
const sprites=[
  [
    '............kkkk..........',
    '...........kccswk....k....',
    '..kk......kcbbsswk...w....',
    '.krok....kkkkkkkkkk..w....',
    '.krrok..krrrrrrroook.w....',
    '.kwwrkkkrrrrwwrrrrrokyk...',
    '..krrrroooowwwwooooykyyk..',
    '...kwwwwwwwwwwwwwwwkkyk...',
    '....kkkrrkkkkkkrrrk..w....',
    '.......kkkwrrrkkkk...w....',
    '........kwrrrk.......k....',
    '.......kwrrrk.............',
    '......kkkkkk..............'
  ],[
    '...........cc.............',
    '...........ww.............',
    '.....v....kwwk....v.......',
    '....kvk...kcck...kvk......',
    '....kwk..kwccwk..kwk......',
    '...kcwk.kwwwwwwk.kwck.....',
    '...kcbkkwwkcckwwkkbck.....',
    '..kccwwwskbccbkswwwcck....',
    '..kwwssbbkkkkkkbbsswwk....',
    '.kwssbbvvvwwwwvvvbbsswk...',
    '.ksbvkkykykkkkykykkvbsk...',
    '.kbkk..oro....oro..kkbk...',
    '.kk.....r......r.....kk...'
  ],[
    '.....m............m.......',
    '......w..........w........',
    '....kkkkkkkkkkkkkkkk......',
    '.m.kppmmwwwwwwwwmmppk.m...',
    '.rkkmwwmmmmmmmmmmwwmkkr...',
    '.rrkwwmkkkkkkkkkkmwwkrr...',
    '..rkmkkkyyrrrryykkkmkr....',
    '...kppkkwwyyyywwkkppk.....',
    '....kkpkkkkkkkkkkpkk......',
    '....kkkppppppppppkkk......',
    '...kmk.kkkmmmmkkk.kmk.....',
    '...mw....kkyykk....wm.....',
    '...y................y.....'
  ]
];
const rom=new Uint32Array(3*512);
sprites.forEach((s,i)=>s.forEach((row,y)=>[...row].forEach((ch,x)=>{
  if(!(ch in palette)||x>=32||y>=16)throw Error(row);
  rom[512*i+32*y+x]=palette[ch];
})));
save('actors',rom);
