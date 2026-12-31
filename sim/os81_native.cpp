// Drive the physical dual input path independently of the JS pin driver.
// Reimplement both transfer phases, count real elapsed clocks, compare
// every tensor word directly and checkpoint in-flight work every 128 ticks.
#include "q8_driver.hpp"
#include <algorithm>

static void dual(DUT& t,std::istream& f,const Words& image){
    auto h=read(f,3);
    check(h[0]==0x32584642 && image.size()%32==0,"boot image");
    auto code=read(f,h[1]&65535);
    check(f.peek()==EOF,"end of BFX2");
    for(unsigned j=0;j<4;j++)t.tile_be[j]=0xffffffff;
    for(unsigned i=0;i<std::max(code.size()+2,image.size()/32);i++){
        t.cfg_valid=i<code.size()+2;
        if(t.cfg_valid){
            t.cfg_op=i==0?1:i==code.size()+1?3:2;
            t.cfg_data=i==0?h[1]:i==code.size()+1?0xb1660000|h[2]:code.at(i-1);
        }
        t.tile_wr=i<image.size()/32?255:0;
        if(t.tile_wr){
            t.tile_wa=i;
            for(unsigned j=0;j<32;j++)t.tile_data[j]=image.at(32*i+j);
        }
        low(t);
        check(!t.cfg_error && t.tile_wgrant==t.tile_wr,"dual load");
        high(t);
    }
    t.tile_wr=0;t.cfg_valid=0;
}
static Words wide(DUT& t,unsigned base,unsigned count){
    check(base%16==0 && count%4==0 && count,"tile read alignment");
    const unsigned start=base/16,end=start+count/4;
    Words result(count);
    for(unsigned row=start/8;row<=(end-1)/8+1;row++){
        unsigned mask=0;
        for(unsigned i=0;i<8;i++)if(8*row+i>=start && 8*row+i<end)mask|=1u<<i;
        t.tile_ra=row&2047;t.tile_rd=mask;
        low(t);
        check(t.tile_rgrant==mask,"read grants");
        if(row>start/8)for(unsigned i=0;i<32;i++){
            const unsigned index=32*(row-1)+i-4*start;
            if(index<count)result.at(index)=t.tile_value[i];
        }
        high(t);
    }
    return result;
}
static void replay(DUT& t,const std::string& path,const std::string& name){
    std::ifstream in(path+"/"+name+".bin",std::ios::binary);
    auto h=read(in,11);
    check(h[0]==0x81345142 && h[1]>=1 && h[1]<=4,"profile");
    const unsigned cores=h[1],team=(1u<<cores)-1;
    auto blocks=read(in,h[5]),counts=read(in,4*cores),input=read(in,h[6]);
    std::vector<std::pair<Word,Words>> expected;
    for(unsigned i=0;i<h[7];i++){
        auto spec=read(in,2);
        expected.emplace_back(spec[0],read(in,spec[1]));
    }
    reset(t);
    const auto start=now;
    // Boot modes 0 = dual port with publication mailbox, 1 = line,
    // 2 = dual port with a single timed receipt range.
    check(h[8]<=2,"boot mode");
    if(h[8]==1){program(t,in);upload(t,0,input);}
    else dual(t,in,input);
    t.keys=h[2];cmd(t,4,cores);
    Word hash=0x811c9dc5,samples=0,index=0;
    auto add=[&](Word v){hash=(hash^v)*16777619u;};
    auto match=[&](){
        check(blocks.at(index++)==hash,name+" sample "+std::to_string(samples));
    };
    for(unsigned clock=0;;clock++){
        low(t);healthy(t);
        if(t.done)break;
        check(clock<=h[3]+1030,"timeout");
        if(t.elapsed && t.halted!=team){
            add(t.elapsed);add(t.valid|(t.commit<<4)|(t.reg_we<<8)|(t.halted<<12)|(t.irq_take<<16)|(t.dot_issue<<20));
            add(t.access|(t.accepted<<4)|(t.ready<<8)|(t.l1_hit<<12)|(t.l2_hit<<16)|(t.pending<<20));
            for(unsigned i=0;i<cores;i++){
                add(t.pc[i]);
                if(t.valid>>i&1)add(t.insn[i]);
                if(t.reg_we>>i&1){add((t.reg_dst>>(4*i))&15);add(t.reg_data[i]);}
            }
            add(t.g7_busy|(t.npu_busy<<1)|(t.g7_mac<<2)|(t.npu_quant<<3)|(t.g7_pack<<4)|
                (t.rt_notify<<5)|(t.rt_poison<<6)|(t.rt_hold<<7)|(t.m76_busy<<8)|(Word(t.rt_published)<<16));
            add(t.g7_irq|(t.npu_irq<<1)|(t.m76_irq<<2)|(t.npu_events[1]&0x80000000u));
            if(t.npu_quant)for(unsigned i=0;i<8;i++)add(t.npu_hidden[i]);
            if(t.g7_pack)for(unsigned i=0;i<16;i++)add(t.g7_bytes[i]);
            if(t.device_write){add(t.reg_offset);add(t.reg_value);}
            if(!(++samples%128))match();
        }
        high(t);
    }
    if(samples%128)match();
    check(index==blocks.size() && samples+1==h[3] && t.elapsed==h[3] && t.halted==team,"execution");
    for(unsigned i=0;i<cores;i++)
        check(t.cycles[i]==counts[4*i]&&t.retired[i]==counts[4*i+1]&&
              t.stalls[i]==counts[4*i+2]&&t.redirects[i]==counts[4*i+3],"hart counters");
    check(!t.g7_busy&&!t.npu_busy&&!t.xbusy&&!t.m76_busy&&!t.g7_irq&&!t.npu_irq&&!t.m76_irq,"device idle");
    high(t);
    check(now-start+h[10]==h[4],"bootstrap and drain");
    unsigned words=0,segment=0;
    for(const auto& [addr,ref]:expected){
        if(h[8]==1)verify(download(t,addr,ref.size()),ref);
        else{
            verify(wide(t,addr,ref.size()),ref);
            if(++segment==((h[9]||h[8]==2)?1u:2u))check(now-start==h[4],"cold transaction");
        }
        words+=ref.size();
    }
    std::cout<<"PASS "<<name<<" "<<h[3]<<" clocks, "<<index<<" checkpoints, "
             <<words<<" words, status "<<h[9]<<std::endl;
}
int main(int argc,char** argv){
    check(argc==2 && std::endian::native==std::endian::little,"path or byte order");
    auto dut=std::make_unique<DUT>();
    std::string path=argv[1],name;
    std::ifstream jobs(path+"/jobs.txt");unsigned count=0;
    while(jobs>>name){replay(*dut,path,name);count++;}
    check(count>=7,"missing workloads");dut->final();
}
