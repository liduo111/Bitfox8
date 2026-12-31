// Independently compiled heterogeneous SoC. Drive documented pins only.
// Compare full outputs plus an execution signature at least every 256 cycles.
#include "Vbf_q8_soc.h"
#include <array>
#include <bit>
#include <cstdint>
#include <cstdlib>
#include <fstream>
#include <iostream>
#include <memory>
#include <string>
#include <vector>

using Word=uint32_t;
using Words=std::vector<Word>;
using DUT=Vbf_q8_soc;
static uint64_t now=0;
double sc_time_stamp(){return static_cast<double>(now);}
static void check(bool ok,const std::string& msg){
    if(!ok){std::cerr<<"FAIL "<<msg<<" at edge "<<now<<std::endl;std::exit(1);}
}
static Words read(std::istream& f,size_t n){
    Words v(n);f.read(reinterpret_cast<char*>(v.data()),n*4);
    check(bool(f),"truncated vector");return v;
}
static void low(DUT& t){t.clk=t.ddr_clk=0;t.eval();}
static void high(DUT& t){t.clk=t.ddr_clk=1;t.eval();++now;}
static void tick(DUT& t){low(t);high(t);}
static void reset(DUT& t){
    t.reset=1;t.cfg_valid=t.host_valid=t.io_valid=t.io_write=0;
    t.external_irq=t.keys=t.tile_rd=t.tile_wr=0;
    t.s_mem_arvalid=t.s_mem_awvalid=t.s_mem_wvalid=t.s_mem_bready=t.s_mem_rready=0;
    t.m_ddr_awready=t.m_ddr_arready=t.m_ddr_wready=t.m_ddr_bvalid=t.m_ddr_rvalid=0;
    for(unsigned i=0;i<5;i++)tick(t);
    t.reset=0;
}
static void cmd(DUT& t,Word op,Word data){
    t.cfg_valid=1;t.cfg_op=op;t.cfg_data=data;low(t);
    check(!t.cfg_error,"loader refused "+std::to_string(op));high(t);t.cfg_valid=0;
}
static void program(DUT& t,std::istream& f){
    auto h=read(f,3);
    check(h[0]==0x32584642,"bad BFX2 magic");
    auto code=read(f,h[1]&65535);
    check(f.peek()==EOF,"trailing code");
    cmd(t,1,h[1]);
    for(auto v:code)cmd(t,2,v);
    cmd(t,3,0xb1660000|h[2]);
}
static void upload(DUT& t,unsigned base,const Words& w){
    check(!(base%16||w.size()%4),"host alignment");
    t.io_write=1;t.io_be=65535;t.io_valid=1;
    for(unsigned i=0;i<w.size();i+=4){
        t.io_line=base/16+i/4;
        for(int j=0;j<4;j++)t.io_data[j]=w.at(i+j);
        low(t);check(t.io_ready,"host write blocked");high(t);
    }
    t.io_write=0;t.io_valid=0;
}
static Words download(DUT& t,unsigned base,unsigned n){
    Words w(n);
    for(unsigned i=0;i<n;i+=4){
        t.io_valid=1;t.io_line=base/16+i/4;low(t);
        check(t.io_ready,"host read blocked");high(t);t.io_valid=0;low(t);
        check(t.io_reply,"missing host reply");
        for(unsigned j=0;j<4;j++)w.at(i+j)=t.io_value[j];
        high(t);
    }
    return w;
}
static void verify(const Words& w,const Words& ref){
    check(w.size()==ref.size(),"word count");
    for(unsigned i=0;i<w.size();i++)if(w[i]!=ref[i])
        check(false,"word "+std::to_string(i)+" got "+std::to_string(w[i])+" expect "+std::to_string(ref[i]));
}
static void healthy(const DUT& t){
    if(t.fault||t.error){
        for(int i=0;i<4;i++)std::cerr<<"hart "<<i<<" pc "<<t.pc[i]<<" instruction "<<std::hex
          <<t.insn[i]<<std::dec<<" exception "<<((t.fault>>(4*i))&15)<<"\n";
        check(false,"team status "+std::to_string(t.error));
    }
}
static void replay(DUT& t,const std::string& path,const std::string& label){
    std::ifstream in(path+"/"+label+".bin",std::ios::binary);
    auto h=read(in,6);
    unsigned cores=h[0],team=(1u<<cores)-1;
    auto counts=read(in,4*cores),blocks=read(in,h[5]),input=read(in,h[1]),expected=read(in,h[3]);
    reset(t);program(t,in);
    if(label.starts_with("team"))upload(t,0,Words(64));
    upload(t,0,input);cmd(t,4,cores);
    Word hash=0x811c9dc5,samples=0,index=0;
    auto add=[&](Word v){hash=(hash^v)*16777619u;};
    auto match=[&](){
        check(hash==blocks.at(index++),label+" execution signature at sample "+std::to_string(samples));
    };
    for(unsigned clock=0;;clock++){
        low(t);healthy(t);
        if(t.done)break;
        if(clock>h[4]+1030)check(false,"completion timeout");
        if(t.elapsed&&t.halted!=team){
            add(t.elapsed);add(t.valid|(t.commit<<4)|(t.reg_we<<8)|(t.halted<<12)|(t.barrier<<16)|(t.dot_issue<<20));
            add(t.access|(t.accepted<<4)|(t.ready<<8)|(t.l1_hit<<12)|(t.l2_hit<<16));
            add(t.reading|(t.writing<<8)|(t.locked<<16)|(Word(t.merged)<<24));
            for(unsigned i=0;i<cores;i++){
                add(t.pc[i]);
                if(t.valid>>i&1)add(t.insn[i]);
                if(t.reg_we>>i&1){add(t.reg_dst>>(4*i)&15);add(t.reg_data[i]);}
                if(t.access>>i&1){
                    add(Word(t.word_addr>>(16*i))&65535);
                    if(t.action>>(2*i)&3)add(t.payload[i]);
                }
            }
            if(!(++samples%256))match();
        }
        high(t);
    }
    if(samples%256)match();
    check(index==blocks.size()&&samples+1==h[4]&&t.elapsed==h[4]&&t.halted==team,"clock window");
    for(unsigned i=0;i<cores;i++)
        check(t.cycles[i]==counts[4*i]&&t.retired[i]==counts[4*i+1]&&
              t.stalls[i]==counts[4*i+2]&&t.redirects[i]==counts[4*i+3],"hart counters");
    verify(download(t,h[2],h[3]),expected);
    check(!t.g7_busy&&!t.npu_busy&&!t.xbusy&&!t.m76_busy,"unexpected accelerator");
    std::cout<<"PASS "<<label<<" "<<t.elapsed<<" clocks, "<<index<<" checkpoints, "<<h[3]<<" result words"<<std::endl;
}
static void handoff(DUT& t,const std::string& path){
    std::ifstream f(path+"/handoff.bin",std::ios::binary);
    const auto matrix=read(f,8192),reference=read(f,16384);
    reset(t);program(t,f);upload(t,16384,matrix);cmd(t,4,4);
    unsigned both=0,all=0,active=0,dma=0;
    for(unsigned i=0;;i++){
        low(t);healthy(t);
        if(t.done)break;
        if(i>80000)check(false,"handoff timeout");
        if(t.npu_busy&&t.g7_busy){
            both++;all+=t.commit==15;active+=t.valid==15&&t.barrier==0&&t.halted==0;
        }
        dma+=t.xbusy!=0;
        high(t);
    }
    check(both&&all&&dma,"no simultaneous CPU, G7 and N75 work or no local DMA");
    check(!t.npu_busy&&!t.g7_busy&&!t.xbusy&&t.halted==15,"not idle");
    verify(download(t,65536,16384),reference);
    Words vectors(256),cpu(1024);
    for(int i=0;i<256;i++){
        int v=(3*(i*17-1275)+7)^(i&63);
        vectors[i]=v>0?v:0;
    }
    for(unsigned i=0;i<1024;i++)cpu[i]=(17*i+3)*(17*i+3);
    verify(download(t,1024,256),vectors);verify(download(t,131072,1024),cpu);
    const auto tag=download(t,135168,4);
    check(tag[0]&&tag[1]&&tag[2]==0x51384f4b,"device completion record");
    std::cout<<"PASS heterogeneous SoC "<<t.elapsed<<" clocks, G7 "<<tag[0]<<", N75 "<<tag[1]
        <<", both busy "<<both<<", four active "<<active<<", four retiring "<<all
        <<", local DMA busy "<<dma<<", 17664 result words"<<std::endl;
}
int main(int argc,char** argv){
    check(argc==2&&std::endian::native==std::endian::little,"input path or byte order");
    std::string path=argv[1],name;
    auto dut=std::make_unique<DUT>();
    std::ifstream jobs(path+"/jobs.txt");unsigned count=0;
    while(jobs>>name){replay(*dut,path,name);count++;}
    check(count>=4,"missing workloads");handoff(*dut,path);dut->final();
}
