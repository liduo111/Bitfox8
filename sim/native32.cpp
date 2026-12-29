// B32 full-system test. Independent Verilator elaboration. This host only
// touches top-level pins; no direct writes into instruction/data memory.
#include "Vbitfox_system.h"
#include <cstdio>
#include <cstdlib>
#include <memory>
double sc_time_stamp(){return 0;}
static void check(bool condition,const char* msg){
    if(!condition){fprintf(stderr,"B32 FAIL %s\n",msg);exit(1);}
}
static unsigned word(FILE *fp){
    unsigned v=0;
    for(int i=0;i<4;i++){
        int b=fgetc(fp);check(b>=0,"short BFX2");v|=unsigned(b)<<(8*i);
    }
    return v;
}
int main(){
    auto holder=std::make_unique<Vbitfox_system>();auto& t=*holder;
    t.s_axi_awvalid=t.s_axi_wvalid=t.s_axi_arvalid=0;
    t.s_axi_bready=t.s_axi_rready=1;
    t.s_axi_awaddr=t.s_axi_araddr=t.s_axi_awprot=t.s_axi_arprot=t.s_axi_wdata=0;
    t.s_axi_wstrb=15;t.dev_present=t.dev_error=t.dev_ready=t.dev_rdata=0;
    t.raw=t.gpu_select=t.shared_art=t.v6_select=0;t.reset=1;
    auto edge=[&](){t.clk=0;t.eval();t.clk=1;t.eval();};
    for(int i=0;i<4;i++)edge();
    t.reset=0;
    auto write=[&](unsigned offset,unsigned value,unsigned status=0){
        t.s_axi_awaddr=0x40005000+offset;t.s_axi_wdata=value;
        t.s_axi_awvalid=t.s_axi_wvalid=1;
        for(int j=0;j<18;j++){
            t.clk=0;t.eval();
            bool a=t.s_axi_awready,b=t.s_axi_wready,done=t.s_axi_bvalid;
            unsigned ret=t.s_axi_bresp;
            t.clk=1;t.eval();
            if(a)t.s_axi_awvalid=0;
            if(b)t.s_axi_wvalid=0;
            if(done){check(ret==status,"host write response");return;}
        }
        check(false,"AXI timeout");
    };
    FILE* img=fopen("../generated/ridge32.bfx2","rb");
    check(img && word(img)==0x32584642,"BFX2 header");
    const unsigned meta=word(img),crc=word(img),count=meta&65535;
    check(count>0&&count<=16384&&crc<65536,"program metadata");
    write(4,meta);
    for(unsigned i=0;i<count;i++)write(8,word(img));
    check(fgetc(img)==EOF,"trailing data");fclose(img);
    write(12,0xb1660000|(crc^1),2);
    write(12,0xb1660000|crc);
    write(16,1);
    FILE* rgb=fopen("../generated/b32-screen.bin","wb");
    FILE* pcm=fopen("../generated/b32-motor.pcm","wb");
    check(rgb&&pcm,"open captures");
    unsigned page=t.front,frames=0,pixels=0,samples=0,shows=0;
    const unsigned expected[]={43784,43048,42669};
    bool capture=false;
    for(unsigned j=0;j<420000*9 && (samples<2400||pixels<3*307200);j++){
        edge();
        check(!t.fault && t.cart==6,"top-level fault or wrong bank");
        if(t.show)shows++;
        if(t.front!=page){
            page=t.front;
            check(t.v6_active && !capture && !t.gpu_active,"page handoff");
            if(frames<3){
                check(t.v6_cycles==expected[frames],"draw clocks");
                capture=true;frames++;
            }
        }
        if(capture && t.de){
            check((pixels%307200)==t.sx+640u*t.sy,"pixel order");
            check(t.rgb==t.v6_rgb,"display routing");
            fputc(t.rgb&255,rgb);fputc((t.rgb>>8)&255,rgb);
            if(++pixels%307200==0)capture=false;
        }
        if(t.audio_valid&&samples<2400){
            fputc(t.audio_pcm&255,pcm);fputc((t.audio_pcm>>8)&255,pcm);
            samples++;
        }
    }
    fclose(rgb);fclose(pcm);
    check(shows>=3&&frames==3&&pixels==921600&&samples==2400,"incomplete playback");
    printf("PASS B32 system, %u AXI words, CRC %04X, bad commit rejected, %u RGB565 pixels and %u PCM samples captured\n",count,crc,pixels,samples);
    t.final();
}
