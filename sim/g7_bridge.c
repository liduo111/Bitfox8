// Read-only probes. The event and lane payloads are outputs of the
// flattened hardware, sampled at the same edge as the memory tap.
#define GROWS 32768u
#define GWRITES 4096u
#define GPACKS 1024u
static u32 gtrace[8+4*GROWS],glanes[65*GWRITES],gpacks[18*GPACKS],record_g7;
// Optional full-run statistics. These passive observers have no path
// back to the chip. Keep per-wave PC counts and a time series. Merge
// neighboring buckets instead of dropping late events on long kernels.
#define PBINS 128u
#define PMETRICS 12u
#define PSIZE (4+4*256*2+PBINS*PMETRICS)
static u32 gprofile[PSIZE];
EXPORT u32 g7_profile(void){return (u32)gprofile;}
static void observe_profile(void){
    u32 bits=b32.g7_events[2],detail=b32.g7_events[3];
    u32 t=gprofile[0]++,shift=gprofile[1];
    u32 *bins=gprofile+4+4*256*2;
    if((t>>shift)>=PBINS){
        for(u32 i=0;i<PBINS/2;i++)
            for(u32 k=0;k<PMETRICS;k++)
                bins[i*PMETRICS+k]=bins[2*i*PMETRICS+k]+bins[(2*i+1)*PMETRICS+k];
        for(u32 i=PBINS/2*PMETRICS;i<PBINS*PMETRICS;i++)bins[i]=0;
        gprofile[1]=++shift;
    }
    u32 ready=(detail>>20)&15,wave=(bits>>26)&3,pc=(detail>>4)&255;
    u32 *row=gprofile+4+2*(wave*256+pc);
    u32 issue=(bits>>1)&1;
    if(issue)row[0]++;
    else if((ready>>wave)&1)row[1]++;
    u32 *p=bins+(t>>shift)*PMETRICS;
    p[0]++;p[1]+=issue;p[2]+=(bits>>2)&1;p[3]+=(bits>>28)&1;
    p[4]+=(bits>>30)&1;p[5]+=(bits>>4)&1;p[6]+=(bits>>5)&1;
    p[7]+=(bits>>9)&1;p[8]+=!ready;p[9]+=(!issue && ready);
    p[10]+=((bits&0x10000004u)!=0 && (bits&0x30u)!=0);
    p[11]+=((bits&0x10000004u)==0 && (bits&0x30u)==0 && !issue);
    if(b32.g7_events[0]!=t)gprofile[2]++;
}
EXPORT u32 g7_capture(u32 mode){
    record_g7=mode;
    if(mode&16)for(u32 i=0;i<PSIZE;i++)gprofile[i]=0;
    if(mode)for(int i=0;i<8;i++)gtrace[i]=0;
    return (u32)gtrace;
}
EXPORT u32 g7_vectors(void){return (u32)glanes;}
EXPORT u32 g7_packed(void){return (u32)gpacks;}
static void observe_g7(void){
    if(!(b32.g7_events[2]&1))return;
    if(record_g7&16)observe_profile();
    u32 clock=b32.g7_events[0];
    if(record_g7&1){
        if(gtrace[0]<GROWS){
            u32 *p=gtrace+8+4*gtrace[0]++;
            for(int i=0;i<4;i++)p[i]=b32.g7_events[i];
        }else gtrace[3]++;
    }
    if((record_g7&2)&&b32.g7_vwrite){
        if(gtrace[1]<GWRITES){
            u32 *p=glanes+65*gtrace[1]++;
            p[0]=clock;
            for(int i=0;i<64;i++)p[i+1]=b32.g7_lanes[i];
        }else gtrace[4]++;
    }
    if((record_g7&4)&&b32.g7_pack){
        if(gtrace[2]<GPACKS){
            u32 *p=gpacks+18*gtrace[2]++;
            p[0]=clock;
            p[1]=b32.g7_events[2];
            for(int i=0;i<16;i++)p[i+2]=b32.g7_bytes[i];
        }else gtrace[5]++;
    }
}
