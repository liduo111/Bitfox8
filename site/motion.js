// Motion-4. Original synthetic 16×16 clips. No truth, random state or
// frame number is part of the processor input. JS is shared by the training
// generator and the interactive lab. Integer final samples lie in [0,127].
const Motion=(()=>{
  const shapes=['left','up','right','cross','plus','ring','diamond','pause'];
  const scenes=['clear','street','rain','shade'];
  const heads=[8,3,3,2];
  const trainSeed=811,devSeed=812,testSeed=813;
  function stream(seed,index){
    if(!Number.isInteger(seed)||seed<0||seed>4095||!Number.isInteger(index)||index<0||index>=1048576)
      throw RangeError('Motion seed 0..4095, index 0..1048575');
    let s=(seed<<20)|index;
    return ()=>{
      s=(s+0x9e3779b9)|0;
      let z=Math.imul(s^(s>>>16),0x21f0aaad);
      z=Math.imul(z^(z>>>15),0x735a2d97);
      return ((z^(z>>>15))>>>0)/4294967296;
    };
  }
  // Each complete block of 144 tests all 8 × 3 × 3 × 2 combinations.
  function labels(seed,index){
    const c=(37*index+seed%144+Math.floor(index/144)*29)%144;
    return [c%8,Math.floor(c/8)%3,Math.floor(c/24)%3,Math.floor(c/72)];
  }
  function segment(x,y,dx,dy){
    const t=Math.max(0,Math.min(1,(x*dx+y*dy)/(dx*dx+dy*dy)));
    return Math.sqrt((x-t*dx)**2+(y-t*dy)**2);
  }
  function distance(kind,x,y){
    const a=Math.abs(x),b=Math.abs(y);
    if(kind<3){
      const u=kind===0?-x:kind===1?-y:x,v=kind===1?a:b;
      return Math.min(segment(u+3.6,v,7,0),segment(u+.15,v-3.4,3.65,-3.4));
    }
    if(kind===3)return segment(a,b,3,3);
    if(kind===4)return Math.min(segment(a,b,3.6,0),segment(a,b,0,3.6));
    if(kind===5)return Math.abs(Math.sqrt(x*x+y*y)-3.3);
    if(kind===6)return segment(a-4.05,b,-4.05,4.05);
    return segment(a-1.95,b,0,3.3);
  }
  function clip(seed,index,scene='street',truth=labels(seed,index)){
    if(!scenes.includes(scene)||!Array.isArray(truth)||truth.length!==4||
       truth.some((x,i)=>!Number.isInteger(x)||x<0||x>=heads[i]))throw RangeError('Motion scene/labels');
    const rand=stream(seed,index),range=(a,b)=>a+rand()*(b-a);
    const [symbol,h,v,zoom]=truth,clean=scene==='clear',rain=scene==='rain',shade=scene==='shade';
    const cx=7.5+range(-1.12,1.12),cy=7.5+range(-1.12,1.12);
    const dx=(h-1)*range(1.20,1.85),dy=(v-1)*range(1.20,1.85);
    const size=range(.91,1.07),slope=(2*zoom-1)*range(.21,.29);
    const shear=range(-.115,.115),pen=range(.68,.94);
    const ink=clean?112:range(77,112),fog=clean?1:range(1,12);
    const pole=range(0,15),occluded=Math.floor(4*rand()),band=range(3,12);
    const image=new Uint8Array(1024);
    for(let t=0;t<4;t++){
      const k=(2*t-3)/3,f=size+slope*k;
      const x0=cx+k*dx+range(-.09,.09),y0=cy+k*dy+range(-.09,.09);
      const light=ink*(clean?1:range(.91,1.06));
      for(let y=0;y<16;y++)for(let x=0;x<16;x++){
        const u=(x-x0)/f,w=(y-y0)/f;
        const d=distance(symbol,u+shear*w,w-shear*u);
        const coverage=Math.max(0,Math.min(1,(pen-d)*f+.5));
        let value=fog+coverage*light;
        if(!clean){
          value+=(rand()-.5)*(rain?38:13);
          if(Math.abs(x-pole)<.6)value+=8;
          if(rain&&rand()<.068)value+=range(24,65);
          if(shade&&Math.abs(y-band-.2*x+1.5)<1.7)value*=.28;
          if(t===occluded&&Math.abs(x-band)<(shade?2.5:.78))value*=.27;
        }
        image[256*t+16*y+x]=Math.max(0,Math.min(127,Math.floor(value+.5)));
      }
    }
    return {image,truth:truth.slice(),seed,index,scene};
  }
  function batch(count,{seed=testSeed,first=0,scene='street',order='normal'}={}){
    if(!Number.isInteger(count)||count<1||count>65536)throw RangeError('Motion clip count');
    if(!['normal','reversed','repeat-first'].includes(order))throw RangeError('Motion frame order');
    const pixels=new Uint8Array(count*1024),labels=new Uint8Array(count*4);
    for(let i=0;i<count;i++){
      const c=clip(seed,first+i,scene==='train'?['street','rain','street','shade','clear','street'][Math.floor(i/144)%6]:scene);
      labels.set(c.truth,i*4);
      if(order==='normal')pixels.set(c.image,i*1024);
      else{
        for(let t=0;t<4;t++){
          const at=order==='reversed'?(3-t)*256:0;
          pixels.set(c.image.subarray(at,at+256),i*1024+t*256);
        }
        if(order==='reversed'){
          labels[i*4+1]=2-c.truth[1];labels[i*4+2]=2-c.truth[2];
          labels[i*4+3]=1-c.truth[3];
        }
      }
    }
    return {pixels,labels,count};
  }
  return {clip,labels,shapes,heads,scenes,trainSeed,devSeed,testSeed,batch};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Motion;
