// Separate Verilator elaboration of just the B32 SoC. No simulator
// back doors. Load code on AXI-Lite, exchange all data through AXI4.
#include "Vbf_b32_soc.h"
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <vector>
double sc_time_stamp(){return 0;}
static void require(bool ok,const char* msg){
    if(!ok){std::fprintf(stderr,"FAIL data test: %s\n",msg);std::exit(1);}
}
#include "peers.hpp"
static uint32_t word(FILE *f){
    uint32_t value=0;
    for(int i=0;i<4;i++){
        int b=std::fgetc(f);
        require(b>=0,"truncated image");
        value|=uint32_t(b)<<(8*i);
    }
    return value;
}
int main(){
    auto model=std::make_unique<Vbf_b32_soc>();
    auto& t=*model;
    auto low=[&](){t.clk=0;t.eval();};
    auto high=[&](){t.clk=1;t.eval();};
    auto step=[&](){low();high();};
    t.reset=1;t.fire=0;t.buttons=32;t.pressed=0;
    t.dev_ready=t.dev_present=t.dev_error=t.dev_rdata=0;
    t.video_status=t.v6_writes=t.v6_cycles=0;
    t.s_axi_awvalid=t.s_axi_wvalid=t.s_axi_arvalid=0;
    t.s_axi_wstrb=15;t.s_axi_awprot=t.s_axi_arprot=0;t.s_axi_bready=t.s_axi_rready=1;
    t.s_mem_awvalid=t.s_mem_wvalid=t.s_mem_arvalid=t.acc_valid=0;
    t.s_mem_bready=1;t.s_mem_rready=0;
    t.s_mem_awburst=t.s_mem_arburst=1;t.s_mem_arsize=t.s_mem_awsize=4;
    t.s_mem_awlock=t.s_mem_arlock=0;t.s_mem_wstrb=65535;
    for(int i=0;i<4;i++)step();
    t.reset=0;
    auto store=[&](unsigned a,unsigned value){
        t.s_axi_awvalid=t.s_axi_wvalid=1;t.s_axi_awaddr=a;t.s_axi_wdata=value;
        for(int i=0;i<32;i++){
            low();
            bool aw=t.s_axi_awready,w=t.s_axi_wready,b=t.s_axi_bvalid;
            if(b)require(!t.s_axi_bresp,"control response");
            high();
            if(aw)t.s_axi_awvalid=0;
            if(w)t.s_axi_wvalid=0;
            if(b)return;
        }
        require(false,"control timeout");
    };
    FILE* f=std::fopen("../generated/fox2-tiles.bfx2","rb");
    require(f && word(f)==0x32584642,"BFX2 signature");
    uint32_t header=word(f),crc=word(f);
    store(0x40005004,header);
    for(unsigned i=0;i<(header&65535);i++)store(0x40005008,word(f));
    require(std::fgetc(f)==EOF,"trailing data");std::fclose(f);
    store(0x4000500c,0xb1660000|crc);
    store(0x40005010,1);
    for(int i=0;i<4098&&!t.ready;i++)step();
    require(t.ready,"CPU launch");
    uint32_t seed=13;
    std::vector<int> data(32768);
    for(int& value:data){
        seed=seed*1664525u+1013904223u;
        int octet=int(seed>>24);
        value=octet<128?octet:octet-256;
    }
    // A and transposed B. Eight 4096-byte bursts with independent AW/W.
    for(unsigned page=0;page<8;page++){
        t.s_mem_awid=page;t.s_mem_awlen=255;t.s_mem_awaddr=0x20000000+4096*page;
        t.s_mem_awvalid=t.s_mem_wvalid=1;
        unsigned j=0;
        for(int i=0;i<520;i++){
            if(j<256)for(unsigned k=0;k<4;k++){
                unsigned v=0;
                for(unsigned b=0;b<4;b++)
                    v|=(unsigned(data[page*4096+j*16+k*4+b])&255)<<(8*b);
                t.s_mem_wdata[k]=v;
            }
            t.s_mem_wlast=j==255;
            low();
            bool aw=t.s_mem_awready,w=t.s_mem_wready && t.s_mem_wvalid,b=t.s_mem_bvalid;
            if(b)require(t.s_mem_bid==page&&!t.s_mem_bresp,"data write response");
            high();
            if(aw)t.s_mem_awvalid=0;
            if(w){
                j++;
                if(j==256)t.s_mem_wvalid=0;
            }
            if(b)break;
            require(i!=519,"write timeout");
        }
        require(j==256,"beat count");
    }
    store(0x20018000,0);

    unsigned shows=0,dots=0,transfers=0;
    for(unsigned budget=0;budget<3200000 && !t.halted;budget++){
        t.fire=!t.running;
        low();
        require(!t.fault,"unexpected CPU exception");
        if(t.show)shows++;
        if(t.commit && t.insn>>24==0x34)dots++;
        if(t.local_take)transfers++;
        high();
    }
    t.fire=0;
    require(t.halted && !t.fault && shows==32 && dots==524288,"matrix retirement coverage");
    require(!t.dma_busy && !t.dma_irq && transfers==13312,"local transfer count");
    require(t.cycles==2431761,"execution clocks differ from the browser model");
    // Read back C with periodic channel stalls and compare with a
    // scalar product recomputed from the original signed bytes.
    auto check_output=[&](){
        unsigned checked=0;
        for(unsigned page=0;page<16;page++){
            t.s_mem_arvalid=1;t.s_mem_araddr=0x20008000+4096*page;
            t.s_mem_arlen=255;t.s_mem_arid=page;
            unsigned j=0;
            for(unsigned i=0;i<600&&j<256;i++){
                t.s_mem_rready=i%5!=3;
                low();
                bool a=t.s_mem_arready;
                if(t.s_mem_rvalid && t.s_mem_rready){
                    require(t.s_mem_rid==page && !t.s_mem_rresp && t.s_mem_rlast==(j==255),"read framing");
                    for(unsigned k=0;k<4;k++){
                        unsigned row=checked/128,col=checked%128;
                        int dot=0;
                        for(int b=0;b<128;b++)
                            dot+=data[128*row+b]*data[16384+128*col+b];
                        require(t.s_mem_rdata[k]==uint32_t(dot),"signed product mismatch");
                        checked++;
                    }
                    j++;
                }
                high();
                if(a)t.s_mem_arvalid=0;
            }
            require(j==256,"read timeout");
        }
        require(checked==16384,"incomplete matrix");
        return checked;
    };
    const unsigned first_count=check_output();
    std::printf("PASS Verilator B32, 24 AXI4 bursts, %u DOT8, %u private beats, %u INT32 results, %u CPU clocks\n",
                dots,transfers,first_count,t.cycles);

    // Repeat with the same unmodified BFX2. Poison the entire output
    // first so a dropped store cannot accidentally pass the second run.
    for(unsigned i=0;i<16384;i++)store(0x20008000+4*i,0xdeadbeef);
    store(0x20018000,0);
    store(0x40005010,1);
    for(int i=0;i<4098&&!t.ready;i++)step();
    require(t.ready && !t.halted,"CPU relaunch");
    auto peers=std::make_unique<MatrixPeer[]>(2);
    unsigned claimed=0,cpu_jobs=0,overlap=0,terminal=0,shared_writes=0;
    shows=dots=0;
    for(unsigned i=0;i<3200000&&!t.halted;i++){
        t.fire=!t.running;
        t.acc_valid=0;t.acc_op=0;t.acc_word=0;t.acc_be=0xffffffff;
        for(unsigned p=0;p<2;p++)peers[p].drive(t,p);
        low();
        require(!t.fault,"CPU exception in mixed replay");
        if(t.show)shows++;
        if(t.commit && t.insn>>24==0x34)dots++;
        if(t.mem_take&4)shared_writes++;
        if(t.tx_valid && t.tx_owner==0 && !t.tx_write && t.tx_addr==0x21018000){
            unsigned ticket=t.tx_data;
            if(ticket==8)terminal++;
            else{
                require(ticket<8 && !(claimed&(1u<<ticket)),"duplicate CPU ticket");
                claimed|=1u<<ticket;
                cpu_jobs++;
            }
        }
        if((t.mem_take&0xc0) && (t.mem_take&6))overlap++;
        for(unsigned p=0;p<2;p++)peers[p].sample(t,p,claimed);
        high();
    }
    t.fire=0;t.acc_valid=0;
    require(t.halted && !t.fault && claimed==255 && terminal==1,"incomplete work partition");
    require(!t.dma_busy && !t.dma_irq && cpu_jobs==4 && shows==16 && dots==262144 &&
            shared_writes==2048 && overlap,"CPU half or concurrent DMA missing");
    for(unsigned p=0;p<2;p++)require(peers[p].phase==MatrixPeer::Finished &&
        peers[p].jobs==2 && peers[p].reads==2304 && peers[p].writes==1024,"peer half incomplete");
    const unsigned second_count=check_output();
    std::printf("PASS 8 unique stripes, B32 4 + software peer ports 2 + 2, %u DMA overlap clocks, %u INT32 results\n",
                overlap,second_count);
    t.final();
}
