// Motion-4 tensors. The reference is a checker only. Construct the device
// input from weights, program words and 4×16×16 pixels without any labels,
// features, known scores or predictions.
const MotionNet=(()=>{
  const M=typeof module==='undefined'?Motion:require('./motion.js');
  const map=Object.freeze({code:1024,w1:2048,w2:18432,b1:19456,b2:19712,w3:19776,w4:23872,
    b3:25920,b4:26176,w5:26304,b5:26816,pixels:28672,feature:176128,packed:212992,
    h4:222208,out:229376,snapshot:245760});
  const magic=0x31384d42,record=80,limit=144;
  const modes=['cpu','serial','pipeline','stream'];
  const check=(ok,m)=>{if(!ok)throw Error('Motion-4 · '+m)};
  const valid=(x,lo,hi)=>Number.isInteger(x)&&x>=lo&&x<=hi;
  const physicalIndex=i=>(i%8)*4+(i>>3);
  function model(m){
    const dims=[[256,64],[64,16],[64,64],[64,32],[32,16]];
    check(m.format==='Motion-4.1'&&m.shifts.join()==='8,7,7,7'&&m.heads.join()==='8,3,3,2'&&
          m.layers.length===5,'model layout');
    for(const [i,[k,n]] of dims.entries()){
      const a=m.layers[i];
      check(k===a.k&&n===a.n&&a.bias.length===n&&a.weights.length===k*n&&
        a.weights.every(x=>valid(x,-128,127))&&a.bias.every(x=>valid(x,-2147483648,2147483647)),'layer '+i);
    }
    return m.layers;
  }
  function input(m,program,pixels,options={}){
    const count=pixels.length/1024,physical=Math.ceil(count/8)*8;
    const {batch=16,waves=2,npuBudget=1000000,gpuBudget=1000000,
      snapshot=false,reuse=true}=options;
    check(pixels instanceof Uint8Array&&valid(count,1,limit)&&pixels.every(v=>v<=127),'4×16×16, unsigned values 0..127');
    check(valid(batch,8,limit)&&batch%8===0,'batch must be a multiple of 8');
    check(valid(waves,1,4)&&valid(npuBudget,1,16777215)&&valid(gpuBudget,1,16777215),'waves or watchdog');
    check(valid(program.words.length,1,256),'G7 program');
    const words=new Uint32Array((map.pixels+physical*1024)>>>2),bytes=new Uint8Array(words.buffer);
    words.set([magic,count,batch,physical,program.words.length,waves,npuBudget,gpuBudget,+snapshot,+reuse]);
    words.set(program.words,map.code/4);
    model(m).forEach((l,i)=>{
      const base=map['w'+(i+1)];
      if(i<4)bytes.set(l.weights,base);
      else l.weights.forEach((v,k)=>bytes[base+(k&~31)+physicalIndex(k%32)]=v);
      words.set(l.bias,map['b'+(i+1)]/4);
    });
    bytes.set(pixels,map.pixels);
    return {words,count,physical,batch,waves,npuBudget,gpuBudget,snapshot,reuse};
  }
  function winner(a,cols){
    let offset=0,packed=0;
    for(let p=0;p<cols.length;p++){
      let best=0;
      for(let c=1;c<cols[p];c++)if(a[offset+c]>a[offset+best])best=c;
      packed|=best<<(8*p);offset+=cols[p];
    }
    return packed>>>0;
  }
  function unpack(v){return [v&255,(v>>>8)&255,(v>>>16)&255,v>>>24]}
  function infer(m,pixels){
    const layers=model(m),n=pixels.length/1024;
    check(Number.isInteger(n),'clip length');
    function dot(layer,x){
      const {k,n,weights,bias}=layers[layer],out=new Int32Array(x.length/k*n);
      for(let i=0;i<x.length;i+=k)for(let j=0;j<n;j++){
        let sum=bias[j];
        for(let t=0;t<k;t++)sum+=x[i+t]*weights[j*k+t];
        out[i/k*n+j]=sum;
      }
      return out;
    }
    const clip=(v,q)=>Math.min(127,Math.max(0,(v+(1<<(q-1)))>>q));
    const relu=(a,q)=>Uint8Array.from(a,v=>clip(v,q));
    const h1=relu(dot(0,pixels),8),feature=dot(1,h1),packed=new Uint8Array(n*64);
    for(let i=0;i<packed.length;i++)packed[i]=clip(feature[(i&~63)+(i&3)*16+((i&63)>>>2)],7);
    const h3=relu(dot(2,packed),7),h4=relu(dot(3,h3),7),scores=dot(4,h4);
    const prediction=Uint32Array.from({length:n},(_,i)=>winner(scores.subarray(i*16,i*16+16),M.heads));
    return {h1,feature,packed,h3,h4,scores,prediction};
  }
  function score(predictions,labels){
    if(!labels)return null;
    check(labels.length===predictions.length*4,'label count');
    const hits=[0,0,0,0],errors=[];
    for(const [i,packed] of predictions.entries()){
      const result=unpack(packed),actual=labels.subarray(i*4,i*4+4);
      let all=true;
      for(let j=0;j<4;j++){
        if(result[j]===actual[j])hits[j]++;else all=false;
      }
      if(!all)errors.push(i);
    }
    return {hits,errors,joint:predictions.length-errors.length};
  }
  return {map,magic,limit,modes,record,input,infer,score,physicalIndex,unpack,check};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=MotionNet;
