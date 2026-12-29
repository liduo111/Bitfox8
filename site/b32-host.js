// B32 host/debugger used by both the browser and the command line.
const B32Host=(()=>{
  const M=typeof module!=='undefined'&&module.exports?require('./b32.js'):B32;
  const faults=['正常','取指越界','非法指令或保留位','跳转目标无效','访存未对齐',
    '除数为零','程序触发 TRAP','系统寄存器或中断返回无效','总线错误'];
  const reasons=['空闲','SHOW','HLT','指令预算','断点','时钟预算','异常'];
  function attach(w){
    const mem=w.memory.buffer;
    const state=new Uint32Array(mem,w.b32_state(),32);
    const regs=new Uint32Array(mem,w.b32_regs(),16),scene=new Uint8Array(mem,w.b32_scene(),256);
    const history=new Uint32Array(mem,w.b32_trace(),64*6);
    const pixels=new Uint16Array(mem,w.v6_preview(),61440);
    const gpu=new Uint32Array(mem,w.v6_stats(),32);
    let hostCycles=0;
    function status(){
      w.b32_state();
      const [pc,insn,valid,running,halted,fault,ready,frame,cycles,retired,stalls,redirects,
             timer,vector,epc,cause,irq,taking,waiting,req,wr,address,wdata,lanes,ack,rdata,head,reads,writes,dma]=state;
      return {pc,insn,valid,running,halted,fault,ready,frame,cycles,retired,stalls,redirects,
              timer,vector,epc,cause,irq,taking,waiting,req,wr,address,wdata,lanes,ack,rdata,head,reads,writes,dma};
    }
    function trace(n=64){
      const end=status().head;const list=[];
      for(let i=Math.max(0,end-Math.min(n,64));i<end;i++){
        const at=(i&63)*6;
        const [pc,word,cycle,dest,value,address]=history.subarray(at,at+6);
        list.push({pc,word,cycle,dest,value,address});
      }
      return list;
    }
    function tx(addr,value=0,wr=false,mask=15){
      const rc=w.b32_access(addr,value,mask,+wr);
      if(rc)throw Error('B32 AXI '+M.hex(addr)+' 响应 '+rc);
      hostCycles+=state[31];return state[30];
    }
    const read=off=>tx(M.BASE+off),write=(off,data)=>tx(M.BASE+off,data,true);
    function load(code){
      const {header,words,crc}=M.image(code);
      hostCycles=0;
      if(read(44)!==M.MAGIC)throw Error('目标不支持 BFX2');
      write(4,header);
      try{
        for(const word of words)write(8,word);
        if(read(8)!==words.length||read(12)!==crc)throw Error('B32 装载字数或 CRC 错误');
        write(12,0xb1660000|crc);
      }catch(e){write(16,2);throw e}
      if(read(16)!==header)throw Error('提交失败');
      const generation=read(20);
      return {generation,crc,hostCycles};
    }
    function launch(){
      write(16,1);
      if(w.b32_ready()<0)throw Error('B32 启动超时');
      return status();
    }
    function run({held=0,edges=0,budget=262144,stop=-1,clocks=1048576}={}){
      if(!Number.isInteger(budget)||budget<1||budget>4194304||
         !Number.isInteger(clocks)||clocks<1||clocks>4194304)throw Error('无效的执行预算');
      const rc=w.b32_run(+!status().running,held,edges,budget,stop,clocks);
      if(rc<0)throw Error('当前状态不能启动 B32');
      const s=status();
      return {...s,rc,reason:rc===6?faults[s.fault]:reasons[rc]};
    }
    function draw(){
      const rc=w.b32_draw();if(rc)throw Error('GPU 输出失败 '+rc);return pixels;
    }
    function pcm(count=800){
      if(!Number.isInteger(count)||count<1||count>4096)throw Error('音频采样数需要在 1 到 4096 之间');
      return new Int16Array(mem,w.b32_pcm(count),count);
    }
    function peek(address){
      if(!Number.isInteger(address)||address<0||address>=16384||address%4)throw Error('需要对齐的私有 SRAM 地址');
      return w.b32_peek(address)>>>0;
    }
    return {regs,scene,gpu,pixels,status,trace,peek,tx,read,write,load,launch,run,draw,pcm,power:()=>w.b32_power()};
  }
  return {attach,faults,reasons};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=B32Host;
