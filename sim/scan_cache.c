// Interactive scheduling optimization. Derive the fixed video transport
// once with a tagged index frame through the real scanner, including its
// porch, active area, replication and sync. Reuse it only after a full page.
// The default for standalone tests is the full cycle-by-cycle scheduler.
static u32 transport[800*525],scan_ready;
// Set before power().
EXPORT void scan_mode(u32 quick){cached_scan=!!quick;}
static void build_scan_map(void){
    panel.reset=1;panel.valid=0;panel.lines=0;panel_tick();panel.reset=0;
    panel.valid=1;
    for(u32 i=0;i<61440;i++){
        panel.wx=i%320;panel.wy=i/320;panel.pixel=i+1;panel_tick();
    }
    panel.valid=0;
    do{panel_tick();}while(!panel.boundary);
    u32 n=0;
    for(u32 i=0;i<420000;i++){
        panel_tick();
        transport[panel.sy*800+panel.sx]=panel.rgb|(panel.de<<16)|(panel.hs<<17)|(panel.vs<<18);
        if(panel.rgb>61440||panel.fault)return;
        n+=panel.de;
    }
    scan_ready=(n==307200);
}
static inline u32 shade565(u32 v,u32 dim){return dim?((v>>1)&0x7bef):v;}
static int scan_fast(void){
    panel_skip();second_skip();third_skip();
    panel_tick();second_tick();third_tick();
    if(!panel.pending||!second.pending||!third.pending)return 0;
    panel_tick();second_tick();third_tick();
    u32 n=0,base=61440*panel.front;
    fast_page(panel.front);
    for(u32 i=0;i<420000;i++){
        u32 t=transport[i],tag=t&65535,ctrl=t&0x70000;
        u32 a=0,b=0,c=0;
        if(tag){
            u32 addr=base+tag-1;
            u32 dim=panel.lines&((i/800)&1);
            if(last_cart!=6){
                a=shade565(PAGES[addr],dim);
                b=shade565(GPU_PAGES[addr],dim);
            }
            c=shade565(fastpages[addr],dim);
        }
        stream[i]=ctrl|a;gstream[i]=ctrl|b;fstream[i]=ctrl|c;
        if(ctrl&0x10000){output[n]=a;gpuout[n]=b;fastout[n++]=c;}
    }
    return n==307200;
}
