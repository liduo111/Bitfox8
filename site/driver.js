// Host-side INT8 reference for a future device. The network observes
// firmware telemetry and emits controller levels. It cannot write game RAM.
const Driver8=(()=>{
  function rows(w,b,x){
    return w.map((row,i)=>{
      let acc=b[i];
      for(let j=0;j<x.length;j++)acc+=row[j]*x[j];
      if(acc!==(acc|0))throw Error('INT32 overflow');
      return acc;
    });
  }
  function kernel(m,x){
    const hidden=rows(m.w1,m.b1,x).map(a=>Math.min(127,Math.max(0,(a+32)>>6)));
    return {hidden,logits:rows(m.w2,m.b2,hidden)};
  }
  function features(r){
    return [2*(r[2]-128),2*(r[4]-128),r[3]-128,8*(r[8]-128),
      6*(r[7]-6),(r[9]-128)>>2,2*(r[10]-24),2*r[6]];
  }
  function pack(m){
    const buf=new DataView(new ArrayBuffer(272));
    let at=0;
    for(const key of ['w1','w2'])for(const row of m[key])for(const v of row)buf.setInt8(at++,v);
    for(const key of ['b1','b2'])for(const v of m[key]){buf.setInt32(at,v,true);at+=4}
    if(at!==272)throw Error('model size');
    return buf;
  }
  function unpack(buf){
    let at=0;
    const matrix=(n,k)=>Array.from({length:n},()=>Array.from({length:k},()=>buf.getInt8(at++)));
    const bias=n=>Array.from({length:n},()=>{at+=4;return buf.getInt32(at-4,true)});
    return {w1:matrix(16,8),w2:matrix(4,16),b1:bias(16),b2:bias(4)};
  }
  function action(logits){
    const scores=logits.slice(0,3),turn=scores.indexOf(Math.max(...scores));
    return {turn,level:[1,0,2][turn]|(logits[3]>0?16:0)};
  }
  function attach(chip,params){
    const s=new Uint32Array(chip.memory.buffer,chip.state(),32);
    const base=0x10000000,src=base+272,dst=src+8;
    function check(rc){if(rc!==0)throw Error('host transaction '+rc)}
    function write(addr,buf){
      chip.begin_trace();
      for(let i=0;i<buf.byteLength;i+=4)check(chip.access_word(addr+i,buf.getUint32(i,true),15,1));
      if(s[24]+s[26]+s[29]||s[25]!==buf.byteLength/4)throw Error('host write trace');
      return s[23];
    }
    function read(addr,len){
      const buf=new DataView(new ArrayBuffer(len));
      chip.begin_trace();
      for(let i=0;i<len;i+=4){
        check(chip.access_word(addr+i,0,0,0));buf.setUint32(i,s[30],true);
      }
      if(s[25]+s[26]+s[29]||s[24]!==len/4)throw Error('host read trace');
      return buf;
    }
    const upload=write(base,pack(params)),loaded=unpack(read(base,272)),verify=s[23];
    function decide(r){
      const x=features(r);
      for(const v of x)if(v< -128||v>127)throw Error('feature range');
      const inputClocks=write(src,new DataView(Int8Array.from(x).buffer));
      // Separate the host-visible input and result from two additional
      // HOST transfers standing in for the missing compute device.
      const copy=read(src,8);
      let standInClocks=s[23];
      const {hidden,logits}=kernel(loaded,Array.from(new Int8Array(copy.buffer)));
      const words=new DataView(new ArrayBuffer(16));
      logits.forEach((v,i)=>words.setInt32(i*4,v,true));
      standInClocks+=write(dst,words);
      const result=read(dst,16),readClocks=s[23];
      const scores=[0,4,8,12].map(i=>result.getInt32(i,true));
      return {x,hidden,logits:scores,...action(scores),clocks:[inputClocks,readClocks,standInClocks]};
    }
    return {upload,verify,loaded,decide};
  }
  return {features,kernel,pack,unpack,action,attach};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Driver8;
