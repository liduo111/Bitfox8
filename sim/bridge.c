// Ports are sampled before each rising edge. CPU module is quiescent during
// video busy, so the scheduler skips those no-op CPU edges. GUI receives
// a bus trace, the actual RAM array and the 16-bit stream without shaders.
#define EXPORT __attribute__((visibility("default")))
static u16 pixels[61440];
static u32 meta[20];
EXPORT u32 image(void){ return (u32)pixels; }
EXPORT u32 state(void){ return (u32)meta; }
EXPORT u32 ram(void){ return (u32)CPU_RAM; }
EXPORT void boot(u32 cart){
    cpu.cart=ppu.cart=cart;cpu.step=0;cpu.reset=ppu.reset=1;
    ppu.start=ppu.we=0;
    cpu_tick();ppu_tick();
    cpu.reset=ppu.reset=0;
    for(int i=0;i<256;i++)cpu_tick();
    for(int i=0;i<20;i++)meta[i]=0;
    meta[18]=256;
}
static int video_clock(void){
    u32 n=0,cycles=0;
    ppu.start=ppu.we=0;
    do {
        ppu_tick();
        if(ppu.valid){
            if(n>=61440||ppu.out_x+320*ppu.out_y!=n)return -1;
            pixels[n++]=ppu.rgb;
        }
        if(++cycles>140000)return -2;
    }while(n!=61440);
    meta[13]=cycles;meta[14]=n;meta[18]+=cycles;
    return 1;
}
EXPORT int advance(u32 keys,u32 mode,u32 limit){
    cpu.auto_mode=mode;cpu.keys=keys;cpu.step=1;
    for(u32 k=0;k<limit;k++){
        cpu_tick();
        if(!cpu.commit)return -3;
        meta[0]++;meta[18]++;meta[1]=cpu.pc;meta[2]=cpu.insn;
        meta[3]=cpu.a;meta[4]=cpu.x;meta[5]=cpu.z;meta[6]=cpu.c;
        meta[7]=cpu.addr;meta[8]=cpu.din;meta[9]=cpu.dout;
        meta[10]=cpu.we;meta[11]=cpu.show;
        if(cpu.we){meta[15]=cpu.addr;meta[16]=cpu.dout;meta[17]=meta[0];}
        ppu.wa=cpu.addr;ppu.wd=cpu.dout;ppu.we=cpu.we;ppu.start=cpu.show;
        ppu_tick();
        if(cpu.show){meta[12]++;return video_clock();}
    }
    return 0;
}
