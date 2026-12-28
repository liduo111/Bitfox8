// Fast clock scheduler for a complete frame step. Only commits on the CPU,
// transfers to PPU and the scanout RAM, and the two complete video rasters
// need evaluation. Idle repeat rasters and the physical button filter are
// omitted. The browser supplies already debounced edges and sampled levels.
#define EXPORT __attribute__((visibility("default")))
static u16 output[640*480];
static u32 stream[800*525];
static u32 data[32];
static u32 history[64];
static u32 linkwords[3];
EXPORT u32 image(void){return (u32)output;}
EXPORT u32 trace(void){return (u32)history;}
EXPORT u32 state(void){return (u32)data;}
EXPORT u32 pixels(void){return (u32)stream;}
EXPORT u32 ram(void){return (u32)CPU_RAM;}
EXPORT u32 pages(void){return (u32)PAGES;}
EXPORT void power(void){
    cpu.reset=ppu.reset=panel.reset=1;
    cpu.fire=ppu.we=ppu.start=panel.valid=cpu.buttons=cpu.pressed=0;
    cpu_tick();ppu_tick();panel_tick();
    cpu.reset=ppu.reset=panel.reset=0;
    for(int n=0;n<256;n++)cpu_tick();
    for(int i=0;i<32;i++)data[i]=0;
    for(int i=0;i<64;i++)history[i]=0;
}
static void info(void){
    data[0]=cpu.cart;data[1]=cpu.cursor;data[2]=cpu.settings;data[3]=cpu.prefs;
    data[4]=cpu.paused;data[5]=cpu.auto_mode;data[6]=panel.front;
    data[16]=cpu.cart==3?0:CPU_RAM[14];
}
EXPORT int step(u32 edges,u32 level){
    cpu.fire=1;cpu.pressed=edges&15;cpu.buttons=level&15;
    cpu_tick();cpu.fire=0;
    u32 n=0,t=0,writes=0;
    for(;;){
        cpu_tick();
        if(!cpu.running){info();return 0;}
        if(cpu.commit){
            history[data[7]&63]=(cpu.cart<<24)|(cpu.pc<<16)|cpu.insn;
            data[7]++;n++;
            if(cpu.we){data[12]=cpu.addr;data[13]=cpu.dout;writes++;}
        }
        ppu.reset=!cpu.ready;ppu.cart=cpu.cart;ppu.wa=cpu.addr;ppu.wd=cpu.dout;
        ppu.we=cpu.we;ppu.start=cpu.show;
        ppu_tick();
        if(++t>4096)return -1;
        if(cpu.show)break;
    }
    ppu.start=ppu.we=0;
    data[8]=n;data[9]=writes;data[10]=0;
    panel.lines=(cpu.prefs>>1)&1;
    u32 start=t,words=0;
    // The front buffer is stationary. Skipping the first t clocks here
    // starts the back buffer write earlier within blank/active time but
    // does not change the page displayed or the frame-boundary swap.
    while(words<61440){
        ppu_tick();
        panel.valid=ppu.valid;panel.wx=ppu.out_x;panel.wy=ppu.out_y;panel.pixel=ppu.rgb;
        panel_tick();
        if(ppu.valid)words++;
        if(++t>160000||panel.fault)return -2;
    }
    data[10]=t-start;data[11]=words;
    panel.valid=0;
    do{panel_tick();if(panel.fault||++t>430000)return -3;}while(!panel.boundary);
    u32 count=0;
    for(int i=0;i<420000;i++){
        panel_tick();
        u32 x=panel.sx,y=panel.sy;
        stream[y*800+x]=panel.rgb|(panel.de<<16)|(panel.hs<<17)|(panel.vs<<18);
        if(panel.de){
            if(x+640*y!=count)return -4;
            output[count++]=panel.rgb;
        }
    }
    if(count!=307200||!panel.live||panel.fault)return -5;
    data[14]++;data[15]=count;info();return 1;
}
// Re-run the real link encoder from the start of the selected line. Each
// preceding horizontal blank resets running disparity independently.
EXPORT u32 probe(u32 x,u32 y){
    if(x>799||y>524)return 0;
    for(u32 ch=0;ch<3;ch++){
        link.reset=1;link_tick();link.reset=0;
        for(u32 i=0;i<=x;i++){
            u32 w=stream[y*800+i],p=w&65535;
            link.data=ch==0?((p>>8)&248)|(p>>13):ch==1?((p>>3)&252)|((p>>9)&3):((p<<3)&248)|((p>>2)&7);
            link.de=(w>>16)&1;link.ctl=ch==2?(w>>17)&3:0;
            link_tick();
        }
        link_tick();
        linkwords[ch]=link.code;
    }
    return (u32)linkwords;
}
