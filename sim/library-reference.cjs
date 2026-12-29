// Test-only CPU implementation. It indexes the original rectangular
// matrices directly, without using the SDK layout or packing helpers.
const {encode,decode,ref,fused}=require('./fp-reference.cjs');
const {expand,narrow}=require('./mixed-reference.cjs');
const quant=(x,bf)=>expand(narrow(encode(x),bf),bf);
function gemm(p,data){
  const {m,n,k,batch,alpha,beta,bias,activation,transposeA,transposeB,sharedB}=p;
  const int=p.type==='i8',bf=p.type==='bf16';
  const asInput=x=>int?x:quant(x,bf);
  const a=Array.from(data.a,asInput),b=Array.from(data.b,asInput);
  const out=new Uint32Array(m*n*batch);
  for(let s=0;s<batch;s++)for(let i=0;i<m;i++)for(let j=0;j<n;j++){
    const index=(s*m+i)*n+j;
    let v=0;
    for(let t=0;t<k;t++){
      const x=a[s*m*k+(transposeA?t*m+i:i*k+t)];
      const y=b[(sharedB?0:s)*n*k+(transposeB?j*k+t:t*n+j)];
      v=int?(v+x*y)|0:fused(x,y,v);
    }
    if(int){
      v=Math.imul(v,alpha);
      if(beta)v=(v+Math.imul(data.c[index],beta))|0;
      if(bias)v=(v+data.bias[j])|0;
      if(activation==='relu')v=Math.max(0,v);
    }else{
      if(alpha!==1)v=ref('VFMUL',v,encode(alpha));
      if(beta!==0)v=fused(encode(data.c[index]),encode(beta),v);
      if(bias)v=ref('VFADD',v,encode(data.bias[j]));
      if(activation==='relu')v=ref('VFMAX',v,0);
    }
    out[index]=v;
  }
  return out;
}
function vector(p,{x,y}){
  const {n,kind,alpha,waves}=p;
  if(kind==='axpy'||kind==='scal')return Uint32Array.from(x,(v,i)=>kind==='axpy'?
    fused(encode(v),encode(alpha),encode(y[i])):ref('VFMUL',encode(v),encode(alpha)));
  const part=Array.from({length:waves},()=>new Uint32Array(64));
  for(let j=0;j<Math.ceil(n/64)*64;j++){
    const w=Math.floor(j/64)%waves,l=j%64;
    const a=encode(x[j]??0),prev=part[w][l];
    part[w][l]=kind==='dot'?fused(a,encode(y[j]??0),prev):ref('VFADD',prev,a&0x7fffffff);
  }
  const acc=part[0];
  for(let i=1;i<waves;i++)for(let j=0;j<64;j++)acc[j]=ref('VFADD',acc[j],part[i][j]);
  for(let half=32;half;half>>=1)for(let j=0;j<half;j++)acc[j]=ref('VFADD',acc[j],acc[j+half]);
  return acc.slice(0,1);
}
function mlp(p,{x,w1,w2,b1,b2}){
  const {m,k,h,n,shift}=p,int=p.type==='i8',bf=p.type==='bf16';
  const y=new Uint32Array(m*n),hidden=[];
  const mult=(u,v,d)=>int?(d+u*v)|0:fused(quant(u,bf),quant(v,bf),d);
  const add=(u,v)=>int?(u+v)|0:ref('VFADD',u,encode(v));
  for(let i=0;i<m;i++){
    const features=[];
    for(let j=0;j<h;j++){
      let acc=0;
      for(let t=0;t<k;t++)acc=mult(x[i*k+t],w1[j*k+t],acc);
      acc=add(acc,b1[j]);
      const offset=shift?2**(shift-1):0;
      const v=int?Math.min(127,Math.max(0,((acc+offset)|0)>>shift)):
        decode(quant(decode(ref('VFMAX',acc,0)),bf));
      features.push(v);hidden.push(v);
    }
    for(let j=0;j<n;j++){
      let acc=0;
      for(let t=0;t<h;t++)acc=mult(features[t],w2[j*h+t],acc);
      y[i*n+j]=add(acc,b2[j]);
    }
  }
  return {y,hidden};
}
module.exports={gemm,vector,mlp};
