// Fast clock scheduler for a complete frame step. Only commits on the CPU,
// transfers to the PPU, GPU and the scanout RAM, and the two complete video rasters
// need evaluation. Idle repeat rasters and the physical button filter are
// omitted. The browser supplies already debounced edges and sampled levels.
#define EXPORT __attribute__((visibility("default")))
static u16 output[640*480],gpuout[640*480];
static u32 gstream[800*525],packets[514*5];
EXPORT u32 gpu_image(void){return (u32)gpuout;}
EXPORT u32 gpu_pixels(void){return (u32)gstream;}
EXPORT u32 gpu_pages(void){return (u32)GPU_PAGES;}
EXPORT u32 commands(void){return (u32)packets;}
static u32 stream[800*525];
static u32 data[32],suppress_trace,cached_scan;
static u32 history[64],monitor[16];
static void record_word(void){
    // High nibble distinguishes normal cartridges (0..6), the compiled
    // race (7), and uploaded programs (8+scene). Keep the full 12-bit PC.
    u32 id=cpu.extended?(cpu.program_mode==2?8+cpu.cart:7):cpu.cart;
    history[data[7]&63]=(id<<28)|(cpu.pc<<16)|cpu.insn;
    data[7]++;
}
static u32 linkwords[3];
EXPORT u32 image(void){return (u32)output;}
EXPORT u32 trace(void){return (u32)history;}
EXPORT u32 state(void){return (u32)data;}
EXPORT u32 pixels(void){return (u32)stream;}
EXPORT u32 ram(void){return (u32)CPU_RAM;}
EXPORT u32 pages(void){return (u32)PAGES;}
// Passive tap on target completions. One row = cycle, aligned address,
// payload, then {wait[4:0],strobe[3:0],response[1:0],write,owner[1:0]}.
// m[23..29] are clocks, reads, writes, faults, rows, CPU waits, saturation.
static u32 transactions[4096*4];
EXPORT u32 bus_log(void){return (u32)transactions;}
EXPORT void begin_trace(void){for(int j=23;j<32;j++)data[j]=0;}
static void observe(void){
    data[23]++;
    if(cpu.running&&cpu.ready&&!cpu.commit)data[28]++;
    if(!cpu.tx_valid)return;
    data[24+cpu.tx_write]++;
    if(cpu.tx_resp)data[26]++;
    if(data[27]==4096){data[29]=1;return;}
    u32 i=4*data[27]++;
    transactions[i]=data[23];transactions[i+1]=cpu.tx_addr;transactions[i+2]=cpu.tx_data;
    transactions[i+3]=cpu.tx_owner|(cpu.tx_write<<2)|(cpu.tx_resp<<3)|(cpu.tx_strb<<5)|(cpu.tx_wait<<9);
}
// Test driver for an independent idle SoC instance. Only drives public AXI
// pins. No direct access to scratchpad, DMA control or response registers.
EXPORT int access_word(u32 a,u32 v,u32 s,u32 write){
    cpu.s_axi_awaddr=cpu.s_axi_araddr=a;cpu.s_axi_wdata=v;cpu.s_axi_wstrb=s&15;
    cpu.s_axi_awvalid=cpu.s_axi_wvalid=!!write;cpu.s_axi_arvalid=!write;
    cpu.s_axi_rready=cpu.s_axi_bready=1;
    for(int j=0;j<128;j++){
        cpu_tick();if(!suppress_trace)observe();
        if(cpu.mesh_we){
            v6.mesh_we=1;v6.mesh_addr=cpu.mesh_addr;v6.mesh_data=cpu.mesh_data;
            v6_tick();v6.mesh_we=0;
        }
        if(cpu.s_axi_awready)cpu.s_axi_awvalid=0;
        if(cpu.s_axi_wready)cpu.s_axi_wvalid=0;
        if(cpu.s_axi_arready)cpu.s_axi_arvalid=0;
        if(write?cpu.s_axi_bvalid:cpu.s_axi_rvalid){
            if(!suppress_trace){data[30]=cpu.s_axi_rdata;data[31]=cpu.dma_irq;}
            cpu.s_axi_rready=cpu.s_axi_bready=0;
            return write?cpu.s_axi_bresp:cpu.s_axi_rresp;
        }
    }
    return -1;
}
// Clock only the sample-enabled edge. No software oscillator or sample ROM.
// A call advances the audio tap alone. Rendering and game state are untouched.
static u16 pcm[4096];
static void motor_reset(void){
    motor.reset=1;motor.ce=0;motor_tick();motor.reset=0;
}
static u32 scene_pcm(u32 count,u32 active,u32 speed,u32 boost,u32 impact,u32 steer,u32 gap){
    if(count>4096)return 0;
    if(!active){
        motor_reset();
        for(u32 i=0;i<count;i++)pcm[i]=0;
    }else{
        motor.speed=speed&15;motor.boost=boost&1;
        motor.impact=impact&31;motor.steer=steer;motor.gap=gap;
        motor.ce=1;
        for(u32 i=0;i<count;i++){motor_tick();pcm[i]=motor.sample;}
        motor.ce=0;
    }
    return (u32)pcm;
}
EXPORT u32 motor_pcm(u32 count){
    return scene_pcm(count,cpu.cart==6 && !cpu.paused && !CPU_RAM[14],
                     CPU_RAM[7],CPU_RAM[11],CPU_RAM[6],CPU_RAM[8],CPU_RAM[3]);
}
/*SIMD*/
#include "../sim/b32_bridge.c"
EXPORT void power(void){
    if(cached_scan&&!scan_ready){build_scan_map();cached_scan=scan_ready;}
    vector_reset();motor_reset();
    cpu.s_axi_awvalid=cpu.s_axi_wvalid=cpu.s_axi_arvalid=cpu.s_axi_bready=cpu.s_axi_rready=0;
    panel.shadow=second.shadow=0;
    gpu.reset=second.reset=cpu.reset=ppu.reset=panel.reset=1;
    gpu.start=gpu.we=second.valid=cpu.fire=ppu.we=ppu.start=panel.valid=cpu.buttons=cpu.pressed=0;
    cpu_tick();ppu_tick();panel_tick();gpu_tick();second_tick();
    gpu.reset=second.reset=cpu.reset=ppu.reset=panel.reset=0;
    for(int n=0;n<256;n++){
        cpu_tick();mirror6();gpu.reset=1;gpu.wa=cpu.scene_addr;gpu_tick();
    }
    for(int i=0;i<32;i++)data[i]=0;
    for(int i=0;i<64;i++)history[i]=0;
}
static void info(void){
    data[0]=cpu.cart;data[1]=cpu.cursor;data[2]=cpu.settings;data[3]=cpu.prefs;
    data[4]=cpu.paused;data[5]=cpu.auto_mode;data[6]=panel.front;
    data[16]=cpu.cart==3?0:CPU_RAM[14];
}
// A combinational peek after the last edge. No time advances and no RAM,
// return stack, bus, core or video register is patched by the debugger.
EXPORT u32 cpu_state(void){
    cpu_eval(0);
    monitor[0]=cpu.pc;monitor[1]=cpu.a;monitor[2]=cpu.x;monitor[3]=cpu.flags;
    monitor[4]=cpu.stack_depth;monitor[5]=cpu.insn;monitor[6]=cpu.program_mode;
    monitor[7]=cpu.extended;monitor[8]=cpu.retired;monitor[9]=cpu.exec_clocks;
    monitor[10]=cpu.private_ops;monitor[11]=cpu.wait_clocks;
    monitor[12]=cpu.fault_code;monitor[13]=cpu.halted;monitor[14]=cpu.running;
    monitor[15]=cpu.cart;
    return (u32)monitor;
}
// Isolated CPU debugger only. A launch/resume uses the actual fire pin.
// 0 idle, 1 SHOW, 2 HLT, 3 retirement budget, 4 breakpoint. Exceptions
// report the fault code in the monitor. No renderer is attached here.
EXPORT int cpu_run(u32 start,u32 edges,u32 level,u32 budget,u32 breakpoint){
    if(!budget||budget>262144)return -1;
    cpu_eval(0);
    if(cpu.cpu_fault)return -9;
    if(start){
        if(cpu.running || !cpu.ready)return -2;
        begin_trace();cpu.fire=1;cpu.buttons=level&63;cpu.pressed=edges&63;
        cpu_tick();cpu.fire=0;
    }
    int rc=-1;
    for(u32 t=0;t<1048576;t++){
        cpu_eval(0);
        if(cpu.cpu_fault){rc=-9;break;}
        if(cpu.halted){if(cpu.running)cpu_tick();rc=2;break;}
        if(!cpu.running){rc=0;break;}
        if(cpu.ready && cpu.pc==breakpoint){rc=4;break;}
        cpu_tick();observe();
        if(cpu.commit){
            record_word();
            if(cpu.show){rc=1;break;}
            if(--budget==0){rc=3;break;}
        }
    }
    cpu_eval(0);
    data[8]=cpu.retired;info();
    return rc;
}
EXPORT int step(u32 edges,u32 level,u32 shared_art){
    gpu.shared_art=shared_art&1;
    cpu.fire=1;cpu.pressed=edges&63;cpu.buttons=level&63;
    cpu_tick();cpu.fire=0;
    u32 n=0,t=0,writes=0;
    for(;;){
        cpu_tick();
        if(cpu.cpu_fault)return -9;
        if(!cpu.running){if(cpu.paused)motor_reset();info();return 0;}
        if(!t)begin_trace();
        observe();
        if(cpu.commit){
            record_word();n++;
            if(cpu.we){data[12]=cpu.addr;data[13]=cpu.dout;writes++;}
        }
        mirror6();
        ppu.reset=!cpu.ready;ppu.cart=cpu.cart;ppu.wa=cpu.addr;ppu.wd=cpu.dout;
        ppu.we=cpu.we;ppu.start=cpu.show&&cpu.cart!=6;
        ppu_tick();
        gpu.reset=!cpu.ready;gpu.wa=cpu.scene_addr;gpu.wd=cpu.dout;gpu.we=cpu.we;
        gpu.cart=cpu.cart;gpu.start=cpu.show&&cpu.cart!=3&&cpu.cart!=6;gpu_tick();
        if(++t>262144)return -1;
        if(cpu.show)break;
    }
    gpu.start=gpu.we=ppu.start=ppu.we=0;
    data[8]=n;data[9]=writes;data[10]=0;
    third.lines=second.lines=panel.lines=(cpu.prefs>>1)&1;
    u32 start=t,words=0,gwords=0,menu=cpu.cart==3;
    for(int i=17;i<=21;i++)data[i]=0;
    last_phase=cpu.frame_id;last_cart=cpu.cart;last_art=gpu.shared_art;
    if(menu){
        motor_reset();
        for(int i=0;i<32;i++)stats6[i]=0;
        third.wide=0;
    }else{
        int rc=render6(1,cpu.shader_length);
        if(rc)return rc;
    }
    if(cpu.cart==6){
        panel.shadow=second.shadow=1;
        panel.valid=second.valid=0;
        panel_tick();second_tick();
        panel.shadow=second.shadow=0;
        words=gwords=61440; // no legacy pixels required for this swap
    }
    // The front buffer is stationary. Skipping the first t clocks here
    // starts the back buffer write earlier within blank/active time but
    // does not change the page displayed or the frame-boundary swap.
    while(words<61440||gwords<61440){
        panel.valid=second.valid=0;
        if(words<61440){
            ppu_tick();
            panel.valid=ppu.valid;panel.wx=ppu.out_x;panel.wy=ppu.out_y;panel.pixel=ppu.rgb;
            if(ppu.valid&&++words==61440)data[10]=t-start+1;
        }
        if(menu){
            second.valid=panel.valid;second.wx=panel.wx;second.wy=panel.wy;second.pixel=panel.pixel;
            gwords=words;
            third.valid=panel.valid;third.wx=panel.wx;third.wy=panel.wy;third.rgb0=panel.pixel;
            third_tick();
        }else if(gwords<61440){
            gpu_tick();
            if(gpu.issue){
                if(data[18]>=128)return -6;
                u32 i=5*data[18]++;
                packets[i]=gpu.command;packets[i+1]=gpu.xy0;packets[i+2]=gpu.xy1;
                packets[i+3]=gpu.xy2;packets[i+4]=t-start+1;
            }
            data[19]+=gpu.paint;
            if(gpu.depth>data[20])data[20]=gpu.depth;
            second.valid=gpu.valid;second.wx=gpu.out_x;second.wy=gpu.out_y;second.pixel=gpu.rgb;
            if(gpu.valid&&++gwords==61440)data[17]=t-start+1;
            if(gpu.fault)return -7;
        }
        if(!cached_scan||panel.valid)panel_tick();
        if(!cached_scan||second.valid)second_tick();
        if(++t>415000||panel.fault||second.fault)return -2;
    }
    data[11]=words;data[22]=gpu.shared_art;
    panel.valid=second.valid=third.valid=0;
    u32 count=0;
    if(cached_scan){
        if(!scan_ready||!scan_fast())return -29;
        count=307200;
    }else{
    u32 extra=0;
    do{third_tick();if(third.fault||++extra>420000)return -27;}while(!third.boundary);
    do{panel_tick();second_tick();if(panel.fault||second.fault||++t>430000)return -3;}while(!panel.boundary);
    if(!second.boundary)return -8;
    for(int i=0;i<420000;i++){
        panel_tick();second_tick();third_tick();
        u32 x=panel.sx,y=panel.sy;
        stream[y*800+x]=panel.rgb|(panel.de<<16)|(panel.hs<<17)|(panel.vs<<18);
        gstream[y*800+x]=second.rgb|(second.de<<16)|(second.hs<<17)|(second.vs<<18);
        fstream[y*800+x]=third.rgb|(third.de<<16)|(third.hs<<17)|(third.vs<<18);
        if(panel.de){
            fastout[count]=third.rgb;
            gpuout[count]=second.rgb;
            if(x+640*y!=count)return -4;
            output[count++]=panel.rgb;
        }
    }
    }
    if(count!=307200||!panel.live||panel.fault||!second.live||second.fault||panel.front!=second.front)return -5;
    if(third.front!=panel.front||!third.live||third.fault)return -28;
    if(!cached_scan)fast_page(panel.front);
    u32 base=panel.front*61440;
    if(cpu.cart!=6)for(u32 j=base;j<base+61440;j++)stats6[10]+=fastpages[j]!=GPU_PAGES[j];
    if(cpu.cart!=6)for(u32 j=base;j<base+61440;j++)data[21]+=PAGES[j]!=GPU_PAGES[j];
    if(cpu.cart==6 && CPU_RAM[14])motor_reset();
    data[14]++;data[15]=count;info();return 1;
}
// Re-run the real link encoder from the start of the selected line. Each
// preceding horizontal blank resets running disparity independently.
EXPORT u32 probe(u32 x,u32 y,u32 use_gpu){
    if(x>799||y>524)return 0;
    for(u32 ch=0;ch<3;ch++){
        link.reset=1;link_tick();link.reset=0;
        for(u32 i=0;i<=x;i++){
            u32 w=(use_gpu==2?fstream:use_gpu?gstream:stream)[y*800+i],p=w&65535;
            link.data=ch==0?((p>>8)&248)|(p>>13):ch==1?((p>>3)&252)|((p>>9)&3):((p<<3)&248)|((p>>2)&7);
            link.de=(w>>16)&1;link.ctl=ch==2?(w>>17)&3:0;
            link_tick();
        }
        link_tick();
        linkwords[ch]=link.code;
    }
    return (u32)linkwords;
}
