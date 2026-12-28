// V5 offline display-list assembler. The browser only displays RTL output.
// Coordinates can be constants or tables indexed by a byte of CPU scene RAM.
// Program slot numbers are selected by STA DRAW, independently of the HUD.
const fs=require('node:fs');
const {rgb,save}=require('../sim/gpu-art.cjs');
const rom=Array.from({length:4},()=>new Uint32Array(1024));
const tables=[...new Uint16Array(512)],ids=new Map();
function source(reg,fn){
  if(reg<0||reg>=256)throw Error('scene address');
  const lut=Array.from({length:256},(_,i)=>Math.max(0,Math.min(511,Math.round(fn(i)))));
  const k=lut.join(',');
  if(!ids.has(k)){ids.set(k,tables.length/256);tables.push(...lut)}
  if(tables.length>65536)throw Error('transform table full');
  return {token:ids.get(k)*256+reg};
}
const R=(reg,bias=0)=>source(reg,x=>x+bias);
function token(v=0){
  if(v&&v.token>=512)return v.token;
  if(!Number.isInteger(v)||v<0||v>511)throw Error('invalid coordinate '+v);
  return v;
}
let base,pc;
function emit(op,arg,coords=[],condition=0){
  if(pc>=128||arg>65535||op>6||(!pc&&op!==1&&op!==2))throw Error('bad list at '+base);
  const at=base+pc++;
  // +n executes for nonzero RAM[n], -n for zero.
  rom[0][at]=(condition>0?0x40000000:condition<0?0x80000000:0)|
      (Math.abs(condition)<<22)|(op<<16)|arg;
  for(let i=0;i<3;i++)rom[i+1][at]=token(coords[2*i])|(token(coords[2*i+1])<<16);
}
function begin(id,image,alt=0){base=id*128;pc=0;emit(2,image|(alt<<8))}
function present(){emit(0,0);console.log('DRAW',base/128,pc,'slots')}
const line=(color,x,y,u,v,test)=>emit(4,rgb(color),[x,y,u,v],test);
const rect=(color,x,y,u,v,test)=>emit(3,rgb(color),[x,y,u,v],test);
const tri=(color,points,test)=>emit(5,rgb(color),points,test);
const spr=(id,x,y,scale=1,flip=0,test=0)=>{
  if(id>=32||![1,2,4].includes(scale)||flip>3)throw Error('sprite');
  emit(6,id|(Math.log2(scale)<<8)|(flip<<10),[x,y],test);
};

// Sunset Run. A straight neon expressway with an orthographic collision lane.
// At depth 212 the gem reaches the bonnet. Keys and hit tests stay in road.asm.
begin(0,0);
const cx=d=>R(2,32+d),gemX=d=>R(4,32+d),gemY=d=>source(3,t=>96+0.289*t+d);
for(const x of [18,300]){
  line(0x45caff,160,94,x,191);
  line(0x202058,160,94,x+5,191);
}
for(const x of [120,200]){
  for(let j=0;j<3;j++){
    const depth=(d)=>source(0,t=>100+((t/2+j*32)%96)+d);
    rect(0xf6b1ef,x,depth(0),x+1,depth(9));
  }
}
for(let j=0;j<3;j++){
  const sy=source(0,t=>92+((t/2+j*31)%97));
  spr(6,1,sy,1);spr(6,287,sy,1,1);
}
spr(4,gemX(-16),gemY(-8),1,0,-10);
spr(5,gemX(-16),gemY(-8),1,0,10);
tri(0x533698,[cx(-10),172,cx(-21),191,cx(-5),191]);
tri(0x533698,[cx(10),172,cx(21),191,cx(5),191]);
spr(3,cx(-32),149,2);
spr(7,cx(-16),135,1,0,6);
present();

// Lunar Court. Shared ball and paddle coordinates, additive-looking bands
// made with opaque geometry, a rotating satellite and a faceted ball.
begin(1,1,5);
for(let y=41;y<=165;y+=10)rect(0x498fa0,159,y,160,y+3);
for(const [x,reg,halo,white] of [[35,4,0x00e4d1,0xd2fff9],[284,5,0xff5989,0xffdec7]]){
  rect(0x092035,x-5,R(reg,-15),x+5,R(reg,15));
  rect(halo,x-3,R(reg,-13),x+3,R(reg,13));
  rect(white,x-1,R(reg,-12),x+1,R(reg,12));
  tri(white,[x-3,R(reg,-13),x+3,R(reg,-13),x,R(reg,-18)]);
}
spr(7,R(0,16),R(1,-8),1,0,9);
spr(8,R(0,16),R(1,-8));
present();

// Light Garden. Connect the same 64 vertices, with a clean polygon instead
// of phosphor decay. Draw a small node at every fourth sample.
begin(2,2);
const vx=(i,d=0)=>source(32+(i%64),n=>40+n*241/256+d);
const vy=(i,d=0)=>source(96+(i%64),n=>23+n*146/256+d);
const prism=[0x4fe8ff,0x53ebbb,0xeaff71,0xffb449,0xff6781,0xfa8ae2,0xbb8afa,0x908fff];
for(let i=0;i<64;i++)line(prism[i>>3],vx(i),vy(i),vx(i+1),vy(i+1));
for(let i=0;i<64;i+=4)rect(0xfff6e5,vx(i,-1),vy(i,-1),vx(i,1),vy(i,1));
present();

// Sky Courier. Two scrolling cloud layers and a floating delivery beacon.
begin(4,3,6);
for(let i=0;i<4;i++)spr(9,source(3,t=>272-((t+i*64)&255)),26+19*i,1,i%2);
const gate=d=>R(0,60+d),height=d=>R(1,d);
for(const side of [-1,1]){
  const y=height(side*21),edge=side<0?0:191;
  rect(0x432754,gate(-4),y,gate(4),edge);
  rect(0x109a9d,gate(-2),y,gate(2),edge);
  line(0xcffff1,gate(-1),y,gate(-1),edge);
  tri(0xffe779,[gate(-12),y,gate(12),y,gate(0),height(side*32)]);
  rect(0xff944d,gate(-10),y,gate(10),height(side*2+side*21));
}
spr(10,gate(-16),height(-8));
line(0xffed99,0,R(2),46,R(2));
line(0xff8b65,17,R(2,3),46,R(2,3));
spr(0,36,R(2,-13),2);
spr(7,37,R(2,-28),1,0,6);
present();

// Aurora Guard. Keep the sight and lock window tied to the player position.
begin(5,4,7);
const ship=d=>R(2,32+d),enemy=d=>R(0,32+d);
for(const side of [-13,13]){
  for(let j=0;j<10;j++)line(0x40acc9,ship(side),33+12*j,ship(side),36+12*j);
}
line(0x7affec,ship(0),R(1),ship(0),154,4);
spr(2,enemy(-24),R(1,-13),2,0,-6);
tri(0xffb425,[enemy(-2),R(1),enemy(2),R(1),ship(0),155],6);
line(0xfffdea,enemy(0),R(1),ship(0),155,6);
spr(7,enemy(-32),R(1,-16),2,0,6);
spr(1,ship(-24),154,2);
for(let k=0;k<8;k++){
  const y=source(4,t=>t>k?183:210);
  rect(0xfeea66,ship(-15+4*k),y,ship(-13+4*k),source(4,t=>t>k?186:211));
}
present();
for(const [i,n] of ['draw','coord0','coord1','coord2'].entries())save(n,rom[i],8);
while(tables.length<65536)tables.push(0);
save('transform',tables,3);
