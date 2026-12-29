// Create ABI-level input and independent expected bytes for four-state
// simulation and the native pin replay. The full original fixtures always
// use FabricRuns, including its blank-image and tie policy.
const fs=require('node:fs'),D=require('../site/n75.js'),R=require('../site/fabric-runs.js');
const model=require('../experiments/digits/model.json'),samples=fs.readFileSync('experiments/digits/test.bin');
function dense(opts,seed=931){
  const d=D.layout(opts),{m,k,n,h}=d;
  const next=()=>seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  const bytes=size=>Int8Array.from({length:size},()=>next()>>>24);
  const tensors={a:bytes(m*k),w:bytes((h||n)*k),w2:bytes(h*n),
    bias:Int32Array.from({length:h+n},(_,i)=>i===1?2147483647:i===2?-2147483648:(next()>>14))};
  const input=D.pack(d,tensors);
  // Poison padding. An erroneous extra dot or invalid channel must fail.
  const raw=new Uint8Array(input.buffer);
  for(let i=0;i<m;i++)raw.fill(0x81,d.a+i*d.kp+k,d.a+(i+1)*d.kp);
  for(let i=0;i<(d.hp||n);i++)raw.fill(0x7f,d.w+i*d.kp+(h&&i>=h?0:k),d.w+(i+1)*d.kp);
  if(h)for(let i=0;i<n;i++)raw.fill(0x80,d.w2+64*i+h,d.w2+64*i+64);
  return {d,input,...D.reference(d,input)};
}
function matrix(seed=13){
  const input=R.inputs(seed);
  return {d:D.matrix(),input:new Uint32Array(input.buffer),out:R.matrix(input),hidden:[]};
}
function digits(m,stress=false){
  const d=D.digits(m),images=Array.from({length:m},(_,i)=>m<=10?model.examples[i]:samples.subarray(64*i,64*i+64));
  let network=model;
  if(stress){
    images[0]=Array(64).fill(0);
    network={...model,weights:model.weights.slice(),bias:model.bias.slice()};
    // All equal logits test stable argmax even for negative scores.
    network.weights.fill(0,1536);network.bias.fill(-871,24);
  }
  const input=R.batchInput(network,images),expected=images.map(im=>R.infer(network,im));
  const out=Int32Array.from(expected.flatMap(r=>[...r.scores,r.prediction,+(r.prediction!==10)]));
  const hidden=Uint8Array.from(expected.flatMap(r=>r.hidden));
  return {d,input,out,hidden};
}
const trials=()=>[
  dense({m:1,k:1,n:1}),dense({m:35,k:9,n:17,h:7,shift:8,bias:true}),
  dense({m:63,k:129,n:7,h:61,shift:13,relu:true}),
  digits(1),digits(2,true),digits(3),digits(4),digits(17,true),
  dense({m:33,k:256,n:127,bias:true}),dense({m:65,k:64,n:21,h:8,shift:0,bias:false}),
  dense({m:39,k:1,n:67,h:51,shift:30}),dense({m:67,k:65,n:31,relu:true}),
  dense({m:41,k:127,n:64,h:64,shift:11}),digits(10),matrix(),digits(2000)
];
function generate(){
  const full=!process.argv.includes('--quick');
  const list=trials();if(!full)list.splice(-2);
  const txt=[String(list.length)],hex=x=>(x>>>0).toString(16).padStart(8,'0');
  const lines=(v,width)=>{
    for(let i=0;i<v.length;i+=width)txt.push(Array.from(v.slice(i,i+width),hex).reverse().join(''));
  };
  for(const [i,{d,input,out,hidden}] of list.entries()){
    const stall=+(i<list.length-(full?3:1)&&i%2===1);
    txt.push([d.m,d.k,d.n,d.h,d.flags,d.a,d.w,d.regs[5],d.y,d.inputBytes/16,d.words,stall].join(' '));
    lines(input,4);lines(out,4);
    if(d.h){
      const padded=new Uint8Array(d.m*d.hp);
      for(let j=0;j<d.m;j++)padded.set(hidden.slice(j*d.h,j*d.h+d.h),j*d.hp);
      lines(new Uint32Array(padded.buffer),2);
    }
  }
  fs.writeFileSync('generated/n75-vectors.txt',txt.join('\n')+'\n');
  console.log('N75 vectors',list.length,'descriptors',list.reduce((s,v)=>s+v.d.macs,0),'useful MACs');
}
if(require.main===module)generate();
module.exports={dense,matrix,digits,trials};
