#pragma once
// Shared Q8 bench driver. Only public device pins are accessible.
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
