// Exhaust the 24 input bits of the packed multiply on the public ports
// of the real array. No hierarchy or internal signals are used here.
#include "Vbf_n75_array.h"
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <memory>

double sc_time_stamp(){return 0;}

static int signedByte(unsigned v){
    return int(v&127)-int(v&128);
}
static int dot(const Vbf_n75_array& dut,unsigned column){
    const unsigned index=column*24/32,shift=column*24%32;
    unsigned word=dut.sums[index]>>shift;
    if(shift>8)word|=dut.sums[index+1]<<(32-shift);
    return int(word&0x7fffff)-int(word&0x800000);
}
static void check(bool valid,const char* reason,unsigned tag){
    if(!valid){
        std::fprintf(stderr,"FAIL N75 packed path, %s at tag %u\n",reason,tag);
        std::exit(1);
    }
}
int main(){
    std::unique_ptr<Vbf_n75_array> chip(new Vbf_n75_array);
    auto& t=*chip;
    const unsigned groups=1u<<22;
    auto edge=[&](){t.clk=0;t.eval();t.clk=1;t.eval();};
    t.first=1;t.last=1;
    for(unsigned pass=0;pass<2;pass++){
        t.live=0;t.fire=0;edge();
        t.live=1;
        unsigned received=0;
        for(unsigned i=0;i<groups+8;i++){
            t.fire=i<groups;t.tag=i;
            const unsigned x=(i>>14)&255;
            // Isolate one physical product. Repeat the complete sweep
            // across all eight K positions to stress the borrow count.
            const unsigned pos=(i^(i>>7))&7;
            t.left=pass?uint64_t(x)*0x0101010101010101ull:uint64_t(x)<<(8*pos);
            for(unsigned pair=0;pair<4;pair++){
                const unsigned id=4*i+pair;
                const unsigned lo=(id>>(pass?8:0))&255,hi=(id>>(pass?0:8))&255;
                for(unsigned half=0;half<2;half++){
                    t.right[4*pair+half]=lo*0x01010101u;
                    t.right[4*pair+half+2]=hi*0x01010101u;
                }
            }
            edge();
            check(bool(t.valid)==(i>=6&&i<groups+6),"latency",i);
            if(!t.valid)continue;
            check(t.dest==received,"destination",received);
            for(unsigned pair=0;pair<4;pair++){
                const unsigned id=4*received+pair;
                const int a=signedByte(id>>16);
                const int b=signedByte(id>>(pass?8:0)),c=signedByte(id>>(pass?0:8));
                const int count=pass?8:1;
                if(dot(t,pair*2)!=a*b*count||dot(t,pair*2+1)!=a*c*count){
                    std::fprintf(stderr,"Mismatch x=%d lo=%d hi=%d count=%d got %d / %d\n",
                                 a,b,c,count,dot(t,pair*2),dot(t,pair*2+1));
                    return 1;
                }
            }
            received++;
        }
        check(received==groups,"missing results",received);
        std::printf("PASS N75 all %u signed INT8 triples, %s, %u paired tiles\n",
                    received*4,pass?"eight active K positions":"one active K position",received);
    }
    t.final();
    return 0;
}
