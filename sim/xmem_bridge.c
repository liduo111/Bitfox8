// Passive observation at rising edges. A row records requests and grants
// at the SAME edge. Activity is sparse, clocks are never reconstructed.
#define XROWS 32768u
static u32 xtap[4+10*XROWS],record_x,pins[64];
EXPORT u32 xmem_capture(u32 start){
    record_x=start;
    if(start)for(int i=0;i<4;i++)xtap[i]=0;
    return (u32)xtap;
}
#include "g7_bridge.c"
#include "n75_bridge.c"
static inline void observe32(void){
    if(record_g7 && b32.g7_busy)observe_g7();
    if(record_n75 && b32.npu_busy)observe_n75();
    if(!record_x)return;
    u32 cycle=xtap[0]++;
    if(record_x==2)return;
    if(!(b32.mem_req|b32.mem_lock|b32.tx_valid|b32.local_take))return;
    if(xtap[1]>=XROWS){xtap[2]++;return;}
    u32 *row=xtap+4+10*xtap[1]++;
    row[0]=cycle;row[1]=b32.mem_req|(b32.mem_take<<8)|(b32.mem_op<<16);
    for(int i=0;i<4;i++)row[2+i]=b32.mem_addr[i];
    row[6]=b32.mem_lock|(b32.local_take<<4)|(b32.local_wr<<5)|(b32.xbusy<<6)|
           (b32.xirq<<8)|(b32.tx_valid<<10)|(b32.tx_write<<11)|(b32.tx_owner<<12)|
           (b32.tx_resp<<14)|(b32.tx_strb<<16);
    row[7]=b32.tx_addr;row[8]=b32.tx_data;row[9]=b32.pc;
}
static inline void step32(void){b32_tick();observe32();}
static void xmem_idle_inputs(void){
    b32.s_mem_awvalid=b32.s_mem_wvalid=b32.s_mem_arvalid=0;
    b32.s_mem_bready=b32.s_mem_rready=b32.acc_valid=0;
}
// Test driver for the public wide pins only. The regular debugger owns
// every edge while the CPU runs. No injection into the SRAM arrays.
EXPORT u32 xmem_pins(void){return (u32)pins;}
EXPORT int xmem_step(void){
    b32_eval(0);
    if(b32.running)return -1;
    u32 f=pins[0];
    b32.s_mem_awvalid=f&1;b32.s_mem_wvalid=(f>>1)&1;b32.s_mem_wlast=(f>>2)&1;
    b32.s_mem_bready=(f>>3)&1;b32.s_mem_arvalid=(f>>4)&1;b32.s_mem_rready=(f>>5)&1;
    b32.s_mem_awaddr=pins[1];b32.s_mem_araddr=pins[2];
    b32.s_mem_awid=pins[3]&15;b32.s_mem_awlen=(pins[3]>>4)&255;
    b32.s_mem_awsize=(pins[3]>>12)&7;b32.s_mem_awburst=(pins[3]>>15)&3;
    b32.s_mem_awlock=(pins[3]>>17)&1;
    b32.s_mem_arid=pins[4]&15;b32.s_mem_arlen=(pins[4]>>4)&255;
    b32.s_mem_arsize=(pins[4]>>12)&7;b32.s_mem_arburst=(pins[4]>>15)&3;
    b32.s_mem_arlock=(pins[4]>>17)&1;
    b32.s_mem_wstrb=pins[5]&65535;
    for(int i=0;i<4;i++)b32.s_mem_wdata[i]=pins[6+i];
    b32.acc_valid=pins[10]&3;b32.acc_op=(pins[10]>>2)&15;
    b32.acc_word=pins[11];b32.acc_be=pins[12];
    for(int i=0;i<8;i++)b32.acc_din[i]=pins[13+i];
    step32();
    xmem_idle_inputs();
    pins[32]=b32.s_mem_awready|(b32.s_mem_wready<<1)|(b32.s_mem_bvalid<<2)|
        (b32.s_mem_arready<<3)|(b32.s_mem_rvalid<<4)|(b32.s_mem_rlast<<5)|
        (b32.s_mem_bresp<<6)|(b32.s_mem_rresp<<8)|(b32.s_mem_bid<<10)|(b32.s_mem_rid<<14);
    for(int i=0;i<4;i++)pins[33+i]=b32.s_mem_rdata[i];
    pins[37]=b32.acc_ready|(b32.acc_rvalid<<2)|(b32.xbusy<<4)|(b32.xirq<<6);
    for(int i=0;i<8;i++)pins[38+i]=b32.acc_dout[i];
    return 0;
}
