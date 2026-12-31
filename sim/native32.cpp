// B32 full-system test. Independent Verilator elaboration. This host only
// touches top-level pins; no direct writes into instruction/data memory.
#include "Vbitfox_system.h"
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <cstring>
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
int main(int argc,char** argv){
    const bool compute=argc>1&&std::strcmp(argv[1],"--g7")==0;
    auto holder=std::make_unique<Vbitfox_system>();auto& t=*holder;
    // This video test has no external memory controller or peer cores.
    t.ddr_clk=t.peer_valid=t.tile_rd=t.tile_wr=0;
    t.m_ddr_awready=t.m_ddr_wready=t.m_ddr_bvalid=t.m_ddr_arready=t.m_ddr_rvalid=0;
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
    constexpr unsigned g7=0x40006800;
    if(compute){
        // A real G7 kernel on the same top as the B32 race. The two
        // operand stores both load the constant -128 panel. Recompute
        // and publish its dot product 4096 times under native contention.
        constexpr unsigned kernel[]={
            0x10101000,0x10200008,0x10301800,0x10401000, // base, rows, output, repeats
            0x48012080,0x49012080,0x4e100080,0x46130000, // LDA LDB MM STV
            0x11440fff,0x06040006,0x00000000              // ADDI BNZ END
        };
        for(unsigned i=0;i<256;i++)store(0x20001000+4*i,0x80808080);
        store(g7+12,8);
        for(unsigned instruction:kernel)store(g7+24,instruction);
    }
    write(16,1);
    FILE* rgb=fopen(compute?"../generated/g7-screen.bin":"../generated/b32-screen.bin","wb");
    FILE* pcm=fopen(compute?"../generated/g7-motor.pcm":"../generated/b32-motor.pcm","wb");
    check(rgb&&pcm,"open captures");
    unsigned page=t.front,frames=0,pixels=0,samples=0,shows=0;
    const unsigned expected[]={43784,43048,42669};
    bool capture=false,submitted=false,completed=false;
    bool dispatched=false,confirmed=false;
    unsigned dots=0,active_graphics=0,triple=0,active_display=0;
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
        }else if(compute && completed && !dispatched){
            dispatched=true;
            t.s_axi_awaddr=g7+12;t.s_axi_wdata=1;
            t.s_axi_awvalid=t.s_axi_wvalid=1;
        }
        t.clk=0;t.eval();
        for(int i=0;i<2;i++){
            if(t.acc_ready&(1u<<i)){accepted++;grants[i]++;}
            if(t.acc_rvalid&(1u<<i))
                check(t.acc_dout[i*4+3]==replies++,"duplicate or missing ticket");
        }
        bool aw=t.s_axi_awready,w=t.s_axi_wready;
        if(t.s_axi_bvalid){
            check(!t.s_axi_bresp,"dispatch response");
            if(dispatched)confirmed=true;
            else completed=true;
        }
        if(t.g7_mac){
            dots++;
            if(t.v6_valid)active_graphics++;
            if(t.v6_valid && t.dma_busy)triple++;
            if(t.de && t.live && t.sy>=48 && t.sy<432)active_display++;
        }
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
    if(compute){
        check(confirmed&&!t.g7_busy&&!t.g7_irq&&read(g7+16)==26,"G7 completion");
        check(dots==131072&&read(g7+60)==dots&&read(g7+64)==128&&read(g7+68)==65536,"G7 counters");
        check(read(g7+72)>0 && triple && active_display,"no simultaneous graphics or backpressure");
        for(unsigned i=0;i<64;i++)check(read(0x20001800+4*i)==2097152,"lost G7 output");
        printf("PASS G7 %u MAC beats, %u with V6 writes, %u also with DMA, %u during scanout, %u denied grants\n",
               dots,active_graphics,triple,active_display,read(g7+72));
    }else check(!dots,"unexpected compute");
    printf("PASS %u ordered tickets (%u + %u), 128 KiB DMA overlapped %u V6 writes and %u active scan clocks\n",
           accepted,grants[0],grants[1],overlap,scan);
    check(shows>=3&&frames==3&&pixels==921600&&samples==2400,"incomplete playback");
    printf("PASS B32 system, %u AXI words, CRC %04X, bad commit rejected, %u RGB565 pixels and %u PCM samples captured\n",count,crc,pixels,samples);
    t.final();
}
