// Build the Ridgeline scenery cartridge. Vertices are signed local X,Y
// and positive forward Z. No camera positions or animation frames stored.
const fs=require('node:fs');
const word=s=>{const n=parseInt(s,16);if(!/^[a-f\d]{6}$/i.test(s))throw Error('color '+s);
    return ((n>>19)<<11)|((n>>10&63)<<5)|(n>>3&31)};
function save(n,values,width){
  fs.writeFileSync('rtl/'+n+'.mem',values.map(v=>(v>>>0).toString(16).padStart(width,'0')).join('\n')+'\n');
}
const rows=[],colors=new Uint16Array(64);
const lens=Array.from({length:2048},(_,i)=>{
  const z=Math.max(40,i);
  const gain=Math.round(184*256/z);
  const depth=Math.min(240,Math.round(12000/z));
  const bend=Math.min(2047,Math.round((z-87)**2/820));
  return (bend<<20)|(depth<<12)|gain;
});
save('lens6',lens,8);
const pattern=['454160','ff654e','f3f3df','bb645c','1e9eb1','ffd38b','c1f7ee','7d657b','645879','f9f4d4'];
const paint=[['164475','1484ca','39d7f9','bbffff'],['933830','e69223','ffcf3d','fff3ba'],
             ['055e68','0bb894','4cf9ac','d2ffcb'],['672780','af45c7','fc69b3','ffe4ff']];
for(let m=0;m<4;m++)[...pattern,...paint[m],'494667'].forEach((v,j)=>colors[m*16+j]=word(v));
save('paint6',Array.from(colors),4);
function vertex([x,y,d]){
  if(!Number.isInteger(x)||!Number.isInteger(y)||!Number.isInteger(d)||x< -512||x>511||y< -512||y>511||d<0||d>2047)
      throw Error('local coordinate '+[x,y,d]);
  return (d<<20)|((y&1023)<<10)|(x&1023);
}
let group=0;
function tri(color,a,b,c,bias=0,mode=0,palette=0){
  if(typeof color==='number'){palette=10+color;mode=2;color='ffffff'}
  rows.push(vertex(a),vertex(b),vertex(c),(group<<27)|(mode<<24)|(bias<<20)|(palette<<16)|word(color));
}
function quad(color,a,b,c,d,...opts){tri(color,a,b,c,...opts);tri(color,c,d,a,...opts)}
function face(color,x0,x1,y0,y1,z,...opts){
  quad(color,[x0,y0,z],[x1,y0,z],[x1,y1,z],[x0,y1,z],...opts);
}
function plane(color,x0,x1,y,a,b,...opts){
  quad(color,[x0,y,a],[x1,y,a],[x1,y,b],[x0,y,b],...opts);
}
// Alternate the road tile colors exactly when a leading section retires.
// Shared endpoints let both sides of a bend meet across the full horizon.
for(let i=0;i<13;i++){
  const a=56+64*i,b=a+64;
  const alternate=i&1;
  plane(alternate?'454160':'494667',-68,68,0,a,b,0,1,alternate?14:0);
  for(const s of [-1,1]){
    // Inside dashed lane lines, edging, rumble strip and luminous guard.
    if(i<11)plane('fff3c7',21*s,23*s,0,a,a+31,2);
    if(i<6)plane('cde6ee',59*s,60*s,0,a,b,2);
    plane(alternate?'fff3d6':'ff6345',61*s,68*s,0,a,b,2,1,alternate?1:2);
    if(i<6)quad('22284b',[s*68,0,a],[s*68,0,b],[s*68,8,b],[s*68,8,a],1);
    quad('51d7e1',[s*68,8,a],[s*68,8,b],[s*68,10,b],[s*68,10,a],1);
  }
}
// Repeating floodlights and fluorescent panels.
group=1;
for(const d of [210,466,722])for(const s of [-1,1]){
  face('252044',69*s,72*s,6,46,d);
  face('ffe1a2',68*s,69*s,17,45,d,1);
  face('252044',57*s,74*s,44,48,d);
  face('fff6c6',57*s,68*s,44,46,d,1);
}
group=2;
for(const d of [428,940]){
  for(const s of [-1,1]){
    face('29214c',63*s,72*s,0,59,d);
    face('ff814d',63*s,66*s,9,56,d,1);
    face('fef7a4',63*s,66*s,22,35,d,2);
    quad('353060',[63*s,37,d],[43*s,52,d],[59*s,52,d],[63*s,45,d],2);
  }
  face('29234a',-72,72,51,61,d,1);
  face('ff6844',-72,72,51,52,d,2);
  for(const s of [-1,1])for(let i=0;i<3;i++){
    let x=s*(9+15*i);
    tri('fff5b0',[x,56,d],[x+s*10,60,d],[x+s*10,52,d],3);
  }
}
// The leading car in view and a distant second car in its next lane.
function rival(z,small){
  plane('24213b',-16,16,0,z-2,z+37,2);
  face('12162a',-14,14,0,7,z,1);
  face(0,-14,14,3,10,z-1,1);
  face(1,-14,14,6,10,z-2,2);
  quad(2,[-14,10,z-2],[14,10,z-2],[12,10,z+28],[-12,10,z+28],1);
  quad('10284c',[-11,10,z+4],[11,10,z+4],[8,16,z+16],[-8,16,z+16],3);
  quad(3,[-9,16,z+16],[9,16,z+16],[8,16,z+24],[-8,16,z+24],4);
  for(let s of [-1,1]){
    quad(0,[14*s,2,z],[14*s,10,z],[12*s,10,z+32],[12*s,2,z+32],1);
    face('ff304b',6*s,13*s,6,8,z-3,3);
    if(!small)face('ffdef2',7*s,12*s,7,8,z-4,3);
  }
  face('ffe49e',-3,3,4,6,z-3,3);
}
group=5;rival(55,true);
group=4;rival(55,false);
// The final checkpoint descends into view as the last overtake clears.
group=7;
for(const s of [-1,1]){
  face('151931',60*s,67*s,0,52,39);
  face('fff5cd',61*s,63*s,0,52,39,1);
}
face('181733',-67,67,39,54,39);
for(let j=0;j<2;j++)for(let i=0;i<8;i++)
  face('fffded',-64+i*16+(j?8:0),-56+i*16+(j?8:0),39+j*7,46+j*7,39,1);
// Low-slung rear-engine coupe. The chase camera sees the roof and tail.
// Layered materials distinguish the wing, rear window, lamps and diffuser.
group=3;
plane('1c1a36',-16,16,0,68,111,2);
for(const s of [-1,1]){
  face('111426',9*s,14*s,0,9,72,1);
  quad('1e1934',[14*s,0,72],[14*s,9,72],[14*s,7,105],[14*s,0,105],1);
  quad('b82637',[15*s,4,72],[15*s,11,75],[13*s,10,109],[13*s,3,108],2);
  quad('ff5525',[15*s,10,72],[11*s,12,76],[10*s,11,105],[13*s,9,109],3);
  quad('ffa34f',[15*s,10,72],[14*s,11,73],[13*s,10,104],[13*s,9,109],4);
}
face('16182e',-14,14,2,6,71,1);
face('a6232c',-15,15,5,10,72,2);
face('fc4524',-15,15,9,11,72,2);
quad('ff6d19',[-15,11,72],[15,11,72],[11,11,103],[-11,11,103],3);
quad('151d3c',[-11,12,79],[11,12,79],[8,18,92],[-8,18,92],3);
quad('304676',[-10,12,80],[10,12,80],[8,17,91],[-8,17,91],4);
tri('6787a1',[-10,12,80],[-1,17,91],[-8,17,91],5);
quad('ff8c34',[-9,18,92],[9,18,92],[8,17,102],[-8,17,102],4);
quad('ffe090',[-9,18,92],[9,18,92],[9,18,94],[-9,18,94],5);
for(const s of [-1,1]){
  quad('ff9631',[12*s,11,77],[8*s,18,92],[10*s,17,92],[14*s,11,78],5);
  face('151528',4*s,14*s,6,10,71,4);
  face('ff2646',5*s,13*s,7,9,70,4);
  face('fff0a3',6*s,12*s,8,9,70,5);
  face('5e5369',7*s,11*s,3,5,70,4);
  face('170f25',8*s,10*s,3,4,69,5);
  face('141428',10*s,11*s,11,14,73,5);
  face('101625',14*s,16*s,12,15,73,6);
}
face('131428',-15,15,13,14,72,7);
face('ffab52',-14,14,14,15,72,8);
face('fff2bc',-3,3,5,7,70,5);
face('ffcc68',-1,1,9,10,70,5);
// Nitrous plumes and brake light are real projected primitives.
group=6;
for(const s of [-1,1]){
  tri('16cde1',[6*s,5,69],[12*s,5,69],[10*s,2,52],5,3,6);
  tri('f5ffff',[7*s,5,68],[11*s,5,68],[9*s,3,57],6);
}
group=8;face('fff2b0',-5,5,10,11,70,6);
if(rows.length>2048)throw Error('Scene capacity '+rows.length/4);
console.log('COURSE',rows.length/4,'local triangles');
rows[rows.length-1]|=0x80000000;
while(rows.length<2048)rows.push(0);
save('course6',rows,8);
