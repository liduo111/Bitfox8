// Original low-poly assets. Offline construction only. The browser sends
// vertex words, face normals and material colors, never projected vertices.
const fs=require('node:fs');
const rgb=c=>((c>>8)&0xf800)|((c>>5)&0x7e0)|((c>>3)&31);
const sub=(u,v)=>u.map((e,i)=>e-v[i]);
const cross=([a,b,c],[x,y,z])=>[b*z-c*y,c*x-a*z,a*y-b*x];
const dot=(u,v)=>u.reduce((s,e,i)=>s+e*v[i],0);
const models=[];
let words=[];
function tri(a,b,c,color,hint=[0,0,1]){
  let normal=cross(sub(b,a),sub(c,a));
  if(!Math.hypot(...normal))throw Error('zero area face');
  if(dot(normal,hint)<0)normal=normal.map(x=>-x);
  const f=126/Math.hypot(...normal);
  [a,b,c].forEach(([x,y,z],i)=>{
    if(Math.hypot(x,y,z)>92||![x,y,z].every(Number.isInteger))throw Error('out of range '+[x,y,z]);
    words.push(((x&255)|((y&255)<<8)|((z&255)<<16)|((Math.round(normal[i]*f)&255)<<24))>>>0);
  });
  words.push(rgb(color));
}
function quad(a,b,c,d,color,hint,second=color){tri(a,b,c,color,hint);tri(a,c,d,second,hint)}
function save(id,name,yaw,pitch,scale){
  if(words.length>1020)throw Error(id+' too many faces '+words.length/4);
  console.log('MESH',id,words.length/4,'faces');
  models.push({id,name,yaw,pitch,scale,words});words=[];
}
// Mask-like red fox. Mirrored facets share the nose, crown, chin and nape.
for(const side of [1,-1]){
  const p=(x,y,z)=>[side*x,y,z];
  const front=p(1,0,4),rear=p(1,0,-3),north=p(1,3,1);
  const brow=p(0,16,36),top=p(0,40,6),bridge=p(0,-2,43);
  const cheek=p(43,8,18),tuft=p(60,-14,1),jaw=p(32,-30,14),chin=p(0,-43,8);
  const crown=p(23,34,15),temple=p(39,25,7),sideburn=p(46,-15,15);
  const eyeIn=p(9,1,37),eyeHigh=p(29,10,29),eyeOut=p(25,0,31),eyeLow=p(14,-4,36);
  const stripe=p(22,18,30),mask=p(35,2,24),flank=p(30,-9,29);
  const nose=p(0,-17,53),edge=p(9,-17,49),snout=p(0,-25,50),white=p(15,-25,35);
  const lip=p(0,-32,34),tip=p(51,62,-11),base=p(52,22,-4);
  const earIn=p(30,25,13),earPeak=p(48,54,-5),earOut=p(46,25,7);
  const back=p(0,5,-43),neck=p(0,-36,-20),earBack=p(37,32,-22);
  // Dark ear inset and contrasting copper rim.
  tri(crown,tip,earPeak,0xffb035,north);
  tri(crown,earPeak,earIn,0xff8625,front);
  tri(earPeak,tip,base,0xdd481b,front);
  tri(earPeak,base,earOut,0xff731c,front);
  tri(earIn,earPeak,earOut,0x43223a,front);
  tri(earIn,p(43,42,4),earOut,0x942f3e,front);
  tri(earIn,earOut,temple,0xea5012,front);
  tri(crown,earIn,temple,0xff7221,front);
  tri(temple,earOut,base,0xca3d14,front);
  tri(temple,base,cheek,0xed5617,front);
  // Crown, temples, cheeks.
  tri(top,crown,brow,0xff9b27,north);
  tri(brow,crown,stripe,0xff7414,front);
  tri(crown,temple,stripe,0xf55812,front);
  tri(temple,cheek,stripe,0xd6450e,front);
  tri(brow,stripe,eyeHigh,0xff9e2b,front);
  tri(brow,eyeHigh,eyeIn,0xff6e18,front);
  tri(brow,eyeIn,bridge,0xffaa3d,front);
  tri(stripe,cheek,eyeHigh,0xff8825,front);
  tri(eyeHigh,cheek,mask,0xd53c12,front);
  tri(eyeHigh,mask,eyeOut,0x8b2523,front);
  tri(cheek,tuft,mask,0xff731e,front);
  tri(mask,tuft,sideburn,0xffab3b,front);
  tri(mask,sideburn,flank,0xffe9bc,front);
  tri(eyeOut,mask,flank,0xfff2d0,front);
  tri(eyeLow,eyeOut,flank,0xffc374,front);
  // Blue eyes sit on the dark brow plane.
  quad(eyeIn,eyeHigh,eyeOut,eyeLow,0x10182b,front,0x152033);
  const inner=p(16,1,37),iris=p(24,5,34),pupil=p(20,-1,36);
  tri(inner,iris,pupil,0x31dfec,front);
  tri(inner,p(20,3,37),p(18,0,37),0xc5fff8,front);
  // Nose, white ruff and faceted jaw.
  tri(eyeIn,eyeLow,bridge,0xec5317,front);
  tri(bridge,eyeLow,edge,0xff6b19,front);
  tri(bridge,edge,nose,0xffa735,front);
  tri(eyeLow,flank,edge,0xffe6af,front);
  tri(flank,white,edge,0xfff8d9,front);
  tri(flank,sideburn,jaw,0xffd694,front);
  tri(flank,jaw,white,0xffe6bd,front);
  tri(sideburn,tuft,jaw,0xf28b38,front);
  tri(nose,edge,snout,0x1c2031,front);
  tri(edge,white,snout,0xffedc7,front);
  tri(snout,white,lip,0xf4cd9f,front);
  tri(white,jaw,chin,0xf5b376,front);
  tri(white,chin,lip,0xffdfa8,front);
  // Closed rear and ear shells.
  tri(crown,earBack,tip,0xc23b1a,rear);
  tri(base,tip,earBack,0xfa6819,rear);
  tri(top,earBack,crown,0xd54516,rear);
  tri(top,back,earBack,0xe25815,rear);
  tri(earBack,back,base,0xb63618,rear);
  tri(cheek,base,tuft,0xc63816,rear);
  tri(earBack,base,tuft,0xdb461a,rear);
  tri(earBack,tuft,back,0xb73717,rear);
  tri(jaw,back,tuft,0xe35517,rear);
  tri(jaw,neck,back,0xaa341a,rear);
  tri(chin,neck,jaw,0xcc4922,rear);
}
save('fox','赤狐',13,5,250);
function box(cx,cy,cz,w,h,d,top,sides){
  let lo=[],hi=[];
  for(const [dx,dy] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
    lo.push([cx+dx*w,cy+dy*h,cz-d]);hi.push([cx+dx*w,cy+dy*h,cz+d]);
  }
  quad(...hi,top,[0,0,1]);quad(...lo,sides,[0,0,-1]);
  for(let i=0;i<4;i++){
    const j=(i+1)%4;
    quad(lo[i],lo[j],hi[j],hi[i],sides,[[0,-1,0],[1,0,0],[0,1,0],[-1,0,0]][i]);
  }
}
box(0,0,0,47,47,7,0x246468,0x17344d);
box(0,0,9,38,38,3,0x152b42,0x4e888c);
box(0,0,14,28,28,2,0x90cbcf,0x63c9c6);
box(0,0,17,25,25,2,0x15638a,0x066c90);
for(let i=-3;i<=3;i+=2){
  for(const s of [-1,1]){
    box(54*s,i*11,0,7,5,2,0xffc868,0xc06c21);
    box(i*11,54*s,0,5,7,2,0xffc868,0xc06c21);
  }
}
for(const x of [-1,1])for(const y of [-1,1]){
  const p=12*x,q=12*y,z=20;
  quad([p-10,q-10,z],[p+10,q-10,z],[p+10,q+10,z],[p-10,q+10,z],x*y<0?0x42ecda:0x2abbde,[0,0,1]);
}
save('chip','芯片',-18,21,247);
tri([-60,-35,-32],[60,-35,32],[0,60,0],0xff7042);
tri([60,-35,-31],[-60,-35,33],[0,60,3],0x36e7ca);
save('cross','交叉三角形',0,0,204);
fs.writeFileSync('generated/meshes.json',JSON.stringify(models));
