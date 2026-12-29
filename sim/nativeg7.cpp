// Independent G7 execution model built by Verilator from bf_b32_soc.
// The host drives public AXI pins and samples the read-only event taps.
// No hierarchical access to register files, SRAM, or pipeline state.
#include "Vbf_b32_soc.h"
#include <algorithm>
#include <array>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <string>
#include <vector>
double sc_time_stamp(){return 0;}
using Words=std::vector<uint32_t>;
static void check(bool ok,const char *why){
    if(!ok){std::fprintf(stderr,"FAIL B32 SoC: %s\n",why);std::exit(1);}
}
static Words file(const std::string& path){
    auto *fp=std::fopen(path.c_str(),"rb");
    if(!fp){std::fprintf(stderr,"Cannot open %s\n",path.c_str());std::exit(1);}
    Words data;
    int c;
    while((c=std::fgetc(fp))!=EOF){
        uint32_t word=unsigned(c);
        for(unsigned i=1;i<4;i++){
            int next=std::fgetc(fp);check(next!=EOF,"short binary");
            word|=unsigned(next)<<(8*i);
        }
        data.push_back(word);
    }
    std::fclose(fp);
    return data;
}
static int octet(const Words& a,unsigned i){
    int byte=(a.at(i/4)>>(8*(i%4)))&255;
    return byte<128?byte:byte-256;
}
struct Device{
    Vbf_b32_soc t;
    bool fox=false,checkingPacket=false;
    Words activationTrace,observed;
    // This host knows the final window size from the expected duration.
    // It checks the web observer's rolling merges with direct binning.
    void traceEvent(unsigned flags){
        const unsigned clock=t.g7_events[0],ext=t.g7_events[3];
        const unsigned wave=(flags>>26)&3,pc=(ext>>4)&255,ready=(ext>>20)&15;
        const bool issue=flags&2,math=flags&0x10000004u,access=flags&0x30u;
        if(t.g7_pack){
            activationTrace.push_back(clock);activationTrace.push_back(flags);
            for(unsigned j=0;j<16;j++)activationTrace.push_back(t.g7_bytes[j]);
        }
        if(observed.empty())return;
        unsigned index=2+2*(wave*256+pc);
        if(issue)observed.at(index)++;
        else if((ready>>wave)&1)observed.at(index+1)++;
        const unsigned bin=2050+(clock/observed[1])*12;
        const bool values[]={true,issue,bool(flags&4),bool(flags&(1u<<28)),bool(flags&(1u<<30)),
            bool(flags&16),bool(flags&32),bool(flags&512),!ready,!issue&&ready,
            math&&access,!math&&!access&&!issue};
        for(unsigned j=0;j<12;j++)observed.at(bin+j)+=values[j];
        observed[0]++;
    }
    static constexpr uint32_t M=0x20000000,G=0x40006800;
    unsigned clock=0,events=0,beats=0,load=0,store=0,loadOverlap=0,storeOverlap=0;
    unsigned waveCount=0;
    std::array<unsigned,4> chunk{};
    std::vector<int> activations;
    void low(){
        t.clk=0;t.eval();
        if(watchN75){
            if(t.npu_busy)sampleN75();
            if(streamN75)sampleN75Readback();
        }
        if(!t.g7_busy)return;
        const auto flags=t.g7_events[2];
        check(t.g7_events[0]==events++ && (flags&1),"out-of-order event");
        beats+=t.g7_mac;
        if(flags&16){load++;loadOverlap+=t.g7_mac;}
        if(flags&32){store++;storeOverlap+=t.g7_mac;}
        if(checkingPacket){traceEvent(flags);return;}
        if(t.g7_pack){
            unsigned id=flags>>26&3,part=flags>>22&15;
            unsigned first=(id+chunk[id]/3*waveCount)*8;
            check(chunk[id]%3==part&&id<waveCount&&first*24<activations.size(),"bad activation event");
            chunk[id]++;
            for(unsigned i=0;i<64;i++){
                unsigned pos=(first+i/8)*24+part*8+i%8;
                unsigned value=t.g7_bytes[i/4]>>(8*(i%4))&255;
                if(pos<activations.size())activations[pos]=int(value);
                else check(!value,"inactive row");
            }
        }
    }
    void high(){t.clk=1;t.eval();clock++;}
    void reset(){
        t.reset=1;t.fire=0;t.buttons=t.pressed=0;
        t.video_status=t.v6_cycles=t.v6_writes=0;
        t.dev_present=t.dev_ready=t.dev_error=0;
        t.s_axi_awvalid=t.s_axi_wvalid=t.s_axi_arvalid=0;
        t.s_axi_bready=t.s_axi_rready=1;t.s_axi_awprot=t.s_axi_arprot=0;t.s_axi_wstrb=15;
        t.s_mem_awvalid=t.s_mem_wvalid=t.s_mem_arvalid=t.acc_valid=0;
        t.s_mem_bready=t.s_mem_rready=0;
        t.s_mem_awburst=t.s_mem_arburst=1;t.s_mem_awsize=t.s_mem_arsize=4;
        t.s_mem_awlock=t.s_mem_arlock=0;t.s_mem_wstrb=65535;
        for(int i=0;i<4;i++){t.clk=0;t.eval();high();}
        t.reset=0;events=beats=load=store=loadOverlap=storeOverlap=0;chunk.fill(0);
    }
    uint32_t access(unsigned address,bool wr=false,uint32_t data=0){
        t.s_axi_awaddr=t.s_axi_araddr=address;t.s_axi_wdata=data;
        t.s_axi_awvalid=t.s_axi_wvalid=wr;t.s_axi_arvalid=!wr;
        for(int n=0;n<128;n++){
            low();
            bool aw=t.s_axi_awready,w=t.s_axi_wready,ar=t.s_axi_arready;
            bool done=wr?t.s_axi_bvalid:t.s_axi_rvalid;
            uint32_t response=wr?t.s_axi_bresp:t.s_axi_rresp,value=t.s_axi_rdata;
            high();
            if(aw)t.s_axi_awvalid=0;
            if(w)t.s_axi_wvalid=0;
            if(ar)t.s_axi_arvalid=0;
            if(done){check(!response,"control error");return value;}
        }
        check(false,"control timeout");return 0;
    }
    void wr(unsigned index,uint32_t data){access(G+4*index,true,data);}
    uint32_t rd(unsigned index){return access(G+4*index);}
    // Match the no-stall host schedule, including the 4 KiB split.
    void transfer(unsigned offset,Words &buffer,bool put){
        check(!(offset&15)&&buffer.size()%4==0,"AXI4 alignment");
        unsigned id=0;
        for(unsigned at=0;at<buffer.size();){
            const unsigned addr=M+offset+4*at;
            const unsigned words=std::min(unsigned(buffer.size())-at,1024u-((addr>>2)&1023));
            const unsigned count=words/4;
            t.s_mem_awid=t.s_mem_arid=id;t.s_mem_awaddr=t.s_mem_araddr=addr;
            t.s_mem_awlen=t.s_mem_arlen=count-1;
            t.s_mem_awvalid=t.s_mem_wvalid=t.s_mem_bready=put;
            t.s_mem_arvalid=t.s_mem_rready=!put;
            bool done=false;
            unsigned j=0;
            for(unsigned timeout=0;!done&&timeout<4096;timeout++){
                if(put && j<count)for(unsigned k=0;k<4;k++)t.s_mem_wdata[k]=buffer[at+j*4+k];
                t.s_mem_wlast=j+1==count;
                low();
                bool aw=t.s_mem_awready,ar=t.s_mem_arready,w=t.s_mem_wready&&t.s_mem_wvalid;
                if(put&&t.s_mem_bvalid){
                    check(t.s_mem_bid==id&&!t.s_mem_bresp,"AXI4 write response");done=true;
                }
                if(!put&&t.s_mem_rvalid){
                    check(t.s_mem_rid==id&&!t.s_mem_rresp&&t.s_mem_rlast==(j+1==count),"AXI4 frame");
                    for(unsigned k=0;k<4;k++)buffer.at(at+4*j+k)=t.s_mem_rdata[k];
                    j++;done=t.s_mem_rlast;
                }
                high();
                if(aw)t.s_mem_awvalid=0;
                if(ar)t.s_mem_arvalid=0;
                if(w&&++j==count)t.s_mem_wvalid=0;
            }
            check(done&&j==count,"AXI4 beat count");
            t.s_mem_bready=t.s_mem_rready=0;
            id=(id+1)&15;at+=words;
        }
    }
    void program(const std::string& name,unsigned waves){
        auto image=file("../generated/g7-"+(fox?"fox3-"+name:name)+".bfg7");
        loadImage(image,waves);
    }
    void loadImage(const Words& image,unsigned waves){
        check(image.size()>=5&&image[0]==0x37474642&&(image[1]>>24)==1,"bad BFG7");
        unsigned n=image[1]&65535;
        check(n<=256&&image.size()==4+n,"BFG7 size");
        wr(3,8);wr(7,waves);wr(8,image[2]);waveCount=waves;
        for(unsigned i=0;i<n;i++)wr(6,image[3+i]);
        check(rd(5)==n,"program length");
        for(unsigned i=0;i<n;i++)check(rd(256+i)==image[3+i],"program readback");
    }
    Words run(FILE* log,const std::string& name,unsigned waves,Words& input,unsigned offset,
              unsigned words,unsigned expectedCycles,bool matrix){
        reset();
        const unsigned m=matrix?128:input.at(1);
        activations.assign(matrix?0:24*m,-1);
        unsigned epoch=clock;
        program(name,waves);
        unsigned boot=clock-epoch;
        Words result(words,0xdeadbeef);
        transfer(offset,result,true);
        epoch=clock;
        transfer(0,input,true);
        if(matrix)access(M+98304,true,0);
        unsigned in=clock-epoch;
        epoch=clock;
        wr(3,1);
        unsigned state=0;
        for(unsigned poll=0;poll<50000 && !(state&2);poll++)state=rd(4);
        check(state==26,"completion or exception");
        unsigned dispatch=clock-epoch;
        epoch=clock;
        transfer(offset,result,false);
        unsigned out=clock-epoch;
        check(events==rd(12)&&events==expectedCycles,"native vs browser clocks");
        check(beats==rd(15)&&load==rd(16)&&store==rd(17),"memory tap mismatch");
        check(loadOverlap==rd(29)&&storeOverlap==rd(19),"overlap mismatch");
        check(beats==(matrix?8192u:(m+7)/8*60u),"packed issue count");
        if(matrix){
            check(load==2048&&store==4096,"matrix traffic");
            check(access(M+98304)==0,"clobbered ticket");
        }else{
            check(store==3*m,"tail mask");
        }
        std::fprintf(log,"%s,%u,%u,%u,%u,%u,%u,%u,%u,%u,%u,%u,%u,%u,%u,%u\n",
            name.c_str(),m,waves,boot,in,dispatch,out,in+dispatch+out,events,rd(13),beats,
            load,store,rd(18),loadOverlap,storeOverlap);
        return result;
    }
    // Freshly synthesized data path. Feed the original bits and command
    // stream on public pins. Compare the exact full-width results.
    void replay(const std::string& path){
        const Words packet=file(path);
        check(packet.at(0)==0x32584346 && packet.at(1)>0,"invalid compute fixture");
        size_t cursor=2;
        auto take=[&](unsigned count){
            check(cursor+count<=packet.size(),"short compute packet");
            Words out(packet.begin()+cursor,packet.begin()+cursor+count);
            cursor+=count;
            return out;
        };
        unsigned checked=0;
        for(unsigned job=0;job<packet[1];job++){
            const auto h=take(17),image=take(h[0]),args=take(h[1]);
            auto input=take(h[2]),expected=take(h[4]);
            const auto trace=take(h[15]),profile=take(h[16]);
            checkingPacket=true;activationTrace.clear();observed.assign(profile.size(),0);
            if(!profile.empty()){
                unsigned width=1;
                while(128*width<h[5])width*=2;
                observed.at(1)=width;
            }
            Words result(expected.size()+4,0xdecafbad);
            reset();loadImage(image,(image.at(1)>>16)&255);
            transfer(h[3],result,true);transfer(0,input,true);
            for(unsigned i=0;i<args.size();i++)wr(32+i,args[i]);
            wr(3,1);
            unsigned status=0;
            for(unsigned i=0;i<2000000 && !(status&2);i++)status=rd(4);
            check(status==26,"compute fault");
            transfer(h[3],result,false);
            check(events==h[5]&&rd(12)==h[5]&&rd(13)==h[6],"compute issue timing");
            check(rd(16)==h[7]&&rd(17)==h[8],"compute traffic");
            check(rd(49)==h[9]&&rd(50)==h[10]&&rd(51)==h[11],"FP timing");
            check(rd(52)==h[12]&&rd(53)==h[13]&&rd(54)==h[14],"mixed timing");
            for(unsigned i=0;i<result.size();i++){
                if(result[i]!=(i<expected.size()?expected[i]:0xdecafbad)){
                    std::fprintf(stderr,"mismatch job %u, word %u, result %08x\n",job,i,result[i]);
                    check(false,"compute result or guard");
                }
            }
            check(activationTrace==trace,"packed activation stream");
            check(observed==profile,"full-run profiler counters");
            checked+=unsigned(expected.size());
        }
        check(cursor==packet.size(),"unused fixture bytes");
        std::printf("PASS Verilator AXI, %u programs, %u words and exact cycle counters\n",packet[1],checked);
    }
    void matrix(FILE* log){
        Words input(8192,0),reference(16384);
        uint32_t state=13;
        for(unsigned i=0;i<32768;i++){
            state=state*1664525u+1013904223u;
            input[i/4]|=(state>>24)<<(8*(i%4));
        }
        for(unsigned r=0;r<128;r++)for(unsigned c=0;c<128;c++){
            int dot=0;
            for(unsigned k=0;k<128;k++)dot+=octet(input,128*r+k)*octet(input,16384+128*c+k);
            reference[128*r+c]=uint32_t(dot);
        }
        struct Row { const char *name; unsigned clocks[4]; };
        const Row tests[]={{"matmul",{13597,10297,10312,10327}},
                           {"stream",{12185,9534,9551,9374}},
                           {"panels",{12308,9425,9113,8802}}};
        const Row kernel={"panels",{12328,9486,9208,8799}};
        if(fox){
            for(unsigned waves=1;waves<=4;waves++){
                auto result=run(log,kernel.name,waves,input,32768,16384,kernel.clocks[waves-1],true);
                check(result==reference,"Fox matrix result");
            }
            return;
        }
        for(const auto& test:tests)for(unsigned waves=1;waves<=4;waves++){
            auto result=run(log,test.name,waves,input,32768,16384,test.clocks[waves-1],true);
            check(result==reference,"matrix result");
            std::printf("PASS %s x%u, %u clocks, %u read and %u write overlaps, all 16384 results\n",
                         test.name,waves,events,loadOverlap,storeOverlap);
        }
    }
    void digits(FILE* log){
        const Words examples=file("../generated/g7-examples.bin");
        const Words held=file("../experiments/digits/test.bin");
        check(examples.size()==672&&examples[0]==0x39465842&&examples[1]==10&&held.size()==32000,
              "digit fixture");
        const unsigned clocks[3][4]={{397,418,440,463},{620,593,615,638},{54955,44722,39193,37555}};
        const unsigned compiled[3][4]={{400,428,457,487},{622,602,631,661},{54709,44484,38553,36346}};
        const unsigned sizes[]={1,10,2000};
        for(unsigned k=0;k<3;k++)for(unsigned waves=1;waves<=4;waves++){
            unsigned n=sizes[k],correct=0;
            Words input(examples.begin(),examples.begin()+512);
            input[1]=n;
            for(unsigned j=0;j<16*n;j++)input.push_back(k==2?held[j]:examples[512+j]);
            auto result=run(log,"digits",waves,input,131072,12*n,(fox?compiled:clocks)[k][waves-1],false);
            for(unsigned i=0;i<n;i++){
                int hidden[24],best=0;
                for(unsigned r=0;r<24;r++){
                    int v=int32_t(input[448+r]);
                    for(unsigned j=0;j<64;j++)v+=octet(input,2048+i*64+j)*octet(input,16+r*64+j);
                    hidden[r]=std::min(127,std::max(0,(v+256)/512));
                    check(activations[i*24+r]==hidden[r],"hidden layer mismatch");
                }
                for(unsigned r=0;r<10;r++){
                    int score=int32_t(input[448+24+r]);
                    for(unsigned j=0;j<24;j++)score+=hidden[j]*octet(input,1552+r*24+j);
                    check(result[12*i+r]==uint32_t(score),"digit score mismatch");
                    if(score>int32_t(result[12*i+best]))best=int(r);
                }
                check(result[12*i+10]==unsigned(best),"prediction mismatch");
                check(result[12*i+11]>0&&result[12*i+11]<events,"invalid hardware timestamp");
                if(unsigned(best)==(k==2?i/200:i))correct++;
            }
            check(correct==(k==2?1984:n),"classifier agreement");
            std::printf("PASS %u images x%u, %u clocks, %u activations, %u scores, %u correct\n",
                        n,waves,events,n*24,n*10,correct);
        }
    }
#include "native_n75.h"
};
int main(int argc,char **argv){
    auto model=std::make_unique<Device>();
    if(argc==3&&std::string(argv[1])=="--npu"){
        model->npuReplay(argv[2]);model->t.final();return 0;
    }
    if(argc==3&&std::string(argv[1])=="--replay"){
        model->replay(argv[2]);model->t.final();return 0;
    }
    model->fox=argc>1&&std::string(argv[1])=="--fox";
    FILE* log=std::fopen(model->fox?"../generated/fox3-native.csv":"../generated/g7-native.csv","wb");
    check(log!=nullptr,"open timing table");
    std::fprintf(log,"program,size,waves,boot,input,run,output,total,cycles,issued,beats,reads,writes,wait,prefetch,overlap\n");
    model->matrix(log);
    model->digits(log);
    model->t.final();
    std::fclose(log);
    std::puts(model->fox?"PASS Verilator Fox Compute, 16 independent AXI executions with exact cycle and output checks":
              "PASS Verilator G7, 24 independent AXI executions with exact cycle and output checks");
}
