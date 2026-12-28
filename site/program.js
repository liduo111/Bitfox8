// .bfx transport and the actual AXI4-Lite loader protocol. The same host
// code is used from the offline workbench, the CLI and the replay tests.
const BFProgram=(()=>{
  const BASE=0x40004000, MAGIC=0x31584642; // BFX1, little endian
  const faults=['正常','取指超出程序','非法指令或移位量','私有内存越界','调用栈溢出',
                '调用栈为空','数组下标越界或 TRAP','程序计数器越界','总线访问被拒绝'];
  function crcWord(crc,word){
    for(let bit=15;bit>=0;bit--){
      const feedback=((crc>>>15)^(word>>>bit))&1;
      crc=((crc<<1)&65535)^(feedback?0x1021:0);
    }
    return crc;
  }
  function image(input,{target=6,entry=0}={}){
    if(!input||!Number.isInteger(input.length)||input.length<1||input.length>4096)
      throw Error('程序长度必须为 1 到 4096 字');
    if(!Number.isInteger(entry)||entry<0||entry>=input.length)throw Error('入口在程序范围以外');
    if(![0,1,2,4,5,6].includes(target))throw Error('无效场景或受保护的菜单');
    const header=(entry<<16)|(target<<13)|input.length;
    let crc=crcWord(crcWord(0xffff,header>>>16),header&65535);
    const words=new Uint16Array(input.length);
    for(let i=0;i<input.length;i++){
      const word=input[i];
      if(!Number.isInteger(word)||word<0||word>65535)throw Error('指令超出 16 位范围');
      words[i]=word;crc=crcWord(crc,word);
    }
    return {target,entry,header,words,crc};
  }
  function validate(program){
    const pkg=image(program.words,program);
    if(pkg.crc!==program.crc || pkg.header!==program.header)throw Error('镜像校验失败');
    return pkg;
  }
  function pack(program){
    const {header,words,crc}=validate(program);
    const data=new DataView(new ArrayBuffer(10+words.length*2));
    data.setUint32(0,MAGIC,true);data.setUint32(4,header,true);data.setUint16(8,crc,true);
    words.forEach((w,i)=>data.setUint16(10+i*2,w,true));
    return new Uint8Array(data.buffer);
  }
  function unpack(bytes){
    const data=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    if(data.byteLength<12||data.getUint32(0,true)!==MAGIC)throw Error('需要 BFX1 格式的 .bfx 文件');
    const header=data.getUint32(4,true),crc=data.getUint16(8,true),n=header&8191;
    if(data.byteLength!==10+2*n||n>4096)throw Error('文件长度和指令数不符');
    const words=Uint16Array.from({length:n},(_,i)=>data.getUint16(10+2*i,true));
    return validate({header,words,crc,entry:header>>>16,target:header>>>13&7});
  }
  function attach(chip){
    const mem=chip.memory.buffer;
    const counters=new Uint32Array(mem,chip.state(),32);
    const ram=new Uint8Array(mem,chip.ram(),256);
    function tx(offset,value,write){
      const code=chip.access_word(BASE+offset,value,15,+write);
      if(code!==0)throw Error('装载器拒绝访问 +'+offset.toString(16)+'，响应 '+code);
      return counters[30];
    }
    const read=off=>tx(off,0,false),write=(off,data)=>tx(off,data,true);
    function cpu(){
      const [pc,a,x,flags,depth,word,mode,extended,instructions,clocks,local,wait,fault,halted,running,cart]=
        new Uint32Array(mem,chip.cpu_state(),16);
      return {pc,a,x,flags,depth,word,mode,extended,instructions,clocks,local,wait,fault,halted,running,cart};
    }
    function load(program){
      const {header,crc,words}=validate(program);
      chip.begin_trace();
      if(!(read(0)&16))throw Error('请在游戏库空闲时提交程序');
      write(4,header);
      for(let i=0;i<words.length;i++)write(8,(i<<16)|words[i]);
      if(read(8)!==words.length||read(12)!==crc){
        write(20,1);throw Error('硬件字数或 CRC 校验失败，已取消提交');
      }
      write(12,0xb1650000|crc);
      const generation=read(20);
      if(read(16)!==header||(read(0)&7)!==6)throw Error('程序提交后回读失败');
      return {clocks:counters[23],reads:counters[24],writes:counters[25],generation,crc};
    }
    function run({start=true,edges=0,held=0,budget=65536,stop=-1}={}){
      const rc=chip.cpu_run(+start,edges,held,budget,stop);
      const state=cpu();
      if(rc<0)throw Error((state.fault?faults[state.fault]:'运行超时或当前状态不允许启动')+
                         ' · PC $'+state.pc.toString(16).padStart(3,'0').toUpperCase());
      return {...state,rc};
    }
    return {cpu,ram,read,write,load,run,launch:()=>write(20,2),select:n=>write(16,n)};
  }
  return {image,pack,unpack,attach,crcWord,faults,BASE};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=BFProgram;
