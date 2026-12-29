// Floating demo inputs. The two paths execute separate G7 programs.
const FPRuns=(()=>{
  const web=typeof module==='undefined';
  const Z=web?G7Runs:require('./g7-runs.js');
  const view=new DataView(new ArrayBuffer(4));
  function bits(x){view.setFloat32(0,x);return view.getUint32(0)}
  function number(x){view.setUint32(0,x);return view.getFloat32(0)}
  function fixture(name){
    const poly=name==='polynomial';
    const data=new Float32Array(poly?256:768);
    for(let i=0;i<256;i++){
      data[i]=(2*i-255)/255;
      if(!poly){data[256+i]=1.25+(i%13)*0.017;data[512+i]=0.3-0.25*(i%17)/16}
    }
    if(!poly){
      data[0]=data[256]=number(0x3f800001);data[512]=number(0xbf800002);
      data[1]=data[257]=number(0x3f7fffff);data[513]=number(0xbf7ffffe);
    }
    return {input:new Uint32Array(data.buffer),at:data.byteLength};
  }
  function counters(g){
    const cap=g.read(48);
    if((cap&65536)===0)throw Error('模型缺少 FP32 硬件');
    return {lanes:cap&255,depth:cap>>8&255,beats:g.read(49),writes:g.read(50),fmas:g.read(51),mixed:g.read(52),tiles:g.read(53),overlap:g.read(54)};
  }
  function run(g,k,name,capture=3){
    const {input,at}=fixture(name);
    const q=Z.run(g,k,{capture,budget:Math.min(k.budget,100000)},input,at,256);
    q.stats.fp=counters(g);
    return q;
  }
  function split(src){
    // The example templates use simple names and constants as FMA arguments.
    return src.replace(/fma\((\w+), ([\w.]+), ([\w.]+)\)/g,'($1 * $2 + $3)');
  }
  return {bits,number,fixture,counters,run,split};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=FPRuns;
