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
    t.s_mem_awvalid=t.s_mem_wvalid=t.s_mem_arvalid=t.s_mem_bready=t.s_mem_rready=t.acc_valid=0;
    t.s_axi_awvalid=t.s_axi_wvalid=t.s_axi_arvalid=0;
    t.s_axi_bready=t.s_axi_rready=1;
    t.s_axi_awaddr=t.s_axi_araddr=t.s_axi_awprot=t.s_axi_arprot=t.s_axi_wdata=0;
    t.s_axi_wstrb=15;t.dev_present=t.dev_error=t.dev_ready=t.dev_rdata=0;
    t.raw=t.gpu_select=t.shared_art=t.v6_select=0;t.reset=1;
    auto edge=[&](){t.clk=0;t.eval();t.clk=1;t.eval();};
    for(int i=0;i<4;i++)edge();
    t.reset=0;
    auto store=[&](unsigned address,unsigned value,unsigned status=0){
        t.s_axi_awaddr=address;t.s_axi_wdata=value;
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
    auto write=[&](unsigned offset,unsigned value,unsigned status=0){
        store(0x40005000+offset,value,status);
    };
    auto read=[&](unsigned address){
        t.s_axi_araddr=address;t.s_axi_arvalid=1;
        for(int i=0;i<32;i++){
            t.clk=0;t.eval();
            unsigned v=t.s_axi_rdata;
            bool a=t.s_axi_arready,r=t.s_axi_rvalid;
            if(r)check(t.s_axi_rresp==0,"readback response");
            t.clk=1;t.eval();
            if(a)t.s_axi_arvalid=0;
            if(r)return v;
        }
        check(false,"readback timeout");return 0u;
    };
    constexpr unsigned queue=0x40006200;
    store(0x2000000c,0);
    store(queue+4,0x20020000);
    store(queue+8,131072);
    store(queue+24,0xfaced00d);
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
    bool capture=false,submitted=false,completed=false;
    unsigned replies=0,accepted=0,overlap=0,scan=0,grants[2]={};
    t.acc_word=0x00030003;t.acc_op=10;t.acc_be=0xffffffff;
    for(int i=0;i<8;i++)t.acc_din[i]=(i%4==0);
    t.acc_valid=3;
    for(unsigned j=0;j<420000*9 && (samples<2400||pixels<3*307200);j++){
        // Two sustained atomic requesters. Ring the DMA doorbell on
        // a V6 output after the front page goes live.
        if(!submitted && t.live && t.v6_valid){
            submitted=true;
            t.s_axi_awaddr=queue+28;t.s_axi_wdata=0x00690001;
            t.s_axi_awvalid=t.s_axi_wvalid=1;
        }
        t.clk=0;t.eval();
        for(int i=0;i<2;i++){
            if(t.acc_ready&(1u<<i)){accepted++;grants[i]++;}
            if(t.acc_rvalid&(1u<<i))
                check(t.acc_dout[i*4+3]==replies++,"duplicate or missing ticket");
        }
        bool aw=t.s_axi_awready,w=t.s_axi_wready;
        if(t.s_axi_bvalid){check(!t.s_axi_bresp,"DMA submit");completed=true;}
        if(t.v6_valid && t.dma_busy)overlap++;
        if(t.de && t.live && t.sy>=48 && t.sy<432 && t.dma_busy)scan++;
        t.clk=1;t.eval();
        if(aw)t.s_axi_awvalid=0;
        if(w)t.s_axi_wvalid=0;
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
    t.acc_valid=0;
    for(int i=0;i<2;i++)if(t.acc_rvalid&(1u<<i))
        check(t.acc_dout[i*4+3]==replies++,"last ticket");
    edge();
    check(completed && overlap && scan && !t.dma_busy,"DMA never overlapped active display");
    check(accepted==replies && grants[0] && grants[1] && read(0x2000000c)==accepted,"ticket total");
    check(read(queue+36)==0x00690001 && read(queue+40)==131072,"DMA tag or length");
    check(read(0x20020000)==0xfaced00d && read(0x2003fffc)==0xfaced00d,"DMA endpoints");
    printf("PASS %u ordered tickets (%u + %u), 128 KiB DMA overlapped %u V6 writes and %u active scan clocks\n",
           accepted,grants[0],grants[1],overlap,scan);
    check(shows>=3&&frames==3&&pixels==921600&&samples==2400,"incomplete playback");
    printf("PASS B32 system, %u AXI words, CRC %04X, bad commit rejected, %u RGB565 pixels and %u PCM samples captured\n",count,crc,pixels,samples);
    t.final();
}
