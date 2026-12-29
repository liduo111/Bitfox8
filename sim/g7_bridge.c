// Read-only probes. The event and lane payloads are outputs of the
// flattened hardware, sampled at the same edge as the memory tap.
#define GROWS 32768u
#define GWRITES 4096u
#define GPACKS 1024u
static u32 gtrace[8+4*GROWS],glanes[65*GWRITES],gpacks[18*GPACKS],record_g7;
EXPORT u32 g7_capture(u32 mode){
    record_g7=mode;
    if(mode)for(int i=0;i<8;i++)gtrace[i]=0;
    return (u32)gtrace;
}
EXPORT u32 g7_vectors(void){return (u32)glanes;}
EXPORT u32 g7_packed(void){return (u32)gpacks;}
static void observe_g7(void){
    if(!(b32.g7_events[2]&1))return;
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
