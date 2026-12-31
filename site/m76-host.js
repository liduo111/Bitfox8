// M76 pin driver. The host issues transactions and checks responses.
// Each step advances the complete synthesized B32 / G7 / N75 subsystem.
const M76Host=(()=>{
  const Pins=typeof module==='undefined'?M76Pins:require('./m76-pins.js');
  const X=0x20000000,CTRL=0x40006000,DDR=CTRL+0x300,PERF=CTRL+0x500,COPY=CTRL+0x600,PAIR=PERF+36;
  const word=(a,i)=>a+4*i;
  const check=(ok,why)=>{if(!ok)throw Error('M76 · '+why)};
  const pop=x=>{x&=255;x-=(x>>>1)&85;x=(x&51)+((x>>>2)&51);return (x+(x>>>4))&15};
  function attach(source,onFrame=null){
    const circuit=Pins.open(source),{p}=circuit;
    let now=0,target=null,observe=null;
    function reset(){
      target=null;observe=null;circuit.reset();now=0;
      if(onFrame)onFrame(circuit,true);
      p.s_axi_rready=1;p.s_axi_bready=1;
    }
    function step(){
      if(target)target.before(p,now);
      circuit.step();
      if(onFrame)onFrame(circuit,false);
      if(observe)observe(p,now);
      if(target)target.after(p,now);
      now++;
    }
    function measure(work){
      const start=now,value=work();
      return {cycles:now-start,value};
    }
    function tx(addr,value=0,store=false,mask=15,expected=0){
      p.s_axi_awaddr=addr;p.s_axi_araddr=addr;p.s_axi_wdata=value;p.s_axi_wstrb=mask;
      p.s_axi_awvalid=+store;p.s_axi_wvalid=+store;p.s_axi_arvalid=+!store;
      for(let i=0;i<2048;i++){
        step();
        if(p.s_axi_awready)p.s_axi_awvalid=0;
        if(p.s_axi_wready)p.s_axi_wvalid=0;
        if(p.s_axi_arready)p.s_axi_arvalid=0;
        if(store?p.s_axi_bvalid:p.s_axi_rvalid){
          const status=store?p.s_axi_bresp:p.s_axi_rresp;
          check(status===expected,'AXI-Lite 0x'+addr.toString(16)+' RESP '+status);
          return p.s_axi_rdata;
        }
      }
      throw Error('M76 · AXI-Lite timeout');
    }
    const read=addr=>tx(addr);
    const write=(addr,data,mask=15)=>tx(addr,data,true,mask);
    function wait(addr,mask=2,expected=mask,limit=1e6){
      for(let i=0;i<limit;i++){
        const value=read(addr);
        if((value&mask)===expected)return value;
      }
      throw Error('M76 · poll timeout at '+addr.toString(16));
    }
    function power(){
      reset();
      check(read(CTRL)===0x584d454d&&read(CTRL+4)===0x70600&&read(PERF)===0x4d373601,'ABI');
      const flags=read(PERF+4);
      return {hash:!!(flags&4),async:!!(flags&8),levels:flags&3};
    }
    function range(addr,words,boundary){
      check(Number.isInteger(addr)&&addr>=X&&addr%boundary===0&&words.length>0&&
            addr+4*words.length<=X+262144,'XRAM alignment / extent');
    }
    // AXI errors still retire a full burst. The two directions have
    // independent address, data and response handshakes.
    function axi({to,from,source,dest}){
      if(source)range(to,source,16);
      if(dest)range(from,dest,16);
      const start=now;
      let si=0,di=0,aw=0,ar=0,off=0,end=0,rdend=0,wi=0,ri=0;
      p.s_mem_awsize=p.s_mem_arsize=4;p.s_mem_awburst=p.s_mem_arburst=1;
      p.s_mem_bready=p.s_mem_rready=1;
      while((source&&si<source.length)||(dest&&di<dest.length)){
        check(now-start<1e6,'AXI timeout');
        if(source&&si<source.length&&!aw){
          const addr=to+si*4;
          end=Math.min(source.length,si+1024-((addr>>2)&1023));
          p.s_mem_awvalid=1;p.s_mem_awaddr=addr;p.s_mem_awid=wi++&15;
          p.s_mem_awlen=Math.ceil((end-si)/4)-1;off=si;aw=1;
        }
        if(dest&&di<dest.length&&!ar){
          const addr=from+di*4;
          rdend=Math.min(dest.length,di+1024-((addr>>2)&1023));
          p.s_mem_arvalid=1;p.s_mem_araddr=addr;p.s_mem_arid=ri++&15;
          p.s_mem_arlen=Math.ceil((rdend-di)/4)-1;ar=1;
        }
        if(aw&&off<end){
          const n=Math.min(4,end-off);
          for(let i=0;i<n;i++)p.s_mem_wdata[i]=source[off+i];
          p.s_mem_wstrb=(1<<(n*4))-1;
          p.s_mem_wvalid=1;p.s_mem_wlast=+(off+n===end);
        }
        step();
        if(p.s_mem_awready)p.s_mem_awvalid=0;
        if(p.s_mem_arready)p.s_mem_arvalid=0;
        if(p.s_mem_wvalid&&p.s_mem_wready){off+=Math.min(4,end-off);p.s_mem_wvalid=0}
        if(p.s_mem_bvalid){
          check(aw&&off===end&&!p.s_mem_bresp&&p.s_mem_bid===p.s_mem_awid,'B');
          si=end;aw=0;
        }
        if(p.s_mem_rvalid){
          const n=Math.min(4,rdend-di);
          check(ar&&!p.s_mem_rresp&&p.s_mem_rid===p.s_mem_arid&&p.s_mem_rlast===+(di+n===rdend),'R');
          for(let i=0;i<n;i++)dest[di++]=p.s_mem_rdata[i];
          if(p.s_mem_rlast)ar=0;
        }
      }
      p.s_mem_bready=p.s_mem_rready=0;
      return {words:dest,clocks:now-start,blocks:wi+ri};
    }
    const upload=(to,source)=>axi({to,source});
    const download=(from,n)=>axi({from,dest:new Uint32Array(n)});
    function tile({to,from,source,dest}){
      if(source)range(to,source,128);
      if(dest)range(from,dest,128);
      const start=now;
      let r=0,w=0,owed=0,back=0;
      const mask=n=>n>=32?255:(1<<Math.ceil(n/4))-1;
      while(owed||(source&&w<source.length)||(dest&&r<dest.length)){
        check(now-start<1e6,'tile timeout');
        if(!p.tile_rd&&dest&&r<dest.length){
          p.tile_rd=mask(dest.length-r);p.tile_ra=((from-X)>>7)+(r>>5);
        }
        if(!p.tile_wr&&source&&w<source.length){
          const n=Math.min(32,source.length-w);
          p.tile_wr=mask(n);p.tile_wa=((to-X)>>7)+(w>>5);
          p.tile_data.set(source.subarray(w,w+n));p.tile_be.fill(0);
          for(let j=0;j<n;j++)p.tile_be[j>>3]|=15<<(4*(j&7));
        }
        step();
        if(owed)for(let j=0;j<32&&back+j<dest.length;j++)
          if(owed>>(j>>2)&1)dest[back+j]=p.tile_value[j];
        owed=p.tile_rgrant;back=r;
        p.tile_rd&=~owed;p.tile_wr&=~p.tile_wgrant;
        if(owed&&!p.tile_rd)r+=32;
        if(p.tile_wgrant&&!p.tile_wr)w+=32;
      }
      return {words:dest,clocks:now-start};
    }
    const tileUpload=(to,source)=>tile({to,source});
    const tileDownload=(from,n)=>tile({from,dest:new Uint32Array(n)});
    function stage(base,fields){
      fields.forEach((v,i)=>write(word(base,i),v));
    }
    const channel=out=>DDR+(out?128:0);
    function submit(out,{remote,local,bytes,rows=1,remotePitch=0,localPitch=0,tag=1,irq=true}){
      const base=channel(out);
      stage(base,[remote,local,bytes,rows,remotePitch,localPitch]);
      write(base+28,(tag<<16)|+irq);
    }
    function completion(base,retire=true){
      const reg=i=>read(word(base,i));
      if(!(reg(8)&2))return null;
      const meta=reg(9),bytes=reg(10),cycles=reg(11),bursts=reg(12),stalls=reg(13),stats=reg(15);
      if(retire)write(base+56,1);
      const common={tag:meta>>>16,error:meta>>4&15,bytes,cycles,beats:stats&65535};
      return base===COPY ? {...common,readWait:bursts,writeWait:stalls} :
        {...common,bursts,stalls,peak:stats>>>16};
    }
    function counters(){
      const index=i=>read(PERF+4*i);
      const range=(a,n)=>Array.from({length:n},(_,j)=>index(a+j));
      return {clocks:read(CTRL+24),both:index(6),saturated:index(7),active:index(8),
        total:range(16,16),reads:range(32,8),writes:range(40,8)};
    }
    return {p,step,reset,power,measure,tx,read,write,wait,axi,upload,download,tile,tileUpload,tileDownload,
      submit,stage,completion,counters,channel,observe:fn=>{observe=fn},target:t=>{target=t},get now(){return now}};
  }
  return {attach,check,pop,X,CTRL,PERF,DDR,COPY,PAIR};
})();
if(typeof module!=='undefined')module.exports=M76Host;
