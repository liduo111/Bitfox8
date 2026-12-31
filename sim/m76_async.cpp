// Whole-system clock-domain test. Boot the release BFX2, serve an
// independently scheduled AXI4 target and compare every output byte.
// Never read internal state, preload SRAM or supply computed answers.
#include "Vbf_b32_soc.h"
#include <algorithm>
#include <array>
#include <bit>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <deque>
#include <fstream>
#include <memory>
#include <vector>

using DUT=Vbf_b32_soc;
static uint64_t now=0;
double sc_time_stamp(){return double(now);}
static void check(bool ok,const char* label){
    if(!ok){
        std::fprintf(stderr,"FAIL M76 async at %llu: %s\n",(unsigned long long)now,label);
        std::exit(1);
    }
}
static uint32_t word(const std::vector<uint8_t>& b,unsigned i){
    return uint32_t(b.at(i))|(uint32_t(b.at(i+1))<<8)|(uint32_t(b.at(i+2))<<16)|(uint32_t(b.at(i+3))<<24);
}

struct Target {
    struct Burst {unsigned addr,left,available;};
    std::deque<Burst> reads,writes;
    std::deque<unsigned> replies;
    std::vector<uint8_t> data=std::vector<uint8_t>(1048576,173);
    std::vector<uint8_t> expected;
    bool rhold=false,bhold=false,giveWrite=false;
    unsigned edges=0,r=0,w=0,bytes=0,refused=0,issued=0,received=0,highR=0,highW=0;
    bool duplex;
    explicit Target(bool dual):duplex(dual){
        // Eight distinct pairs of signed A, transposed B. Start from
        // the same seeds as the web firmware measurement.
        for(unsigned n=0;n<8;n++){
            uint32_t seed=13+n;
            for(unsigned j=0;j<32768;j++){
                seed=seed*1664525u+1013904223u;
                data[n*32768+j]=uint8_t(seed>>24);
            }
        }
        expected=data;
        for(unsigned n=0;n<8;n++){
            const uint8_t* src=&data[n*32768];
            for(unsigned i=0;i<128;i++)for(unsigned j=0;j<128;j++){
                int32_t total=0;
                for(unsigned k=0;k<128;k++)
                    total+=int8_t(src[128*i+k])*int8_t(src[16384+128*j+k]);
                unsigned at=262144+65536*n+4*(128*i+j);
                for(unsigned x=0;x<4;x++)expected[at+x]=uint8_t(uint32_t(total)>>(8*x));
            }
        }
        for(unsigned i=0;i<65533;i++)expected[786432+i]=uint8_t(0x76a55a67u>>(8*(i&3)));
    }
    // Only update target inputs before UI edges, never in response to
    // an edge that the design has not yet observed.
    void drive(DUT& t){
        if(!t.ddr_resetn){
            check(reads.empty()&&writes.empty()&&replies.empty(),"unexpected reset");
            t.m_ddr_arready=t.m_ddr_awready=t.m_ddr_wready=t.m_ddr_rvalid=t.m_ddr_bvalid=0;
            return;
        }
        t.m_ddr_arready=reads.size()<8&&edges%11!=3;
        t.m_ddr_awready=writes.size()+replies.size()<8&&edges%13!=4;
        bool want=!writes.empty()&&writes.front().available<=edges&&edges%9!=5;
        if(!rhold){
            t.m_ddr_rvalid=!reads.empty()&&reads.front().available<=edges&&edges%7!=1&&
                            (duplex||!want||!giveWrite);
            if(t.m_ddr_rvalid){
                t.m_ddr_rid=0;t.m_ddr_rresp=0;t.m_ddr_rlast=reads.front().left==1;
                for(unsigned j=0;j<16;j++)t.m_ddr_rdata[j]=word(data,reads.front().addr+4*j);
            }
        }
        t.m_ddr_wready=want&&(duplex||!t.m_ddr_rvalid);
        if(!bhold){
            t.m_ddr_bvalid=!replies.empty()&&replies.front()<=edges&&edges%5!=3;
            t.m_ddr_bid=1;t.m_ddr_bresp=0;
        }
    }
    void sample(DUT& t){
        if(!t.ddr_resetn)return;
        auto header=[&](unsigned a,unsigned len,unsigned size,unsigned kind){
            check(!(a&63)&&len<64&&size==6&&kind==1&&a+64ull*(len+1)<=data.size(),"AXI burst");
            check((a&4095)+64*(len+1)<=4096,"4 KiB boundary");
            return Burst{a,len+1,edges+24};
        };
        if(t.m_ddr_arvalid&&t.m_ddr_arready){
            check(t.m_ddr_arid==0&&!t.m_ddr_arlock,"read attributes");
            reads.push_back(header(t.m_ddr_araddr,t.m_ddr_arlen,t.m_ddr_arsize,t.m_ddr_arburst));
            highR=std::max(highR,unsigned(reads.size()));
        }
        if(t.m_ddr_awvalid&&t.m_ddr_awready){
            check(t.m_ddr_awid==1&&!t.m_ddr_awlock,"write attributes");
            writes.push_back(header(t.m_ddr_awaddr,t.m_ddr_awlen,t.m_ddr_awsize,t.m_ddr_awburst));
            highW=std::max(highW,unsigned(writes.size()+replies.size()));
            issued++;
        }
        rhold=t.m_ddr_rvalid&&!t.m_ddr_rready;
        bhold=t.m_ddr_bvalid&&!t.m_ddr_bready;
        refused+=rhold||bhold||(t.m_ddr_wvalid&&!t.m_ddr_wready);
        if(t.m_ddr_rvalid&&t.m_ddr_rready){
            auto& b=reads.front();r++;b.addr+=64;
            if(!--b.left)reads.pop_front();
            giveWrite=true;
        }
        if(t.m_ddr_wvalid&&t.m_ddr_wready){
            check(duplex||!t.m_ddr_rvalid,"shared data bus collision");
            auto& b=writes.front();
            check(t.m_ddr_wlast==(b.left==1),"AXI write framing");
            for(unsigned j=0;j<64;j++)if(t.m_ddr_wstrb>>j&1){
                uint8_t val=t.m_ddr_wdata[j/4]>>((j%4)*8);
                check(val==expected.at(b.addr+j),"output before commit");
                data.at(b.addr+j)=val;
                bytes++;
            }
            w++;b.addr+=64;
            if(!--b.left){writes.pop_front();replies.push_back(edges+24);}
            giveWrite=false;
        }
        if(t.m_ddr_bvalid&&t.m_ddr_bready){replies.pop_front();received++;}
        edges++;
    }
    void verify(){
        check(data==expected,"full 1 MiB target");
        check(r==5120&&w==9216&&bytes==8*65536+65533,"beat and byte totals");
        check(!rhold&&!bhold&&reads.empty()&&writes.empty()&&replies.empty()&&received==issued,"drain");
        check(refused&&highR==8&&highW>1&&highW<=8,"external concurrency");
    }
};

struct Host {
    DUT t;
    Target mem;
    unsigned half,clocks=0,show=0,active=0,overlap=0;
    unsigned granted[3]={};
    std::array<bool,3080> tickets{};
    explicit Host(unsigned ui_half,bool duplex):mem(duplex),half(ui_half){}
    void ticket(unsigned id){
        check(id<tickets.size()&&!tickets[id],"duplicate or invalid ticket");
        tickets[id]=true;
    }
    struct Ack {bool aw,w,b;};
    Ack tick(bool watch=false){
        Ack ack{};
        // System period 10 time steps. Coincident edges share the old
        // state. All samples occur before EITHER active edge.
        for(unsigned dt=1;dt<=10;dt++){
            now++;
            if(dt%5 && now%half)continue;
            bool ui=now%half==0&&!t.ddr_clk;
            if(ui)mem.drive(t);
            t.eval();
            if(ui)mem.sample(t);
            if(dt==5){
                ack={bool(t.s_axi_awready),bool(t.s_axi_wready),bool(t.s_axi_bvalid)};
                if(ack.b)check(!t.s_axi_bresp,"control write rejected");
                if(watch){
                    check(!t.fault,"B32 exception");
                    show+=t.show;
                    active+=t.npu_busy;
                    overlap+=t.npu_busy&&t.commit;
                    if(t.tx_valid&&!t.tx_write&&t.tx_owner!=2&&t.tx_addr==0x2101c000)ticket(t.tx_data);
                    for(unsigned i=0;i<3;i++)if((t.peer_ready&t.peer_valid)>>i&1){
                        ticket(t.peer_dout[i]);granted[i]++;
                    }
                }
            }
            if(dt%5==0)t.clk=!t.clk;
            if(now%half==0)t.ddr_clk=!t.ddr_clk;
            t.eval();
            if(dt==5&&watch)for(unsigned i=0;i<3;i++)
                if(granted[i]>=1024)t.peer_valid&=~(1u<<i);
        }
        clocks++;
        return ack;
    }
    void store(unsigned addr,uint32_t data){
        t.s_axi_awaddr=addr;t.s_axi_wdata=data;t.s_axi_awvalid=t.s_axi_wvalid=1;
        for(unsigned i=0;i<64;i++){
            Ack a=tick();
            if(a.aw)t.s_axi_awvalid=0;
            if(a.w)t.s_axi_wvalid=0;
            if(a.b)return;
        }
        check(false,"AXI-Lite timeout");
    }
    void run(const char* rom,unsigned rows,std::ostream& report){
        now=0;t.reset=1;t.clk=0;t.ddr_clk=0;t.eval();
        for(unsigned i=0;i<12;i++)tick();
        t.reset=0;
        t.s_axi_wstrb=15;t.s_axi_bready=t.s_axi_rready=1;
        for(unsigned i=0;i<12;i++)tick();
        check(t.ddr_resetn,"UI reset release");
        std::ifstream code(rom,std::ios::binary);
        auto next=[&](){
            uint32_t v=0;
            code.read(reinterpret_cast<char*>(&v),4);
            check(bool(code),"BFX2 input");
            return v;
        };
        check(next()==0x32584642,"BFX2 magic");
        unsigned size=next(),crc=next();
        store(0x40005004,size);
        for(unsigned i=0;i<(size&65535);i++)store(0x40005008,next());
        check(code.peek()==EOF,"extra BFX2 data");
        store(0x4000500c,0xb1660000u|crc);store(0x40005010,1);
        for(unsigned i=0;i<4100&&!t.ready;i++)tick();
        check(t.ready,"BFX2 boot");
        store(0x2001c000,0);
        t.buttons=7;
        t.peer_valid=7;t.peer_op=42;t.peer_be=4095;
        t.peer_word=0x700070007000ull;
        for(unsigned i=0;i<3;i++)t.peer_din[i]=1;
        const unsigned start=clocks,first=mem.edges;
        for(unsigned j=0;j<200000;j++){
            t.fire=!t.running&&!t.halted;
            tick(true);
            if(t.halted&&!t.peer_valid)break;
        }
        check(t.halted&&!t.fault&&!t.peer_valid&&!t.m76_busy&&!t.npu_busy,"firmware did not drain");
        check(show==8&&active&&overlap,"firmware progress");
        check(std::all_of(tickets.begin(),tickets.end(),[](bool ok){return ok;}),"lost atomic ticket");
        mem.verify();
        report<<rows<<','<<half<<','<<mem.duplex<<','<<clocks-start<<','<<mem.edges-first<<','
              <<active<<','<<overlap<<','<<mem.refused<<','<<mem.highR<<','<<mem.highW<<','
              <<mem.r<<','<<mem.w<<','<<mem.bytes<<','<<tickets.size()<<'\n';
        std::printf("PASS R%u UI half %u duplex %d system %u UI %u active %u stalls %u\n",
            rows,half,int(mem.duplex),clocks-start,mem.edges-first,active,mem.refused);
        std::fflush(stdout);
        t.final();
    }
};
int main(int argc,char** argv){
    check(argc==4,"usage: async firmware.bfx2 output.csv rows");
    std::ofstream out(argv[2],std::ios::binary);
    out<<"rows,ui_half,duplex,system_clocks,ui_clocks,npu_busy,cpu_overlap,ui_stalled,"
          "read_peak,write_peak,read_beats,write_beats,bytes_written,tickets\n";
    for(unsigned half:{3u,5u,7u,11u}){
        for(bool duplex:{false,true}){
            now=0;
            auto host=std::make_unique<Host>(half,duplex);
            host->run(argv[1],std::atoi(argv[3]),out);
        }
    }
    check(bool(out),"report file");
}
