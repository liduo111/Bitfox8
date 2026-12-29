// V6.9 host driver. Every transfer uses AXI or the two public native
// sockets. The tap records the sampled edge, never an estimate of service.
const XMem=(()=>{
  const H=typeof module==='undefined'?B32Host:require('./b32-host.js');
  const BASE=0x20000000,END=BASE+262144,ADD=0x21000000,SWAP=0x22000000,CTRL=0x40006000;
  const reg=ch=>CTRL+256*(ch+1);
  const labels=['CPU / HOST','DMA 0 R','DMA 0 W','DMA 1 R','DMA 1 W','AXI4','P6','P7'];
  const operations=['READ','WRITE','ADD','SWAP'];
  function check(ok,text){if(!ok)throw Error(text)}
  function attach(w){
    const d=H.attach(w),memory=w.memory.buffer;
    const pins=new Uint32Array(memory,w.xmem_pins(),64);
    const read=addr=>d.tx(addr);
    const write=(addr,bits,mask=15)=>d.tx(addr,bits,true,mask);
    const range=n=>Array.from({length:n},(_,i)=>i);
    function power(){
      pins.fill(0);d.power();
      check(read(CTRL)===0x584d454d&&read(CTRL+4)===0x60900&&read(CTRL+8)===END-BASE,'需要 V6.9 B32 模型');
    }
    function begin(){w.xmem_capture(1)}
    function end(){
      const addr=w.xmem_capture(0);
      const [cycles,n,dropped]=new Uint32Array(memory,addr,4);
      const data=new Uint32Array(memory,addr+16,n*10);
      const rows=[];
      for(let j=0;j<data.length;j+=10){
        const requests=[],flags=data[j+6],p=data[j+1];
        for(let i=0;i<8;i++)if(p&(1<<i)){
          const word=(data[j+2+(i>>1)]>>(16*(i&1)))&65535;
          requests.push({port:i,op:(p>>>(16+i*2))&3,bank:(word>>2)&3,addr:BASE+word*4,
                         accepted:!!(p&(256<<i))});
        }
        const tx=flags&1024?{owner:(flags>>12)&3,write:!!(flags&2048),response:(flags>>14)&3,
              be:(flags>>16)&15,addr:data[j+7],data:data[j+8]}:null;
        rows.push({cycle:data[j],lock:flags&15,local:flags&16?(flags&32?'W':'R'):'',
                   busy:(flags>>6)&3,irq:(flags>>8)&3,pc:data[j+9],requests,tx});
      }
      return {cycles,dropped,rows};
    }
    function measure(work,countOnly=false){
      w.xmem_capture(countOnly?2:1);
      try{const value=work();return {...end(),value}}catch(e){w.xmem_capture(0);throw e}
    }
    function step(){check(w.xmem_step()===0,'CPU 调试过程中不能替换时钟');return pins[32]}
    function counters(){
      const at=i=>read(CTRL+4*i);
      return {cycles:at(6),active:at(7),banks:range(4).map(i=>at(8+i)),locks:range(4).map(i=>at(12+i)),
              ports:range(8).map(i=>({beats:at(16+4*i),wait:at(17+4*i),peak:at(18+4*i),writes:at(19+4*i)})),
              local:at(48),localWait:at(49)};
    }
    function submit(ch,{from=0,to,bytes,rows=1,srcPitch=0,dstPitch=0,pattern=0,fill=false,irq=false,tag=1}){
      check(ch===0||ch===1,'DMA 通道应为 0 或 1');
      const fields=[from,to,bytes,rows,srcPitch,dstPitch,pattern,((tag&65535)<<16)|(+!!irq<<1)|+!!fill];
      fields.forEach((x,i)=>{check(Number.isInteger(x),'DMA 参数缺失');write(reg(ch)+i*4,x)});
    }
    function wait(ch,all=false){
      for(let i=0;i<65536;i++){
        const value=read(reg(ch)+32);
        if(all?!(value&1):value&2)return value;
      }
      throw Error('DMA 完成超时');
    }
    function completion(ch,pop=true){
      const off=reg(ch);
      if(!(read(off+32)&2))return null;
      const meta=read(off+36),bytes=read(off+40),cycles=read(off+44);
      const readWait=read(off+48),writeWait=read(off+52);
      if(pop)write(off+56,1);
      return {meta,tag:meta>>>16,error:(meta>>4)&15,bytes,cycles,readWait,writeWait};
    }
    // One open transaction per direction. Keep VALID and payload until
    // accepted. Split at each 4 KiB boundary. Full-word tail strobes.
    function burst(address,words,store){
      const size=words.length*4;
      check(Number.isInteger(address)&&address>=BASE&&!(address&15)&&size>0&&address+size<=END,
            '突发数据地址必须在共享区内，且按 16 字节对齐');
      let clocks=0,blocks=0,k=0;
      while(k<words.length){
        const a=address+4*k,n=Math.min(words.length-k,1024-((a>>>2)&1023));
        const beats=Math.ceil(n/4),id=blocks++&15;
        let open=true,j=0,finished=false;
        pins.fill(0);
        pins[store?1:2]=a;
        pins[store?3:4]=id|((beats-1)<<4)|(4<<12)|(1<<15);
        for(let t=0;t<8192&&!finished;t++){
          const last=j===beats-1,v=k+4*j;
          if(store){
            const valid=j<beats;
            pins[0]=(+open)|(valid?2:0)|(last?4:0)|8;
            if(valid){
              const count=Math.min(4,n-4*j);
              pins[5]=(1<<(count*4))-1;
              for(let i=0;i<count;i++)pins[6+i]=words[v+i];
            }
            const f=step();clocks++;
            if(f&1)open=false;
            if(valid&&(f&2))j++;
            if(f&4){
              check(!open&&j===beats&&((f>>6)&3)===0&&((f>>10)&15)===id,'AXI 写应答错误');
              finished=true;
            }
          }else{
            pins[0]=(open?16:0)|32;
            const f=step();clocks++;
            if(f&8)open=false;
            if(f&16){
              check(!open&&!!(f&32)===last&&((f>>8)&3)===0&&((f>>14)&15)===id,'AXI 读应答错误');
              for(let i=0;i<4&&v+i<k+n;i++)words[v+i]=pins[33+i];
              j++;finished=last;
            }
          }
        }
        check(finished,'突发传输超时');k+=n;
      }
      pins.fill(0);return {words,clocks,blocks};
    }
    const upload=(address,data)=>burst(address,data,true);
    const download=(address,n)=>burst(address,new Uint32Array(n),false);
    return {d,pins,step,power,read,write,begin,end,measure,counters,submit,wait,completion,upload,download};
  }
  return {BASE,END,ADD,SWAP,CTRL,reg,labels,operations,attach};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=XMem;
