// A second use of FoxRT. A Fox 3 kernel and a Fox 4.1 application
// operate on 384 sensor records. Nothing is copied to XRAM at runtime
// by this script. The device owns the projection, normalization and DMA.
const Pulse=(()=>{
  const web=typeof module==='undefined',F=web?Fox3:require('./fox3.js');
  const {check}=web?MotionNet:require('./motion-net.js');
  function prepare(kernel,seed=81){
    check(Number.isInteger(seed)&&seed>=0&&seed<=0xffffffff,'sensor seed');
    const gpu=F.compile(kernel).gpu,input=new Uint32Array(57344/4);
    input[0]=gpu.words.length;input.fill(0x01010101,192,196);input.set(gpu.words,256);
    let state=seed;
    function next(){state=(Math.imul(state,1664525)+1013904223)>>>0;return state>>>24}
    const a=new Int8Array(input.buffer,8192,49152),w=new Int8Array(input.buffer,4096,4096);
    for(let i=0;i<a.length;i++)a[i]=next()-128;
    for(let i=0;i<w.length;i++)w[i]=(next()&31)-16;
    return {input,gpu,a,w};
  }
  function run(rt,{source,kernel,seed=81,...options}){
    const {input,gpu,a,w}=prepare(kernel,seed);
    const r=rt.application({...options,source,input}),{cores,raw,trace:{counts:c}}=r;
    const read=offset=>rt.bus.read(offset,12288).words;
    const linear=new Int32Array(read(65536).buffer),scores=read(131072),archive=read(196608);
    check(raw[16]===0x50554c53&&raw[7]===cores&&raw[32]===49152,'Pulse completion');
    check(raw[4]===c.waitRows&&raw[5]===114688&&c.posts===1,'Pulse timeline');
    check(c.cpuDots===3072&&c.npuIssue===1536&&c.dmaBoth>0,'Pulse overlap');
    check(raw[1]&&raw[2]&&raw[3],'Pulse tickets');
    let sum=0;
    const sums=new Uint32Array(cores),xor=new Uint32Array(cores);
    for(let i=0;i<archive.length;i++)check(archive[i]===input[2048+i],'archive '+i);
    for(let i=0;i<384;i++){
      xor[i%cores]^=input[2048+32*i];
      for(let j=0;j<32;j++){
        let x=0;
        for(let k=0;k<128;k++)x+=a[128*i+k]*w[128*j+k];
        const y=Math.min(127,Math.max(0,(x+64)>>7)),addr=32*i+j;
        check(x===linear[addr]&&y===scores[addr],'Pulse projection '+addr);
        sums[(i>>1)%cores]+=y;sum+=y;
      }
    }
    for(let i=0;i<cores;i++)check(raw[8+i]===xor[i]&&raw[12+i]===sums[i],'Pulse partial '+i);
    check(sum===raw[6],'Pulse reduction');
    return {...r,mode:'pulse',verified:true,linear,scores,seed,sum,deviceWords:gpu.words.length};
  }
  return {prepare,run};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Pulse;
