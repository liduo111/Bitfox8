// Render the existing Ridge game with B8 + V6, then submit eight 3×3 RGB
// correlation filters through the real B32 N75 interface. Host preprocessing
// is explicit. Nothing reaches the output maps except downloaded INT32 words.
const N75Vision=(()=>{
  const web=typeof module==='undefined';
  const T=web?N75Tensors:require('./n75-tensors.js');
  const check=(ok,text)=>{if(!ok)throw Error('N75 vision · '+text)};
  const presets=[
    [0,0,0,0,1,0,0,0,0],
    [-1,0,1,-2,0,2,-1,0,1],
    [-1,-2,-1,0,0,0,1,2,1],
    [0,-1,0,-1,4,-1,0,-1,0],
    [1,2,1,2,4,2,1,2,1],
    [0,-1,0,-1,5,-1,0,-1,0],
    [0,0,0,0,1,0,0,0,0],
    [-2,-1,0,-1,1,1,0,1,2]
  ];
  function render(w,frame=0){
    check(Number.isInteger(frame)&&frame>=0&&frame<=32,'frame');
    w.scan_mode(1);w.power();
    const memory=w.memory.buffer;
    for(const key of [0,1,1,4])check(w.step(key,0,0)===1,'launcher');
    for(let i=0;i<frame;i++)check(w.step(0,0,0)===1,'race tick');
    check(new Uint32Array(memory,w.state(),32)[0]===6,'game bank');
    const stats=new Uint32Array(memory,w.v6_stats(),32);
    return {pixels:new Uint16Array(memory,w.v6_image(),640*480).slice(),
            triangles:stats[15],rasterClocks:stats[0]};
  }
  function prepare(pixels,width,custom){
    check(width===80||width===128,'input resolution');
    check(pixels instanceof Uint16Array&&pixels.length===640*480,'RGB565 input');
    check(custom?.length===9&&custom.every(v=>Number.isInteger(v)&&v>=-63&&v<=63),'filter coefficients');
    const height=width*3/4,size=640/width;
    const a=new Int8Array(width*height*3);
    // Box-filter the host input. Each channel occupies the nonnegative
    // half of the signed byte range. Keep colour until the NPU dot.
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      let r=0,g=0,b=0;
      for(let j=0;j<size;j++)for(let i=0;i<size;i++){
        const v=pixels[(y*size+j)*640+x*size+i];
        r+=v>>11;g+=v>>5&63;b+=v&31;
      }
      const p=(y*width+x)*3,area=size*size;
      a[p]=Math.round(127*r/(area*31));a[p+1]=Math.round(127*g/(area*63));
      a[p+2]=Math.round(127*b/(area*31));
    }
    const filters=[...presets.slice(0,7),Array.from(custom)];
    const weights=Int8Array.from(filters.flatMap((mask,i)=>mask.flatMap(v=>
      i===6?[v,0,-v]:[v,2*v,v])));
    const shape={batch:1,width,height,channels:3,outputs:8,kh:3,kw:3,pad:1};
    return {shape,filters,tensors:{a,w:weights}};
  }
  // Scalar check of the rendered RGB samples, with no flattened
  // window matrix, host weight array or output padding in the oracle.
  function verify({shape,filters,tensors},out){
    const {width,height}=shape,{a}=tensors;
    check(out.length===width*height*8,'element count');
    const peaks=new Uint32Array(8);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++)for(let f=0;f<8;f++){
      let sum=0;
      for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){
        const v=y+dy,u=x+dx;
        if(v<0||u<0||v>=height||u>=width)continue;
        const p=(v*width+u)*3;
        const sample=f===6?a[p]-a[p+2]:a[p]+2*a[p+1]+a[p+2];
        sum+=sample*filters[f][4+dy*3+dx];
      }
      check(out[(y*width+x)*8+f]===sum,'pixel '+x+','+y+' channel '+f);
      peaks[f]=Math.max(peaks[f],Math.abs(sum));
    }
    return peaks;
  }
  function run(device,{frame=0,width=80,custom=presets[7],tile='auto'}={}){
    const {pixels,triangles,rasterClocks}=render(device.w,frame);
    const input=prepare(pixels,width,custom);
    const q=T.conv2d(device,input.shape,input.tensors,{stream:true,guard:true,tile});
    const peaks=verify(input,q.out);
    return {frame,width,height:input.shape.height,triangles,rasterClocks,
            rgb:input.tensors.a,filters:input.filters,peaks,output:q.out,
            macs:q.macs,issuedMacs:q.issuedMacs,tile:q.tile,packedShape:q.packedShape,clocks:q.clocks,core:q.core,jobs:q.jobs.length,bytes:q.bytes};
  }
  return {presets,render,prepare,verify,run};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=N75Vision;
