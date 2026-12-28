// Bitmap video peripheral. Only SHOW latches a new scene. No game state here.
function Video(canvas){
  const g=canvas.getContext('2d',{alpha:false});
  g.imageSmoothingEnabled=false;
  const W=320,H=192,round=Math.round,sin=Math.sin,cos=Math.cos;
  function r(x,y,w,h,col){g.fillStyle=col;g.fillRect(round(x),round(y),round(w),round(h))}
  function line(x,y,x1,y1,color,t=1){
    const d=Math.max(Math.abs(x1-x),Math.abs(y1-y),1);
    for(let i=0;i<=d;i++)r(x+(x1-x)*i/d,y+(y1-y)*i/d,t,t,color);
  }
  function disc(x,y,rad,col){
    for(let h=-rad;h<=rad;h++){
      let a=round(Math.sqrt(rad*rad-h*h));r(x-a,y+h,2*a+1,1,col);
    }
  }
  function glow(x,y,rad,col){
    const gr=g.createRadialGradient(x,y,0,x,y,rad);
    gr.addColorStop(0,col);gr.addColorStop(1,col.slice(0,7)+'00');
    g.fillStyle=gr;g.fillRect(x-rad,y-rad,rad*2,rad*2);
  }
  function grad(y0,y1,colors){
    const f=g.createLinearGradient(0,y0,0,y1);
    colors.forEach((c,i)=>f.addColorStop(i/(colors.length-1),c));return f;
  }
  let seed;
  const rand=n=>{seed=(Math.imul(1664525,seed)+1013904223)>>>0;return (seed>>>12)%n};
  const glyph={
    0:'0e11131519110e',1:'040c040404040e',2:'0e11010204081f',3:'1e01010e01011e',4:'02060a121f0202',
    5:'1f10101e01011e',6:'0e10101e11110e',7:'1f010204080808',8:'0e11110e11110e',9:'0e11110f01010e',
    A:'0e11111f111111',B:'1e11111e11111e',C:'0f10101010100f',D:'1e11111111111e',E:'1f10101e10101f',
    F:'1f10101e101010',G:'0f10101311110f',H:'1111111f111111',I:'0e04040404040e',J:'0702020212120c',
    K:'11121418141211',L:'1010101010101f',M:'111b1515111111',N:'11191513111111',O:'0e11111111110e',
    P:'1e11111e101010',Q:'0e11111115120d',R:'1e11111e141211',S:'0f10100e01011e',T:'1f040404040404',
    U:'1111111111110e',V:'11111111110a04',W:'1111111515150a',X:'11110a040a1111',Y:'11110a04040404',Z:'1f01020408101f',
    ':':'00040400040400','.':'00000000000606','-':'0000001f000000','/':'01010204081010','+':'0004041f040400'
  };
  function txt(str,x,y,col,s=1){
    for(const ch of str){
      let a=glyph[ch];
      if(a)for(let i=0;i<7;i++){
        const bits=parseInt(a.slice(i*2,i*2+2),16);
        for(let j=0;j<5;j++)if(bits&(16>>j))r(x+j*s,y+i*s,s,s,col);
      }
      x+=s*6;
    }
  }
  function stars(count,maxY,scroll){
    seed=556;
    for(let i=0;i<count;i++){
      const x=(rand(320)+scroll*(1+i%2)+640)%320,y=rand(maxY);
      const col=['#fdbbb1','#ccdbff','#fafcfe','#7282bf'][i%4];
      if(i%31===1){r(x-1,y,3,1,col);r(x,y-1,1,3,col)}
      else r(x,y,1,1,col);
    }
  }
  function city(bend){
    r(0,0,W,104,grad(0,102,['#100f3e','#38227a','#a03589','#fa6276','#ff984d','#ffdd92']));
    stars(62,51,bend*0.1);
    const sunX=177+bend*.34;
    glow(sunX,65,83,'#ff7233a0');
    const sun=grad(29,96,['#ffffbf','#fff087','#ffb84b','#ff6663']);
    for(let h=-32;h<=32;h++){
      if((h>17 && h%5<=2)||(h>6 && h%5<=1)||(h>-4 && h%5===0))continue;
      let a=Math.floor(Math.sqrt(32*32-h*h));r(sunX-a,62+h,a*2+1,1,sun);
    }
    seed=123;
    for(let i=0;i<40;i++){
      const x=rand(364)-20+bend*.23,y=rand(46)+30;
      if(Math.abs(x-sunX)<44)continue;
      r(x,y,rand(29)+5,1,'#ff9b9966');r(x+7,y-1,rand(13)+2,1,'#fc938d55');
    }
    for(let layer=0;layer<2;layer++){
      for(let x=0;x<320;x++){
        const p=x+bend*(.2+layer*.09)+layer*101;
        const y=round(77+layer*9+sin(p*.064)*4+sin(p*.18)*2+Math.abs(sin(p*.31))*2+sin(p*.026+3)*6);
        r(x,y,1,101-y,layer?'#673270':'#ae477b');
      }
    }
    for(let j=0;j<2;j++){
      seed=j+690;
      const col=j?'#16133f':'#442452';
      for(let xx=-42;xx<363;){
        const x=xx+bend*(.16+j*.17);
        let wid=3+rand(9),height=4+rand(13)+Math.max(0,Math.abs(xx-166)-40)*rand(25)/100;
        if(xx>115&&xx<216)height*=.45;
        let y=94-round(height);
        r(x,y,wid,95-y,col);
        if(rand(4)===1){r(x+1,y-4,wid-2,4,col);r(x+2,y-10,1,7,col);r(x+2,y-10,1,1,'#ffd99c')}
        r(x,y,1,94-y,j?'#433765':'#a04b88');
        for(let k=2;k<wid-1;k+=2)for(let l=y+2;l<93;l+=3){
          const b=rand(17);
          if(b<6)r(x+k,l,1,1,['#ffc990','#e86187','#a44784','#63b8d2','#fb5770','#6369ba'][b]);
        }
        xx+=wid+rand(3)-1;
      }
    }
    r(0,94,320,98,grad(94,150,['#ed678a','#71347c','#351952','#170e32']));
    seed=161;
    for(let i=0;i<200;i++)r(rand(320),95+rand(49),2+rand(19),1,rand(2)?'#21184166':'#ff859344');
  }
  function palm(x,y,sz,side){
    if(x<-60||x>380)return;
    const col='#100f30',tx=x+sz*.11*side,ty=y-sz;
    for(let i=0;i<sz;i++){
      const f=i/sz,w=1+sz*(.064-.029*f);
      r(x+sz*.11*f*f*side-w/2,y-i,w,1,col);
    }
    for(let d of [-1,1]){
      for(let k=0;k<4;k++){
        const reach=sz*[.22,.42,.48,.33][k];
        const drop=sz*[-.23,-.05,.18,.39][k];
        for(let i=0;i<=reach;i++){
          const f=i/reach;
          const cy=ty+drop*f-sin(Math.PI*f)*sz*(.1+k*.012);
          const hh=(1+sin(Math.PI*f)*sz*.095)*(i%4===1?.64:1);
          r(tx+i*d,cy,1,hh,col);
        }
      }
    }
  }
  function sports(cx,cy,steer){
    const dark='#110f24',base='#bc1643',red='#fc3339',hot='#ff8654',glass='#1e193b';
    g.save();g.translate(round(cx),round(cy));
    function bar(y,w,h,col,dx=0){r(-w+dx,y,2*w+1,h,col)}
    bar(12,37,3,'#110b23');bar(15,31,1,'#16102b');
    glow(0,12,32,'#e3274c90');
    for(let d of [-1,1]){
      r(d*25-5,1,11,14,dark); r(d*25-4,9,8,3,'#2a1933');
      r(d*30-4,-5,8,3,dark);r(d*30-3,-5,6,1,red);
    }
    for(let y=-18;y<=-5;y++){
      const b=round(15+(y+18)*.94),dx=round(steer*(-y-4)*.18);
      bar(y,b+2,1,dark,dx);bar(y,b+1,1,y<-16?hot:red,dx);
      if(y>-16){
        bar(y,b-2,1,glass,dx);
        if(y%3===0)bar(y,b-3,1,'#62375d',dx);
      }
    }
    bar(-18,14,1,'#ffbe81',steer*2);
    bar(-5,28,1,hot);bar(-4,31,4,base);bar(-3,31,2,red);bar(-1,32,10,dark);
    bar(0,31,8,base);bar(0,29,6,'#340e29');bar(7,31,3,'#ef2542');bar(9,29,2,'#92163b');bar(11,26,2,dark);
    bar(-1,29,1,'#ff8d49');
    bar(3,6,1,'#6c4355');bar(7,6,4,'#30213b');bar(8,4,2,'#ffd998');
    for(let d of [-1,1]){
      let x=d===1?10:-28;
      glow(d*20,3,15,'#fe2139a0');
      r(x,1,19,4,'#f52434');r(x+1,1,17,2,'#ffb555');
      r(x+1,1,17,1,'#fffcca');
      for(let i=1;i<3;i++)r(x+i*6,1,1,4,'#961437');
      r(d*20-3,11,7,2,'#a05363');r(d*20-2,11,5,2,dark);
      r(d*24-1,-7,3,4,dark);
    }
    bar(-8,32,3,dark);bar(-8,32,1,'#ff9368');bar(-7,30,1,red);
    g.restore();
  }
  function diamond(x,y,size){
    glow(x,y,size*3,'#1bfdeed9');
    for(let i=-size;i<=size;i++){
      const w=round((size-Math.abs(i))*.8);
      r(x-w,y+i,w*2+1,1,'#dffffb');
      if(w>=2)r(x-w+1,y+i,2*w-1,1,i>0?'#0cc5df':'#63fff5');
      if(w>=3)r(x,y+i,w-1,1,i>0?'#2666ce':'#25abe6');
    }
  }
  function road(s){
    const t=s[0],bend=(s[9]-128)*.285,player=(s[2]-128)*.87;
    city(bend);
    const mid=d=>160+bend*(1-d)*(1-d)-player*.19*(1-d);
    for(let i=0;i<98;i++){
      const d=i/98,center=round(mid(d)),w=round(6+d*185);
      const tile=(1500/(i+3)+t*.5);
      const edge=Math.max(1,round(d*12)),stripe=Math.max(1,round(d*4));
      r(center-w,i+94,w*2,1,(tile%16)<8?'#2a2149':'#2d234e');
      r(center-w,i+94,2*w,1,'rgba(10,9,29,'+(d*.51)+')');
      for(let side of [-1,1]){
        r(center+side*w-edge/2,i+94,edge,1,tile%16<8?'#ff4166':'#ffe0b9');
        r(center+side*w*1.13,i+94,d*1.7+1,1,'#ee3964');
        r(center+side*w*.9,i+94,stripe,1,'#ffd29d');
        r(center+side*w*.86,i+94,1,1,'#d14379');
        if(tile%32<17)r(center+side*w*.285,i+94,stripe,1,'#ebbbb6');
      }
    }
    for(let i=0;i<8;i++){
      const d=1/(1+((7-i)*64+(64-(t/2)%64))*.032);
      for(let side of [-1,1])palm(mid(d)+side*(14+310*d),94+98*d,224*d,side);
    }
    const z=s[3]/256,depth=.04+.94*z*z;
    if(s[3]>24)diamond(mid(depth)+(s[4]-128)*depth*1.18,94+depth*88,round(2+depth*11));
    sports(160+player,161,s[8]===255?-1:s[8]);
    if(s[6]){
      const f=11-s[6];
      for(let i=0;i<14;i++)r(160+player+sin(i*2.45)*(9+f*4),145+cos(i*2.45)*(10+f*3)-f*2,2,3,'#7afff1');
      txt('+1',154+player,130-f*2,'#a8fffc');
    }
    diamond(15,14,5);txt(String(s[5]).padStart(3,'0'),25,11,'#fff2d7');
    txt('SUNSET RUN',250,11,'#ffced4');
  }
  function orbit(s){
    r(0,0,W,H,grad(0,192,['#060d27','#17214c','#221d50','#070c2a']));
    glow(232,108,155,'#5a319954');
    stars(165,192,sin(s[8]*Math.PI/128)*2);
    const moon=grad(42,143,['#8291b4','#5667a0','#244779','#13254e']);
    glow(160,93,99,'#549ae377');disc(160,93,51,moon);
    g.save();g.beginPath();g.arc(160,93,51,0,Math.PI*2);g.clip();
    seed=91;
    for(let i=0;i<66;i++){
      const x=105+rand(110),y=45+rand(110),sz=rand(6)+1;
      disc(x,y,sz,'#a2b3dc42');disc(x,y-1,sz,'#1523585c');
    }
    disc(176,113,57,'#0c164777');g.restore();
    for(let i=0;i<144;i++){
      const x=round(160-90*cos(i/46)),y=round(97+15*sin(i/46)+22*cos(i/46));
      r(x,y,2,1,'#83bcf3');r(x,y+2,2,1,'#527cb7');
    }
    for(let x=9;x<320;x+=8){r(x,12,5,1,'#45668e');r(x,181,5,1,'#45668e')}
    for(let y=15;y<179;y+=9)r(160,y,1,4,'#99acc37a');
    for(let i=0;i<2;i++){
      const x=i?282:33,y=s[i+4],col=i?'#ff9454':'#53f9ef';
      glow(x+2,y,24,col+'68');r(x,y-13,5,27,col);r(x+1,y-12,2,25,'#fffce4');
      txt(String(s[6+i]).padStart(2,'0'),i?184:114,21,col,2);
    }
    const bx=32+s[0],by=s[1],dx=s[2]===2?2:-2,dy=s[3]===2?2:-2;
    for(let i=5;i>0;i--)r(bx-i*dx-1,by-i*dy-1,3,3,'rgba(249,224,163,'+(.55-i*.09)+')');
    glow(bx,by,19,'#ffd78dd0');disc(bx,by,3,'#fff7c4');
    if(s[9])for(let i=0;i<8;i++)r(bx+sin(i*2.4)*(11-s[9]),by+cos(i*2.4)*(11-s[9]),2,2,'#faefbc');
    txt('LUNAR COURT',127,184,'#b9cce6');
  }
  let layers=[];
  function bloom(s){
    r(0,0,W,H,'#070d19');glow(160,98,154,'#142944d6');
    for(let x=10;x<320;x+=10)for(let y=6;y<192;y+=10)r(x,y,1,1,'#253044');
    if(!layers.length||layers[0][1]!==s[1])layers=[];
    layers.unshift(s.slice());if(layers.length>22)layers.pop();
    g.save();g.globalCompositeOperation='lighter';
    for(let k=layers.length-1;k>=0;k--){
      const t=layers[k],alpha=k===0?.92:.22*(1-k/22);
      g.lineWidth=k===0?1.3:.9;
      for(let j=0;j<8;j++){
        g.strokeStyle='hsla('+(162+t[2]*1.4+20*j)+',87%,62%,'+alpha+')';
        g.beginPath();
        for(let i=j*8;i<=j*8+8;i++){
          const a=t[32+i%64],b=t[96+i%64];
          const x=160+(a-127.5)*.94,y=96+(b-127.5)*.57;
          if(i===j*8)g.moveTo(x,y);else g.lineTo(x,y);
        }
        g.stroke();
      }
    }
    g.restore();
    for(let i=0;i<64;i++)r(159+(s[32+i]-127.5)*.94,95+(s[96+i]-127.5)*.57,2,2,'#dcffff');
    txt('PHASE '+hex(s[2]),10,10,'#9ae3e6');txt('1 / '+(s[1]/4),276,10,'#ffd4aa');
    txt('LISSAJOUS',10,175,'#92aec1');
  }
  this.latch=(id,state)=>[road,orbit,bloom][id](state);
  this.clear=()=>{layers=[];r(0,0,W,H,'#0e1220')};
}
