// Test-only scalar projection and barycentric reference, independent of the
// RTL pipeline. Compare every coverage bit and every foreground sample.
const fs=require('node:fs'),assert=require('node:assert/strict');
const meshes=JSON.parse(fs.readFileSync('generated/meshes.json'));
const w=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports;
const mem=w.memory.buffer,pixels=new Uint16Array(mem,w.v6_preview(),61440);
const coverage=new Uint8Array(mem,w.v6_mask(),61440),stats=new Uint32Array(mem,w.v6_lab(),32);
const signed=(v)=>((v&255)^128)-128;
const clip=(v,a,b)=>Math.min(b,Math.max(a,v));
const sin=i=>Math.round(256*Math.sin((i&255)*2*Math.PI/256));
function project(words,angle,pitch,scale){
  const points=Array.from({length:4},(_,i)=>{
    const v=i===3?words.slice(0,3).map(w=>signed(w>>24)):[0,8,16].map(b=>signed(words[i]>>b));
    const [x,y,z]=v;
    const rnd=n=>Math.floor(n/256+0.5);
    const tx=rnd(x*sin(angle+64)+z*sin(angle)),tz=rnd(z*sin(angle+64)-x*sin(angle));
    const ty=rnd(y*sin(pitch+64)-tz*sin(pitch)),rz=rnd(tz*sin(pitch+64)+y*sin(pitch));
    if(i===3)return clip(132+rz+Math.floor(ty/2)-Math.floor(tx/2),64,255);
    const inv=Math.round(65536/(256-rz)),gain=rnd(inv*scale);
    return [160+rnd(tx*gain),96-rnd(ty*gain),clip(inv-128,0,255)];
  });
  return points;
}
const edge=(a,b,x,y)=>(b[0]-a[0])*(y-a[1])-(b[1]-a[1])*(x-a[0]);
function render(source,yaw,pitch,zoom,flags){
  const depth=new Int32Array(61440).fill(-1),color=new Uint16Array(61440);
  let rejects=0,writes=0,tris=0;
  for(let i=0;i<source.length;i+=4){
    const [a,b,c,light]=project(source.slice(i,i+4),yaw,pitch,zoom);
    if([a,b,c].some(p=>p[0]<0||p[0]>=320||p[1]<0||p[1]>=192))continue;
    const area=edge(a,b,c[0],c[1]);
    if(!area)continue;
    tris++;
    const slopeX=Math.trunc(256*((b[2]-a[2])*(c[1]-a[1])-(c[2]-a[2])*(b[1]-a[1]))/area);
    const slopeY=Math.trunc(256*((c[2]-a[2])*(b[0]-a[0])-(b[2]-a[2])*(c[0]-a[0]))/area);
    const base=source[i+3],lit=x=>Math.floor(x*light/256+0.5);
    const ink=flags&8?base:(lit(base>>11)<<11)|(lit(base>>5&63)<<5)|lit(base&31);
    const lo=Math.min(a[0],b[0],c[0]),hi=Math.max(a[0],b[0],c[0]);
    for(let y=Math.min(a[1],b[1],c[1]);y<=Math.max(a[1],b[1],c[1]);y++)for(let x=lo;x<=hi;x++){
      if(area*edge(b,c,x,y)<0||area*edge(c,a,x,y)<0||area*edge(a,b,x,y)<0)continue;
      const value=clip(a[2]*256+(x-a[0])*slopeX+(y-a[1])*slopeY,0,65535),at=320*y+x;
      if(!(flags&64)&&depth[at]>value){rejects++;continue}
      depth[at]=value;writes++;
      color[at]=flags&32?((value>>11)<<11)|((value>>10)<<5)|(value>>11):ink;
    }
  }
  return {color,depth,writes,tris,rejects};
}
let frames=0,counts=0;
function upload(words){
  function put(offset,v,expected=0){assert.equal(w.access_word(0x40003000+offset,v,15,1),expected)}
  put(56,0);put(52,2);
  for(const v of words){put(48,v);put(52,1)}
  if(words.length===1020)put(52,1,2);
}
function check(name,words,yaw,pitch,zoom,flags=0){
  upload(words);
  const control=0x80000000|(flags<<24)|((pitch&255)<<16)|((yaw&255)<<8)|zoom;
  assert.equal(w.mesh_frame(control,0),0);
  const ref=render(words,yaw,pitch,zoom,flags);
  for(let i=0;i<61440;i++){
    const on=ref.depth[i]>=0;
    if(on!==!!coverage[i] || ((on||(flags&32))&&pixels[i]!==ref.color[i]))
      throw Error(name+' at '+(i%320)+','+Math.floor(i/320)+' got '+pixels[i].toString(16)+' expected '+ref.color[i].toString(16)+' z '+ref.depth[i]);
    if(on)counts++;
  }
  assert.deepEqual([stats[1],stats[14],stats[15]],[ref.writes,ref.rejects,ref.tris]);
  console.log('MESH',name,yaw,pitch,'mode',flags,'triangles',ref.tris,'writes',ref.writes,'Z rejects',ref.rejects,'clocks',stats[0]);
  frames++;
  return pixels.slice();
}
w.power();
for(const m of meshes.slice(0,2)){
  check(m.id,m.words,m.yaw,m.pitch,m.scale);
  for(const [y,p,f] of [[0,0,0],[-31,-18,32],[97,43,0],[203,120,64],[237,-21,8]]){
    check(m.id,m.words,y,p,m.scale,f);
  }
}
// Convert an in-memory OBJ, send packets through AXI, and compare both
// the resulting geometry and its shaded surface to the numerical oracle.
const convert=require('../site/obj.js');
const quad=['v -1 -1 0 1 0 0','v 1 -1 0 0 1 0','v 1 1 0 0 0 1','v -1 1 0 0 1 0'];
const obj=convert([...quad,'mtllib ignored.mtl','f 1/3/2 2 3 -1 # quad','f 1 1 1'].join('\n'));
assert.equal(obj.omitted,1);
assert.equal(obj.words.length,8);
assert.equal(obj.words[3],0x52aa);
assert.equal(obj.words[0],0xc7c7);
assert.equal(obj.words[2]>>>24,126);
const translated=convert([...quad.map(line=>{let parts=line.split(' ');parts[3]='47';return parts.join(' ')}),'f -4 -3 -2 -1'].join('\n'));
assert.deepEqual(translated.words,obj.words);
for(const invalid of ['','v 0 0 0\nf 1 1 1','v 0 nan 1','v 0 0 0 0 -1 2',
   'f 0 1 2','f /1 2 3','f 1 2','f 1 2 -9','f 1 1 1','f 1 2 3\n'.repeat(256)]){
  assert.throws(()=>convert(quad.join('\n')+'\n'+invalid));
}
check('OBJ',obj.words,obj.yaw,obj.pitch,obj.scale);
const m=meshes[2],reversed=m.words.slice(4).concat(m.words.slice(0,4));
const d1=check('cross',m.words,0,0,204,8),d2=check('reversed',reversed,0,0,204,8);
assert.deepEqual(d1,d2);
const n1=check('no-Z',m.words,0,0,204,72),n2=check('no-Z reversed',reversed,0,0,204,72);
assert.equal(n1.reduce((n,v,i)=>n+(n2[i]!==v),0),3277);
check('capacity',Array(255).fill([0,0,0,0x1234]).flat(),0,0,208);
check('outside',[0x007f7f7f,0x007f817f,0x007f8181,0x1234],0,0,255);
console.log('PASS',frames*61440,'coverage samples,',counts,'foreground colors, perspective, per-pixel Z, unlit, OBJ conversion, clipping guard, 255 slots. Order delta 0 with Z and 3277 without.');
