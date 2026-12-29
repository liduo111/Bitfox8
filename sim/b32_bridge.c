// Observe the B32 Yosys netlist. The host can only submit program words
// via AXI4-Lite. A B32 lab uses a separate WebAssembly instance so that
// its GPU and scratchpad never alias the Bitfox 8 console in another tab.
static u32 bstate[32],btrace[64*6],bhead,bstamp,breads,bwrites;
static u8 bscene[256];
#include "xmem_bridge.c"
EXPORT u32 b32_pcm(u32 count){
    return scene_pcm(count,bscene[247]==6 && !bscene[14],
                     bscene[7],bscene[11],bscene[6],bscene[8],bscene[3]);
}
EXPORT u32 b32_regs(void){return (u32)B32_REGS;}
EXPORT u32 b32_trace(void){return (u32)btrace;}
EXPORT u32 b32_scene(void){return (u32)bscene;}
EXPORT u32 b32_peek(u32 address){
    u32 j=address>>2;
    if(j>=4096)return 0;
    return B32_RAM[j%4][j>>2];
}
EXPORT u32 b32_state(void){
    b32_eval(0);
    bstate[0]=b32.pc;bstate[1]=b32.insn;bstate[2]=b32.valid;bstate[3]=b32.running;
    bstate[4]=b32.halted;bstate[5]=b32.fault;bstate[6]=b32.ready;bstate[7]=b32.frame_id;
    bstate[8]=b32.cycles;bstate[9]=b32.retired;bstate[10]=b32.stalls;bstate[11]=b32.redirects;
    bstate[12]=b32.timer;bstate[13]=b32.vector_pc;bstate[14]=b32.epc;bstate[15]=b32.cause;
    bstate[16]=b32.irq_status;bstate[17]=b32.irq_take;bstate[18]=b32.waiting;
    bstate[19]=b32.req;bstate[20]=b32.wr;bstate[21]=b32.address;bstate[22]=b32.wdata;
    bstate[23]=b32.lanes;bstate[24]=b32.ack;bstate[25]=b32.rdata;bstate[26]=bhead;
    bstate[27]=breads;bstate[28]=bwrites;bstate[29]=b32.dma_irq;
    return (u32)bstate;
}
static void b32_video(int reset){
    if(reset||b32.we||b32.mesh_we){
        v6.reset=ride.reset=reset;v6.start=ride.start=0;
        v6.we=ride.we=!reset&&b32.we;v6.wa=ride.wa=b32.scene_addr;v6.wd=ride.wd=b32.dout;
        v6.mesh_we=!reset&&b32.mesh_we;v6.mesh_addr=b32.mesh_addr;v6.mesh_data=b32.mesh_data;
        v6_tick();ride_tick();
        v6.reset=ride.reset=v6.we=ride.we=v6.mesh_we=0;
    }
    if(!reset&&b32.we)bscene[b32.scene_addr]=b32.dout;
}
static void b32_clear_observers(void){
    motor_reset();
    bhead=bstamp=breads=bwrites=0;
    for(int j=0;j<256;j++)bscene[j]=0;
    for(int j=0;j<32;j++)stats6[j]=0;
    b32_video(1);
}
EXPORT void b32_power(void){
    g7_capture(0);xmem_capture(0);xmem_idle_inputs();
    b32.fire=0;b32.reset=1;
    b32.s_axi_awvalid=b32.s_axi_wvalid=b32.s_axi_arvalid=0;
    b32.s_axi_bready=b32.s_axi_rready=1;
    b32.v6_cycles=b32.v6_writes=0;
    step32();b32.reset=0;
    b32_clear_observers();
}
EXPORT int b32_access(u32 addr,u32 value,u32 mask,u32 write){
    b32_eval(0);
    if(b32.running)return -1; // a paused debugger must not retire an instruction
    b32.s_axi_awaddr=b32.s_axi_araddr=addr;b32.s_axi_wdata=value;b32.s_axi_wstrb=mask&15;
    b32.s_axi_awvalid=b32.s_axi_wvalid=!!write;b32.s_axi_arvalid=!write;
    for(int j=1;j<=128;j++){
        step32();b32_video(0);
        if(b32.s_axi_awready)b32.s_axi_awvalid=0;
        if(b32.s_axi_wready)b32.s_axi_wvalid=0;
        if(b32.s_axi_arready)b32.s_axi_arvalid=0;
        if(write?b32.s_axi_bvalid:b32.s_axi_rvalid){
            bstate[30]=b32.s_axi_rdata;bstate[31]=j;
            int status=write?b32.s_axi_bresp:b32.s_axi_rresp;
            if(!status && write && addr==0x40005010 && value==1)b32_clear_observers();
            return status;
        }
    }
    return -2;
}
EXPORT int b32_ready(void){
    for(int i=0;i<4100;i++){
        b32_eval(0);
        if(b32.ready)return i;
        step32();
    }
    return -1;
}
// Stop reasons: 0 idle, 1 SHOW, 2 HLT, 3 instruction budget,
// 4 breakpoint before execution, 5 clock budget, 6 precise trap.
EXPORT int b32_run(u32 start,u32 held,u32 edges,u32 budget,u32 stop,u32 clocks){
    if(!budget||!clocks||clocks>4194304)return -1;
    b32_eval(0);
    if(b32.fault)return 6;
    if(b32.halted)return 2;
    if(start){
        if(!b32.ready||b32.running)return -2;
        b32.buttons=held&63;b32.pressed=edges&63;
        b32.fire=1;step32();b32.fire=0;
    }
    b32_stop=stop;
    for(u32 j=0;j<clocks;j++){
        b32_eval(2);
        if(b32.fault)return 6;
        if(!b32.running)return b32.halted?2:0;
        if(b32.valid && !b32.waiting && !b32.irq_take && b32.pc==stop)return 4;
        observe32();
        if(b32.tx_valid&&b32.tx_owner==0){if(b32.tx_write)bwrites++;else breads++;}
        if(b32.we||b32.mesh_we)b32_video(0);
        if(b32.commit){
            u32 at=6*(bhead++&63);
            btrace[at]=b32.pc;btrace[at+1]=b32.insn;btrace[at+2]=b32.cycles+1;
            btrace[at+3]=b32.reg_we?b32.reg_dst:b32.we?16:b32.req&&b32.wr?17:0;
            btrace[at+4]=b32.we?b32.dout:b32.wr?b32.wdata:b32.reg_data;
            btrace[at+5]=b32.we?b32.scene_addr:b32.address;
            if(b32.show){bstamp=b32.frame_id;return 1;}
            if(!--budget){b32_eval(0);return b32.halted?2:3;}
        }
    }
    b32_eval(0);
    return b32.fault?6:b32.halted?2:5;
}
// Same GPU input strobes, color stream and timing counters as the
// console. Observe the 320 x 192 RGB565 stream before scanout.
EXPORT int b32_draw(void){
    last_cart=6;last_phase=bstamp;last_art=0;
    for(int j=0;j<32;j++)stats6[j]=0;
    stats6[11]=b32.shader_length;stats6[12]=bstamp;
    v6.mesh_control=b32.mesh_control;v6.mesh_addr=b32.mesh_addr;
    v6.length=b32.shader_length;v6.stamp=bstamp;v6.cart=6;v6.shared_art=0;
    v6.code0=b32.code0;v6.code1=b32.code1;v6.code2=b32.code2;v6.code3=b32.code3;
    v6.code4=b32.code4;v6.code5=b32.code5;v6.code6=b32.code6;v6.code7=b32.code7;
    ride.debug=(b32.mesh_control>>29)&3;
    int rc=(bscene[247]==6&&!b32.shader_length)?
        fast6(stats6,0,0,0):full6(stats6,0,0,b32.shader_length);
    b32.v6_cycles=stats6[0];b32.v6_writes=stats6[1];
    return rc;
}
