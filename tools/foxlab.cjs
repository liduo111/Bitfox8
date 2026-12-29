#!/usr/bin/env node
// Compile and measure a library plan. All device results come from G7.
const fs=require('node:fs'),path=require('node:path');
const G=require('../site/g7.js'),Host=require('../site/g7-host.js');
const B=require('../site/fox-blas.js'),N=require('../site/fox-nn.js'),L=require('../site/fox-gallery.js');
const P=require('../site/fox-profile.js');
const O=require('../site/fox-offload.js'),CPU=require('../site/b32.js');
const usage='node tools/foxlab.cjs gemm|dense|mlp|classify|axpy|dot|asum|scal [--job input.json] [--split] [--b32] [--waves N] [--tune total|cycles|cold] [-o prefix]';
const check=(ok,m)=>{if(!ok)throw Error(m)};
function main(){
  const [kind,...args]=process.argv.slice(2),opts=new Map();
  if(kind==='--help'){console.log(usage);return}
  check(['gemm','dense','mlp','classify','axpy','dot','asum','scal'].includes(kind),usage);
  while(args.length){
    const key=args.shift();
    check(['--job','--split','--b32','--waves','--tune','-o'].includes(key)&&!opts.has(key),usage);
    const flag=key==='--split'||key==='--b32';
    if(!flag)check(args.length,usage);
    opts.set(key,flag?true:args.shift());
  }
  const job=opts.has('--job')?JSON.parse(fs.readFileSync(opts.get('--job'),'utf8')):{};
  const options={...job.options};
  if(opts.has('--waves'))options.waves=Number(opts.get('--waves'));
  if(opts.has('--split')){
    check(['classify','mlp','dense','gemm'].includes(kind),'--split 需要矩阵或网络运算');
    options.fused=false;
  }
  check(!opts.has('--tune')||['gemm','dense','mlp'].includes(kind),'--tune 仅用于 gemm、dense 或 mlp');
  check(!(opts.has('--waves')&&opts.has('--tune')),'--waves 与 --tune 互斥');
  const mod=new WebAssembly.Module(fs.readFileSync(path.join(__dirname,'../generated/bitfox.wasm')));
  const g=Host.attach(new WebAssembly.Instance(mod).exports);
  let p,q,selection;
  if(kind==='classify'){
    check(!job.data,'classify 使用随包模型和样本');
    const x=fs.readFileSync(path.join(__dirname,'../experiments/digits/test.bin'));
    const model=require('../experiments/digits/model.json');
    const images=Array.from({length:2000},(_,i)=>x.subarray(i*64,i*64+64));
    p=N.classifier({aligned:true,...options});
    q=N.classify(g,p,model,images,{capture:20});
    q.values=q.raw.filter((x,i)=>i%12===10);
  }else{
    if(kind==='gemm')p=B.gemm({m:31,n:27,k:43,type:'fp16',...options});
    else if(kind==='dense')p=N.dense({samples:63,inputs:61,outputs:51,type:'fp16',...options});
    else if(kind==='mlp')p=N.mlp({samples:31,inputs:39,hidden:23,outputs:24,type:'bf16',...options});
    else p=B.vector({n:4093,alpha:-1.35,...options,op:kind});
    const input=job.data??L.data(p,job.seed);
    if(opts.has('--tune')){
      const {algorithm,...spec}=p;
      const config={objective:opts.get('--tune')};
      const best=kind==='mlp'?N.tuneMLP(g,{samples:p.m,inputs:p.k,hidden:p.h,outputs:p.n,
        type:p.type,shift:p.shift,fused:p.fused},input,config):B.tune(g,spec,input,config);
      p=best.plan;selection={objective:best.objective,trials:best.trials,winner:best.metrics};
    }
    q=B.measure(g,p,input,{capture:16});
  }
  const {kernel,source,pack,unpack,...spec}=p;
  let offload,b32;
  if(opts.has('--b32')){
    offload=O.run(g,p,q.input);
    check(offload.raw.every((v,i)=>v===q.raw[i]),'B32 调度的结果不匹配');
    const {load,input,launches,release}=offload;
    b32={load,input,launches,release};
  }
  const report={kind,spec,selection,b32,stats:q.stats,profile:q.profile,sourceMap:kernel.map,
    words:kernel.words.length,values:q.values.length,type:q.values instanceof Float32Array?'fp32':'int32',
    device:{offset:p.at??131072,count:q.raw.length,args:kind==='classify'?[]:[0]}};
  console.log(JSON.stringify({kind,words:report.words,waves:q.stats.waves,cycles:q.stats.cycles,
    total:q.stats.total,cold:q.stats.cold,values:report.values,first:Array.from(q.values.slice(0,6)),
    winner:selection?.winner,b32:b32?.launches.map(x=>x.b32)}));
  if(opts.has('-o')){
    const prefix=opts.get('-o');
    fs.mkdirSync(path.dirname(prefix),{recursive:true});
    const save=(suffix,value)=>fs.writeFileSync(prefix+suffix,value);
    if(offload){save('.host.fox3',offload.code.source);save('.bfx2',CPU.pack(offload.code.cpu))}
    save('.fox3',source);save('.g7',kernel.asm);save('.bfg7',G.pack(kernel));
    save('.input.bin',q.input);save('.raw.bin',q.raw);save('.values.bin',q.values);
    save('.json',JSON.stringify(report,null,2)+'\n');save('.windows.csv',P.csv(q.profile));
  }
}
try{main()}catch(e){console.error(e.message);process.exitCode=1}
