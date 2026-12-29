// Included inside Device. Sample public RTL ports before each edge.
// Independent AXI address/data drivers and clocks, no state backdoors.
static constexpr uint32_t N75=0x40006400;
bool watchN75=false;
bool streamN75=false;
unsigned outputN75=0;
std::vector<unsigned char> linesN75;
// Pin-level scoreboard independent of both host progress calculations.
// Check P5 before collecting this edge's P1..P4 stores. Even the first
// request, including a blocked request, must follow a committed line.
void sampleN75Readback(){
    for(unsigned port=5;port>=1;--port){
        if(!(t.mem_req&(1u<<port)))continue;
        unsigned op=(t.mem_op>>(2*port))&3;
        bool grant=t.mem_take&(1u<<port);
        if(port!=5&&(!grant||op!=1))continue;
        unsigned word=(t.mem_addr[port/2]>>(16*(port%2)))&65535;
        unsigned i=word/4-outputN75/16;
        check(i<linesN75.size(),"N75 XMEM output bounds");
        if(port==5){
            check(!op&&linesN75[i]==1,"N75 premature or duplicate AXI read");
            if(grant)linesN75[i]=2;
        }else{
            check(!linesN75[i],"N75 duplicate XMEM store");
            linesN75[i]=1;
        }
    }
}
unsigned n75time=0,n75issues=0,n75reads=0,n75writes=0,n75end=0;
unsigned n75height=0,n75channels=0;
std::vector<int> n75values;
void sampleN75(){
    if(!(t.npu_events[1]&(1u<<23)))return;
    check(t.npu_events[0]==n75time++,"N75 clock gap");
    n75issues+=t.npu_events[1]>>31;
    const unsigned bus=t.npu_events[2],end=t.npu_events[3];
    const unsigned req=(bus>>12)&15,take=(bus>>16)&15;
    check(!(take&~req)&&((t.mem_take>>1)&15)==take,"N75 grant disagrees with XMEM");
    for(unsigned i=0;i<4;i++)if(take&(1u<<i)){
        if(bus&(1u<<28))n75writes++;else n75reads++;
    }
    if(end&(1u<<27))n75end=n75time;
    check(t.npu_quant==(end>>31),"N75 quantizer tag");
    if(t.npu_quant){
        unsigned first=end&8191,channel=((end>>13)&7)*8;
        check(!(first&3)&&channel<n75channels,"N75 activation address");
        for(unsigned i=0;i<32;i++){
            unsigned value=t.npu_hidden[i/4]>>(8*(i%4))&255;
            unsigned col=channel+i%8,row=first+i/8;
            if(row>=n75height||col>=n75channels){
                check(!value,"nonzero hidden padding");continue;
            }
            unsigned index=row*n75channels+col;
            check(n75values.at(index)==-1,"duplicate activation");
            n75values[index]=int(value);
        }
    }
}
void npuReplay(const std::string& path){
    const Words packet=file(path);
    check(packet.at(0)==0x4e373501&&packet.at(1)>=4,"N75 packet magic and count");
    size_t at=2;
    auto next=[&](){return packet.at(at++);};
    auto read=[&](unsigned reg){return access(N75+4*reg);};
    auto submit=[&](unsigned reg,unsigned value){access(N75+4*reg,true,value);};
    for(unsigned job=0;job<packet[1];job++){
        Words cfg(8),expected(15);
        for(auto& v:cfg)v=next();
        unsigned ins=next(),outs=next(),nbytes=next(),flags=next();
        const bool ticket=flags&1;
        streamN75=flags&2;
        for(auto& v:expected)v=next();
        const unsigned boot=next(),up=next(),runTime=next(),down=next();
        check(ins&&ins<=65536&&outs&&outs<=65536&&nbytes<=262144,"N75 packet bounds");
        Words input(ins),output(outs),gold(outs),quantBytes((nbytes+3)/4);
        for(auto& v:input)v=next();
        for(auto& v:gold)v=next();
        for(auto& v:quantBytes)v=next();
        reset();
        const unsigned rows=read(2)>>24;
        check(read(0)==packet[0]&&read(5)==1024&&rows==16,"N75 geometry");
        n75height=cfg[1]&65535;n75channels=cfg[2]>>16;
        check(nbytes==n75height*n75channels,"N75 activation count");
        n75values.assign(nbytes,-1);
        unsigned start=clock;
        submit(3,8);
        for(unsigned i=0;i<8;i++)submit(6+i,cfg[i]);
        check(clock-start==boot,"N75 config timing");
        Words poison(outs+4,0xdeadbeef);
        transfer(cfg[6],poison,true);
        start=clock;
        transfer(0,input,true);
        if(ticket)access(M+98304,true,0);
        check(clock-start==up,"N75 upload timing");
        n75time=n75issues=n75reads=n75writes=n75end=0;
        outputN75=cfg[6];linesN75.assign(outs/4,0);
        watchN75=true;
        start=clock;submit(3,1);
        unsigned state=0,atWord=0,downTime=0;
        const unsigned panels=((cfg[2]&65535)+15)/16;
        for(unsigned i=0;i<100000&&!(state&2);i++){
            state=read(4);
            if(!streamN75)continue;
            unsigned ready=outs;
            if(!(state&2)){
                unsigned lines=read(30);
                if(cfg[0]&1)ready=std::min(outs,lines*16);
                else{
                    // Count complete rows in the last panel of each block.
                    ready=0;
                    for(unsigned base=0;base<n75height;base+=rows){
                        const unsigned height=std::min(rows,n75height-base);
                        if(lines<=height*(panels-1))break;
                        ready+=16*panels*std::min(height,lines-height*(panels-1));
                        if(lines<height*panels)break;
                        lines-=height*panels;
                    }
                }
                if(ready<atWord+256)continue;
                unsigned tail=(cfg[6]/4+ready)%1024;
                if(ready>atWord+tail)ready-=tail;
            }
            check(ready>=atWord&&ready<=outs,"N75 prefix bounds");
            if(atWord==ready)continue;
            Words part(ready-atWord);
            const unsigned before=clock;
            transfer(cfg[6]+4*atWord,part,false);
            downTime+=clock-before;
            std::copy(part.begin(),part.end(),output.begin()+atWord);
            atWord=ready;
        }
        watchN75=false;
        check((state&0xffb)==0x3a,"N75 status");
        check(clock-start==runTime+downTime,"N75 combined timing");
        check(n75time==expected[0]&&n75end==n75time&&n75issues==expected[1],"N75 issue or end");
        check(n75reads==expected[3]&&n75writes==expected[4],"N75 line count");
        if(streamN75){
            check(atWord==outs&&downTime==down,"N75 streamed readback timing");
            for(auto line:linesN75)check(line==2,"N75 missing AXI read");
        }else{
            start=clock;
            transfer(cfg[6],output,false);
            check(clock-start==down,"N75 readback timing");
        }
        check(output==gold,"N75 exact outputs including timestamp");
        for(unsigned i=0;i<expected.size();i++)check(read(16+i)==expected[i],"N75 counter");
        for(unsigned i=0;i<nbytes;i++)
            check(n75values[i]==octet(quantBytes,i),"N75 activation value");
        Words guard(4);
        transfer(cfg[6]+4*outs,guard,false);
        for(unsigned i=0;i<4;i++)check(guard[i]==(ticket&&!i?0:0xdeadbeef),"N75 output overrun");
        submit(3,2);submit(3,16);check(!read(4),"N75 owner release");
        std::printf("PASS N75 pins job %u%s, %u clocks, %u hidden bytes and %u output words\n",
                    job,streamN75?" streamed":"",n75time,nbytes,outs);
    }
    check(at==packet.size(),"N75 trailing packet bytes");
    std::puts("PASS Verilator N75, AXI configuration, transfers, clocks, grants, counters, hidden layers and all XMEM outputs");
}
