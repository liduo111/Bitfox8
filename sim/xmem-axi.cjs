// Every 16-bit strobe, including zero, against a byte-accurate oracle.
// The next transfer reads the entire previous page while writing its
// neighbor. Each enabled byte flips all eight bits of the old data.
const assert=require('node:assert/strict'),fs=require('node:fs');
const X=require('../site/xmem.js');
const w=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports;
const x=X.attach(w),p=x.pins;
const stress=process.argv.includes('--stress');
let seed=0x416c4,reads=0,stores=0,bWait=0,rWait=0,wWait=0,early=0;
function random(){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  return seed;
}
const want=Uint32Array.from({length:2048},random);
x.power();x.upload(X.BASE,want);
const masks=Array.from({length:16},(_,i)=>((i&1?255:0)|(i&2?65280:0)|
    (i&4?0xff0000:0)|(i&8?0xff000000:0))>>>0);
const rounds=stress?256:8;
function transfer(job,n){
  let aw=true,ar=true,wb=0,rb=0,reply=false,stalledB=false,stalledR=false;
  let dataValid=false;
  const dst=(job&1)*1024,src=1024-dst;
  const rid=(job*7+3)&15,bid=(job*11)&15;
  const awDelay=job%4===0?12:job%4,arDelay=random()>>>29;
  const command=((n-1)<<4)|(4<<12)|(1<<15);
  p.fill(0);p[1]=X.BASE+4*dst;p[2]=X.BASE+4*src;p[3]=command|bid;p[4]=command|rid;
  for(let i=0;i<4096;i++){
    if(!dataValid&&wb<n&&(random()>>>30)){
      dataValid=true;
      p[5]=n===256?((job*256+wb)*40503)&65535:random()>>>16;
      for(let k=0;k<4;k++)p[6+k]=~want[dst+4*wb+k];
    }
    const last=wb===n-1;
    const sendAW=aw&&i>=awDelay,sendAR=ar&&i>=arDelay;
    const readyB=(random()>>>30)===0,readyR=(random()>>>31)===0;
    p[0]=+sendAW|(+dataValid<<1)|(+last<<2)|(+readyB<<3)|(+sendAR<<4)|(+readyR<<5);
    const f=x.step();
    if(stalledB)assert(f&4,'BVALID dropped during stall');
    if(stalledR)assert(f&16,'RVALID dropped during stall');
    if(sendAW&&(f&1))aw=false;
    if(sendAR&&(f&8))ar=false;
    if(dataValid){
      if(f&2){
        if(aw)early++;
        for(let k=0;k<4;k++)want[dst+4*wb+k]^=masks[(p[5]>>>(4*k))&15];
        dataValid=false;wb++;stores++;
      }else wWait++;
    }
    if(f&4){
      assert(!aw&&!reply&&wb===n);assert.equal((f>>>6)&3,0);assert.equal((f>>>10)&15,bid);
      if(readyB)reply=true;else bWait++;
    }
    if(f&16){
      assert(!ar&&rb<n);assert.equal((f>>>8)&3,0);assert.equal((f>>>14)&15,rid);
      assert.equal(!!(f&32),rb===n-1);
      for(let k=0;k<4;k++)assert.equal(p[33+k],want[src+4*rb+k]);
      if(readyR){reads++;rb++}else rWait++;
    }
    stalledB=!!(f&4)&&!readyB;stalledR=!!(f&16)&&!readyR;
    if(reply&&rb===n)return;
  }
  throw Error('AXI watchdog '+job);
}
for(let job=0;job<rounds;job++)transfer(job,256);
assert.deepEqual(x.download(X.BASE,2048).words,want);
console.log('PASS',stores,'different 16-bit strobes, alternate-page readback with all bits flipped under mask');
for(let n=1;n<=256;n++)transfer(n+1,n);
assert.deepEqual(x.download(X.BASE,2048).words,want);
assert(early&&rWait&&wWait&&bWait);
assert.equal(reads,stores);
console.log('PASS 1..256 beats,',reads,'reads and writes each,',early,'W before AW, stalls B/R/W',bWait,rWait,wWait);
