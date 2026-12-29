// Passive N75 pins. The RTL supplies all timing, values and byte tags.
// Report overflows explicitly. No probe feeds back into the accelerator.
#define NCLOCKS 65536u
#define NQUANTS 8192u
static u32 ntrace[4+4*NCLOCKS],nvalues[9*NQUANTS],record_n75;
EXPORT u32 n75_capture(u32 mode){
    record_n75=mode;
    if(mode)for(int i=0;i<4;i++)ntrace[i]=0;
    return (u32)ntrace;
}
EXPORT u32 n75_values(void){return (u32)nvalues;}
static void observe_n75(void){
    if(!(b32.npu_events[1]&0x800000u))return;
    if(record_n75&1){
        if(ntrace[0]<NCLOCKS){
            u32 *p=ntrace+4+4*ntrace[0]++;
            for(int i=0;i<4;i++)p[i]=b32.npu_events[i];
        }else ntrace[2]++;
    }
    if((record_n75&2) && b32.npu_quant){
        if(ntrace[1]<NQUANTS){
            u32 *p=nvalues+9*ntrace[1]++;
            p[0]=b32.npu_events[3];
            for(int i=0;i<8;i++)p[1+i]=b32.npu_hidden[i];
        }else ntrace[3]++;
    }
}
