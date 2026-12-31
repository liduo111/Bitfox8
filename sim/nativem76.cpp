// Verilator elaborates the actual RTL, independent of Yosys and the Wasm
// bridge. Compare public pin values at the low phase before each edge.
#include "Vbf_b32_soc.h"
#include <array>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <fstream>
#include <memory>
#include <string>
#include <type_traits>
#include <vector>
using DUT=Vbf_b32_soc;
double sc_time_stamp(){return 0;}
static uint64_t frame=0,checks=0;
static void require(bool v,const char* why){
    if(!v){std::fprintf(stderr,"FAIL M76 frame %llu %s\n",(unsigned long long)frame,why);std::exit(1);}
}
static void match(const char* name,unsigned j,uint32_t got,uint32_t expected,uint32_t care){
    checks+=care!=0;
    if((got^expected)&care){
        std::fprintf(stderr,"FAIL frame %llu %s[%u] native %08x portable %08x care %08x\n",
                     (unsigned long long)frame,name,j,got,expected,care);
        std::exit(1);
    }
}
template<class T> void setInput(T& pin,const uint32_t* words,unsigned n){
    if constexpr(std::is_integral_v<T>){
        pin=words[0];
        if constexpr(sizeof(pin)>4)pin|=uint64_t(words[1])<<32;
    }else for(unsigned j=0;j<n;j++)pin[j]=words[j];
}
template<class T> uint32_t getOutput(const T& pin,unsigned j){
    if constexpr(std::is_integral_v<T>)return uint32_t(uint64_t(pin)>>(j*32));
    else return pin[j];
}
static uint32_t strobe(uint32_t mask){
    uint32_t result=0;
    for(unsigned i=0;i<4;i++)if((mask>>i)&1)result|=255u<<(8*i);
    return result;
}
static uint32_t ports(uint32_t enables,unsigned word,unsigned bits){
    uint32_t mask=0;
    for(unsigned i=0;i<32/bits;i++)if((enables>>(word*(32/bits)+i))&1)
        mask|=((1u<<bits)-1u)<<(i*bits);
    return mask;
}
static uint32_t eventMask(const DUT& t,unsigned j){
    uint32_t v=t.m76_events[3],w=t.m76_events[4];
    // Address fields only belong to valid requests. Idle RAM values
    // are deliberately not specified by the hardware contract.
    if(j==5)return (v&15?4095:0)|(v&0xf00?0xfff000:0);
    if(j==6)return (v&240?4095:0)|(v&0xf000?0xfff000:0);
    if(j==7)return 0x0fc00000|(w&255?2047:0)|(w&65280?0x3ff800:0);
    return ~0u;
}
#include "m76_pins.h"
using Image=std::array<uint32_t,width>;
static void low(DUT& t){t.clk=0;t.eval();}
static void high(DUT& t){t.clk=1;t.eval();}
static void reset(DUT& t){
    Image zeros{};
    drive(t,zeros.data());
    t.reset=1;
    for(int i=0;i<4;i++){low(t);high(t);}
    t.reset=0;
}
static uint32_t read32(std::istream& in){
    uint32_t word=0;in.read(reinterpret_cast<char*>(&word),4);
    require(bool(in),"truncated input");
    return word;
}
static void replay(DUT& t,const std::string& path){
    std::ifstream in(path+"/frames.bin",std::ios::binary);
    require(bool(in),"missing trace");
    Image pins{};
    unsigned reply=0,resets=0;
    while(in.peek()!=EOF){
        unsigned n=read32(in);
        if(n==~0u){reset(t);resets++;reply=0;pins.fill(0);continue;}
        require(resets&&n<=width,"invalid frame");
        for(unsigned i=0;i<n;i++){
            unsigned index=read32(in);
            require(index<width,"pin index");
            pins[index]=read32(in);
        }
        drive(t,pins.data());low(t);verify(t,pins.data(),reply);
        reply=t.tile_rgrant;
        high(t);frame++;
    }
    require(resets>=10&&frame>30000&&checks>1000000,"unexpected replay coverage");
    std::printf("PASS M76 native replay, %llu clocks, %llu qualified pin words, %u resets\n",
                (unsigned long long)frame,(unsigned long long)checks,resets);
}
// Run the multi-million-clock B32 controls without a Wasm trace. Each
// timing number below is counted by the RTL or the driver at real edges.
static void cpu(DUT& t,const std::string& path,const std::string& name,std::ostream& report){
    reset(t);
    const bool digits=name=="batch";
    t.s_axi_wstrb=15;t.s_axi_bready=t.s_axi_rready=1;
    unsigned elapsed=0;
    auto tick=[&](){high(t);elapsed++;};
    auto store=[&](uint32_t addr,uint32_t value){
        t.s_axi_awvalid=t.s_axi_wvalid=1;
        t.s_axi_awaddr=addr;t.s_axi_wdata=value;
        for(unsigned i=0;i<64;i++){
            low(t);
            bool a=t.s_axi_awready,w=t.s_axi_wready,b=t.s_axi_bvalid;
            if(b)require(!t.s_axi_bresp,"B32 control write");
            tick();
            if(a)t.s_axi_awvalid=0;
            if(w)t.s_axi_wvalid=0;
            if(b)return;
        }
        require(false,"control timeout");
    };
    std::ifstream in(path+"/"+name+".bin",std::ios::binary);
    require(read32(in)==0x32584642,"BFX2 header");
    unsigned meta=read32(in),crc=read32(in),words=meta&65535;
    store(0x40005004,meta);
    for(unsigned i=0;i<words;i++)store(0x40005008,read32(in));
    store(0x4000500c,0xb1660000|crc);
    store(0x40005010,1);
    for(int i=0;i<4100&&!t.ready;i++){low(t);tick();}
    require(t.ready,"CPU start");
    unsigned boot=elapsed;
    unsigned count=read32(in),offset=read32(in),length=read32(in);
    require(count<=65536 && count%32==0 && offset%128==0 && length%32==0 &&
            offset+4*length<=262144,"invalid data sizes");
    for(unsigned i=0;i<count;i+=32){
        t.tile_wr=255;t.tile_wa=i/32;
        for(unsigned j=0;j<4;j++)t.tile_be[j]=~0u;
        for(unsigned j=0;j<32;j++)t.tile_data[j]=read32(in);
        low(t);
        require(t.tile_wgrant==255,"independent write backpressure");
        tick();
    }
    t.tile_wr=0;
    if(!digits)store(0x20018000,0);
    unsigned input=elapsed-boot;
    t.buttons=32;
    unsigned shows=0,dots=0,commits=0;
    for(unsigned i=0;i<12000000;++i){
        t.fire=!t.running;
        low(t);
        require(!t.fault,"CPU exception");
        if(t.halted)break;
        if(t.show)shows++;
        if(t.commit){commits++;dots+=(t.insn>>24)==0x34;}
        tick();
    }
    t.fire=0;
    require(t.halted&&shows==(digits?2000u:32u)&&!t.xbusy&&!t.xirq,"B32 retirement");
    require(digits||dots==524288,"matrix DOT8 count");
    unsigned before=elapsed,cycles=t.cycles;
    for(unsigned i=0;i<=length;i+=32){
        t.tile_rd=i<length?255:0;
        t.tile_ra=(offset/4+i)/32;
        low(t);
        require(t.tile_rgrant==t.tile_rd,"independent read backpressure");
        if(i)for(unsigned k=0;k<32;k++){
            unsigned index=i-32+k,expected=read32(in),got=t.tile_value[k];
            if(digits&&index%12==11)
                require(expected?(got>0&&got<=cycles):!got,"timing field");
            else require(got==expected,"B32 score, prediction or matrix value");
        }
        tick();
    }
    require(in.peek()==EOF&&commits,"B32 fixture length");
    unsigned output=elapsed-before;
    report<<name<<','<<words*4<<','<<boot<<','<<input<<','<<cycles<<','<<before-boot-input<<','
          <<output<<','<<elapsed-boot<<','<<commits<<','<<dots<<','<<length<<"\n";
    std::printf("PASS M76 B32 %s, %u cycles, %u verified words, %u shows\n",
                name.c_str(),cycles,length,shows);
    std::fflush(stdout);
}
int main(int argc,char** argv){
    require(argc>=2,"trace path");
    auto model=std::make_unique<DUT>();
    std::string path=argv[1];
    replay(*model,path);
    if(argc>2&&std::string(argv[2])=="--cpu"){
        std::ofstream report(path+"/cpu.csv",std::ios::binary);
        report<<"task,code_bytes,boot,input,cycles,run,output,total,commits,dot8,words\n";
        cpu(*model,path,"tiles",report);cpu(*model,path,"batch",report);
        require(bool(report),"CPU report");
    }
    model->final();
}
