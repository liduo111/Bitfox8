// Shape controls and deterministic input fixtures shared by the lab,
// command-line demonstrations and hardware verification.
const FoxGallery=(()=>{
  const web=typeof module==='undefined',B=web?FoxBLAS:require('./fox-blas.js'),N=web?FoxNN:require('./fox-nn.js');
  const presets={
    dense:{m:63,n:51,k:61,type:'fp16'},
    mlp:{m:31,n:24,k:39,h:23,type:'bf16'},
    classify:{m:2000,n:10,k:64,h:24,type:'i8'}
  };
  function build(name,opts={},fused=true){
    const {m,n,k,h,type,waves,algorithm}=Object.assign({},presets[name],opts);
    if(name==='classify')return N.classifier({waves,fused,aligned:true});
    if(name==='mlp')return N.mlp({samples:m,inputs:k,hidden:h,outputs:n,type,waves,fused});
    if(name==='dense')return N.dense({samples:m,inputs:k,outputs:n,type,waves,fused,algorithm});
    throw Error('未知计算库示例');
  }
  function data(p,seed=51){
    let state=seed>>>0;
    const rnd=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)>>>16)/32768-1;
    const i8=p.type==='i8',samples=(n,fn)=>Array.from({length:n},(_,i)=>fn(i));
    const coeff=(v,scale=1)=>i8?Math.round(v*scale):Math.fround(v/13);
    if(p.kind==='gemm'){
      const {m,n,k,batch,sharedB}=p;
      const triangle=x=>Math.abs(((x%64)+64)%64-32)-16;
      const wave=(i,j)=>triangle(i-j)+.3*triangle(i*2+j)+rnd()*4;
      return {
        a:samples(m*k*batch,i=>coeff(wave(Math.floor(i/k),i%k))),
        b:samples(n*k*(sharedB?1:batch),i=>coeff(wave(Math.floor(i/k),i%k))),
        c:samples(m*n*batch,()=>coeff(rnd()*9)),bias:samples(n,()=>coeff(rnd()*15))
      };
    }
    if(p.kind==='mlp'){
      const {m,k,h,n}=p;
      return {
        x:samples(m*k,i=>coeff(((i%k+Math.floor(i/k))%23-11)*.7+rnd()*4,3)),
        w1:samples(h*k,()=>coeff(rnd()*6,5)),w2:samples(h*n,()=>coeff(rnd()*4,6)),
        b1:samples(h,()=>coeff(rnd()*14,28)),b2:samples(n,()=>coeff(rnd()*5,13))
      };
    }
    return {x:samples(p.n,()=>Math.fround(rnd()*17)),y:samples(p.n,()=>Math.fround(rnd()*53))};
  }
  function tune(g,name,opts={},onTrial){
    const spec=build(name,opts),input=data(spec);
    if(name==='dense'){
      const {m,n,k,type}=spec;
      return B.tune(g,{m,n,k,type,bias:true,activation:'relu',transposeB:true},input,{onTrial});
    }
    if(name!=='mlp')throw Error('需要全连接层或两层网络');
    const {m,n,k,h,type}=spec;
    return N.tuneMLP(g,{samples:m,inputs:k,hidden:h,outputs:n,type},input,{onTrial});
  }
  return {presets,build,data,tune};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=FoxGallery;
