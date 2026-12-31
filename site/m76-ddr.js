// A deterministic AXI target for the browser, never a DDR PHY model.
// Delay applies to each accepted address and each write response. The
// shared profile services at most one 64-byte data beat per model tick.
const M76DDR=(()=>{
  const H=typeof module==='undefined'?M76Host:require('./m76-host.js');
  function create({capacity=4*1024*1024,latency=24,duplex=false,stalls=0,seed=76}={}){
    const {check}=H;
    check(Number.isInteger(latency)&&latency>=1&&latency<=4096,'DDR latency');
    check(Number.isInteger(stalls)&&stalls>=0&&stalls<=95,'DDR stalls');
    const bytes=new Uint8Array(capacity),words=new Uint32Array(bytes.buffer);
    const rq=[],wq=[],bq=[];
    const stats={ar:0,aw:0,r:0,w:0,b:0,readPeak:0,writePeak:0,overlap:0,latency,duplex,stalls};
    let preferWrite=false;
    const allow=()=>!stalls||(seed=(Math.imul(seed,1664525)+1013904223)>>>0)%100>=stalls;
    function before(p,t){
      p.m_ddr_arready=+(rq.length<8&&allow());
      p.m_ddr_awready=+(wq.length+bq.length<8&&allow());
      const a=rq[0],b=wq[0];
      const wantR=a&&a.time<=t&&allow(),wantW=b&&b.time<=t&&allow();
      if(!p.m_ddr_rvalid&&wantR&&(duplex||!wantW||!preferWrite)){
        p.m_ddr_rid=0;p.m_ddr_rresp=0;p.m_ddr_rlast=+(a.left===1);
        p.m_ddr_rdata.set(words.subarray(a.addr/4,a.addr/4+16));p.m_ddr_rvalid=1;
      }
      p.m_ddr_wready=+(!!wantW&&(duplex||!p.m_ddr_rvalid));
      if(!p.m_ddr_bvalid&&bq.length&&bq[0]<=t&&allow()){
        p.m_ddr_bid=1;p.m_ddr_bresp=0;p.m_ddr_bvalid=1;
      }
    }
    function after(p,t){
      function header(addr,len,size,kind,id,expected){
        check(!(addr&63)&&addr+64*(len+1)<=capacity&&size===6&&kind===1&&id===expected&&
          (addr&4095)+64*(len+1)<=4096,'invalid DDR burst');
        return {addr,left:len+1,time:t+latency};
      }
      if(p.m_ddr_arvalid&&p.m_ddr_arready){
        rq.push(header(p.m_ddr_araddr,p.m_ddr_arlen,p.m_ddr_arsize,p.m_ddr_arburst,p.m_ddr_arid,0));
        stats.ar++;stats.readPeak=Math.max(stats.readPeak,rq.length);
      }
      if(p.m_ddr_awvalid&&p.m_ddr_awready){
        wq.push(header(p.m_ddr_awaddr,p.m_ddr_awlen,p.m_ddr_awsize,p.m_ddr_awburst,p.m_ddr_awid,1));
        stats.aw++;stats.writePeak=Math.max(stats.writePeak,wq.length+bq.length);
      }
      const r=p.m_ddr_rvalid&&p.m_ddr_rready,w=p.m_ddr_wvalid&&p.m_ddr_wready;
      if(r&&w)stats.overlap++;
      if(r){
        stats.r++;p.m_ddr_rvalid=0;preferWrite=true;
        const a=rq[0];a.addr+=64;if(!--a.left)rq.shift();
      }
      if(w){
        const a=wq[0];
        check(p.m_ddr_wlast===+(a.left===1),'WLAST');
        if(p.m_ddr_wstrb[0]===0xffffffff&&p.m_ddr_wstrb[1]===0xffffffff)
          words.set(p.m_ddr_wdata,a.addr/4);
        else for(let j=0;j<64;j++)if(p.m_ddr_wstrb[j>>5]>>(j&31)&1)
          bytes[a.addr+j]=p.m_ddr_wdata[j>>2]>>((j&3)*8);
        stats.w++;preferWrite=false;a.addr+=64;
        if(!--a.left){wq.shift();bq.push(t+latency)}
      }
      if(p.m_ddr_bvalid&&p.m_ddr_bready){p.m_ddr_bvalid=0;stats.b++;bq.shift()}
    }
    return {words,bytes,stats,before,after,idle:()=>!(rq.length+wq.length+bq.length)};
  }
  return {create};
})();
if(typeof module!=='undefined')module.exports=M76DDR;
