// Schedule the third, independent RTL path. The only operations on color
// here are un/pairing ports, recording debugger taps and comparing words.
static u16 fastout[640*480],fastpages[122880],preview[61440],before[61440];
static u8 mask6[61440];
static u32 fstream[800*525],stats6[32],lab6[32],program6[8],clocks6[128],trace6[21];
static u32 last_phase,last_cart,last_art;
EXPORT u32 v6_image(void){return (u32)fastout;}
EXPORT u32 v6_pages(void){return (u32)fastpages;}
EXPORT u32 v6_pixels(void){return (u32)fstream;}
EXPORT u32 v6_stats(void){return (u32)stats6;}
EXPORT u32 v6_timing(void){return (u32)clocks6;}
EXPORT u32 v6_program(void){return (u32)program6;}
EXPORT u32 v6_preview(void){return (u32)preview;}
EXPORT u32 v6_before(void){return (u32)before;}
EXPORT u32 v6_mask(void){return (u32)mask6;}
EXPORT u32 v6_lab(void){return (u32)lab6;}

// Upload to the real host port between CPU steps. Keep the last captured
// game trace intact. Lab previews never write architectural registers.
EXPORT int set_shader(u32 len){
    if(len>8)return -1;
    int rc=0;
    suppress_trace=1;
    for(u32 i=0;i<len && !rc;i++)rc=access_word(0x40003000+4*i,program6[i],15,1);
    if(!rc)rc=access_word(0x40003020,len,1,1);
    suppress_trace=0;
    return rc;
}
static void vector_reset(void){
    v6.reset=third.reset=1;v6.mesh_we=v6.mesh_control=0;
    v6.we=v6.start=v6.wa=v6.wd=third.valid=0;
    cpu.v6_cycles=cpu.v6_writes=0;
    v6_tick();third_tick();
    third.reset=0;
    for(int i=0;i<32;i++)stats6[i]=lab6[i]=0;
    for(int i=0;i<8;i++)program6[i]=0;
    last_phase=last_art=0;last_cart=3;
}
static void mirror6(void){
    // No asynchronous activity in an idle list processor. Only reset
    // and scene writes change the next draw. SHOW is issued in render6.
    if(!cpu.ready||cpu.we){
        v6.reset=!cpu.ready;v6.we=cpu.we;v6.wa=cpu.scene_addr;v6.wd=cpu.dout;
        v6_tick();
    }
}
static void unpack6(u16 *p,u32 a,u32 b,u32 c,u32 d){
    p[0]=a;p[1]=a>>16;p[2]=b;p[3]=b>>16;
    p[4]=c;p[5]=c>>16;p[6]=d;p[7]=d>>16;
}
static int render6(int mode,u32 len){
    int live=mode==1;
    if(len>8||last_cart==3)return -20;
    u32 *s=live?stats6:lab6;
    for(int j=0;j<32;j++)s[j]=0;
    s[11]=len;s[12]=last_phase;
    v6.mesh_control=cpu.mesh_control;v6.mesh_addr=cpu.mesh_addr;
    v6.length=len;v6.stamp=last_phase;v6.cart=last_cart;v6.shared_art=last_art;
    v6.code0=mode?cpu.code0:program6[0];
    v6.code1=mode?cpu.code1:program6[1];
    v6.code2=mode?cpu.code2:program6[2];
    v6.code3=mode?cpu.code3:program6[3];
    v6.code4=mode?cpu.code4:program6[4];
    v6.code5=mode?cpu.code5:program6[5];
    v6.code6=mode?cpu.code6:program6[6];
    v6.code7=mode?cpu.code7:program6[7];
    v6.reset=v6.we=0;v6.start=1;v6_tick();v6.start=0;
    u32 pixels=0;
    // A fully overdrawn mesh may legitimately span several video rasters.
    const u32 limit=(v6.mesh_control>>31)?2000000:390000;
    while(pixels<61440){
        v6_tick();s[0]++;
        if(v6.fault || s[0]>limit)return -21;
        if(v6.issue){
            if(s[8]>=(v6.mesh_control>>31?257:128))return -22;
            if(live && s[8]<128)clocks6[s[8]]=s[0];
            s[8]++;
        }
        if(v6.depth>s[9])s[9]=v6.depth;
        if(v6.phase==2)s[3]++;
        if(v6.phase==1)s[4]++;
        if(v6.phase==3)s[5]++;
        s[6]+=v6.recycle;
        for(u32 n=v6.kill;n;n&=n-1)s[14]++;
        for(u32 n=v6.paint;n;n&=n-1)s[1]++;
        if(v6.fetch){
            u32 p=s[7]++*8;
            if(p>=61440 || p!=320*v6.fy+v6.fx)return -23;
            unpack6(before+p,v6.raw0,v6.raw1,v6.raw2,v6.raw3);
            for(int i=0;i<8;i++)mask6[p+i]=(v6.overlay>>i)&1;
        }
        if(v6.valid){
            if(320*v6.out_y+v6.out_x!=pixels)return -24;
            if(pixels==0)s[13]=s[0];
            s[2]++;
            unpack6(preview+pixels,v6.rgb0,v6.rgb1,v6.rgb2,v6.rgb3);
            pixels+=8;
            if(live){
                third.wide=third.valid=1;third.wx=v6.out_x;third.wy=v6.out_y;
                third.rgb0=v6.rgb0;third.rgb1=v6.rgb1;third.rgb2=v6.rgb2;third.rgb3=v6.rgb3;
                third_tick();
            }
        }
    }
    if(s[7]!=7680 || s[2]!=7680 || s[6]!=(len>4?7680:0))return -25;
    v6_tick();
    if(v6.busy || v6.last_cycles!=s[0] || v6.last_writes!=s[1])return -26;
    s[15]=(v6.mesh_control>>31)?v6.triangles:0;
    if(mode){
        third.valid=0;
        cpu.v6_cycles=v6.last_cycles;cpu.v6_writes=v6.last_writes;
    }
    return 0;
}
// A private lab instance can drive the host port and view the wide GPU
// stream before scanout. It uses exactly the same mesh input as the SoC.
EXPORT int mesh_frame(u32 control,u32 stamp){
    if(!(control>>31))return -30;
    suppress_trace=1;
    int rc=access_word(0x40003038,control,15,1);
    suppress_trace=0;
    if(rc)return -31;
    last_cart=0;last_phase=stamp&255;last_art=0;
    return render6(2,cpu.shader_length);
}
EXPORT int preview_shader(u32 length){return render6(0,length);}
// Single-pixel replay through the same compiled bf_fragment stage. Expose
// A and B after each instruction. IN precedes shader execution and the HUD.
EXPORT u32 inspect_pixel(u32 x,u32 y){
    if(x>=320 || y>=192)return 0;
    u32 at=320*y+x,t=before[at];
    u32 r=t>>11,g=(t>>5)&63,b=t&31;
    frag.src=(((r<<3)|(r>>2))<<16)|(((g<<2)|(g>>4))<<8)|((b<<3)|(b>>2));
    frag.x=x;frag.y=y;frag.time_id=last_phase;frag.covered=mask6[at];
    trace6[0]=frag.src;trace6[1]=0;
    for(u32 i=0;i<lab6[11];i++){
        frag.a=trace6[2*i];frag.b=trace6[2*i+1];frag.insn=program6[i];
        frag.enable=1;frag_tick();frag.enable=0;frag_tick();
        trace6[2*i+2]=frag.na;trace6[2*i+3]=frag.nb;
    }
    trace6[18]=preview[at];trace6[19]=frag.covered;trace6[20]=last_phase;
    return (u32)trace6;
}
static void fast_page(u32 front){
    u32 start=front*7680;
    for(u32 i=start;i<start+7680;i++){
        fastpages[8*i+0]=V6_BANK0[i];
        fastpages[8*i+1]=V6_BANK1[i];
        fastpages[8*i+2]=V6_BANK2[i];
        fastpages[8*i+3]=V6_BANK3[i];
        fastpages[8*i+4]=V6_BANK4[i];
        fastpages[8*i+5]=V6_BANK5[i];
        fastpages[8*i+6]=V6_BANK6[i];
        fastpages[8*i+7]=V6_BANK7[i];
    }
}
