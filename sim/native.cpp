// Verilator system test. Drives raw buttons, reset, clock and the output selector.
#include "Vbitfox_system.h"
#include <cstdio>
#include <cstdlib>
#include <cstdint>
#include <memory>
double sc_time_stamp(){return 0;}
static int scan,k,disp[3]={};
static void require(bool ok,const char *what){
    if(!ok){fprintf(stderr,"FAIL raster %d pixel %d: %s\n",scan,k,what);exit(1);}
}
static inline void decode(int channel,unsigned code,int value,bool de,int ctl){
    const int blank[]={0x354,0xab,0x154,0x2ab};
    if(!de){disp[channel]=0;require(code==blank[ctl],"TMDS blank");return;}
    unsigned q=(code^((code&512)?255:0))&255;
    unsigned data=(q^((q<<1)&255)^((code&256)?0:254));
    require(data==value,"TMDS payload");
    unsigned n=__builtin_popcount(data);
    bool xn=(n>4||(n==4&&!(data&1)));
    require((!(code&256))==xn,"TMDS transition minimization");
    int bal=(int)__builtin_popcount(q)-4;
    bool inv=(!disp[channel]||!bal)?xn:((disp[channel]>0)==(bal>0));
    require((code>>9)==inv,"TMDS inversion");
    disp[channel]+=(int)__builtin_popcount(code)*2-10;
    require(abs(disp[channel])<=8,"TMDS running disparity");
}
int main(){
    const int seq[]={0,4,0,1,4,0,4,8,2,4,0,8,2,4,2,0,8,2,4,0,1,8,2,4,0,2,8,2,2,4,4,2,4,2,4,8,2,4,0,4,8};
    const int total=sizeof(seq)/sizeof(seq[0]);
    auto top=std::make_unique<Vbitfox_system>();auto& t=*top;
    t.s_mem_awvalid=t.s_mem_wvalid=t.s_mem_arvalid=t.s_mem_bready=t.s_mem_rready=t.acc_valid=0;
    t.s_axi_awvalid=t.s_axi_wvalid=t.s_axi_arvalid=t.s_axi_bready=t.s_axi_rready=0;
    t.s_axi_awaddr=t.s_axi_araddr=t.s_axi_awprot=t.s_axi_arprot=t.s_axi_wdata=t.s_axi_wstrb=0;
    t.dev_present=t.dev_error=t.dev_ready=t.dev_rdata=0;
    t.raw=0;t.reset=1;t.gpu_select=0;t.v6_select=0;t.shared_art=0;
    for(int i=0;i<4;i++){t.clk=0;t.eval();t.clk=1;t.eval();}
    t.reset=0;
    int launches=0,outputs=0,due=-1,show=0,swaps=0,valid=0,commits=0,prevfire=-1,spacing=0;
    int reads=0,writes=0;
    int frame[2][640]={};
    int gvalid=0,gframes=0,peak=0;
    bool lastsel=false,lastfast=false;
    int vectors=0,vtime=0,vpeak=0,expected=0;
    int lastGroup=-1,renderStart=-1;
    int slowCycles=0,fastCycles=0;
    bool send=true;
    FILE* f=fopen("../generated/golden.csv","wb");
    FILE* raw=fopen("../generated/screen.bin","wb");
    FILE* gpu=fopen("../generated/gpu.bin","wb");
    require(f&&raw&&gpu,"open files");
    for(scan=0;scan<160&&outputs<total;scan++){
        int want=launches<total?seq[launches]:0;
        bool launched=false;
        const bool capture=scan==due;
        if(capture)fprintf(f,"%d,%d,%d,%d,%d,%d,%d,%d\n",seq[outputs],t.cart,t.cursor,t.settings,t.prefs,t.paused,t.auto_mode,t.front);
        int cnt=0;
        for(k=0;k<420000;k++){
            // Short pulses on all four lines must be rejected. Real presses
            // are released before sampling, so this also tests event retention.
            t.raw=(k<2000&&k%61<27)?15:(send&&k>=8000&&k<176000?want:0);
            t.gpu_select=((scan/3)&1);t.v6_select=(scan%3==2);
            t.clk=0;t.eval();
            require(!t.audio_valid&&!t.audio_pcm,"motor active outside race");
            require(t.gpu_active==(lastsel&&!lastfast)&&t.v6_active==lastfast,"renderer changed mid-frame");
            if(k==419999){lastsel=t.gpu_select;lastfast=t.v6_select;}
            require(t.rgb==(t.v6_active?t.v6_rgb:t.gpu_active?t.gpu_rgb:t.ppu_rgb),"output mux");
            require(t.v6_rgb==t.gpu_rgb,"V6 identity shader / V5 pixel mismatch");
            if(t.show&&t.cart!=3){
                renderStart=k;lastGroup=0;vtime=0;
                require(!t.shader_length,"unexpected shader");
            }
            if(t.v6_valid){
                require(renderStart>=0 && lastGroup<7680,"unexpected vector");
                vectors++;lastGroup++;
                if(lastGroup==7680){
                    vtime=k-renderStart;
                    if(vtime>vpeak)vpeak=vtime;
                    require(vtime>7680&&vtime<15000,"V6 frame cycle budget");
                    fastCycles+=vtime;
                }
            }
            if(t.gpu_valid&&gvalid%61440==61439){
                require(lastGroup==7680&&vtime>0&&t.v6_cycles==vtime&&t.v6_writes>0,"vector counters");
                int scalar=k-renderStart;
                require(scalar>10*vtime,"V6 minimum acceleration");
                slowCycles+=scalar;expected++;
                renderStart=-1;
            }
            if(t.gpu_valid)gvalid++;
            if(t.fifo_depth>peak)peak=t.fifo_depth;
            require(t.fifo_depth<=8,"FIFO overflow");
            if(t.show&&t.cart!=3)gframes++;
            bool trigger=t.fire,oldbank=t.front,active=t.de;
            int rgb=t.rgb,ctl=2*t.vs+t.hs;
            if(trigger){
                // Hold the texture selector from launch through the subsequent SHOW.
                t.shared_art=(launches==10||launches==20||launches==25);
                require(k==419999&&t.hit==want&&!t.level,"keys or launch time");
                if(prevfire>=0)require(scan-prevfire==spacing,"game cadence");
                prevfire=scan;spacing=(t.cart!=3&&(t.prefs&4))?4:2;
                if(launches<total){due=scan+2;launches++;launched=true;}
            }
            if(t.show)show++;
            if(t.commit)commits++;
            if(t.tx_valid){
                require(t.tx_owner==0 && !t.tx_resp && !t.tx_wait,"unexpected bus response");
                if(t.tx_write)writes++;else reads++;
            }
            if(t.valid)valid++;
            require(!(t.busy&&t.commit),"CPU advanced while PPU busy");
            t.clk=1;t.eval();
            decode(0,t.tmds_b,((rgb&31)<<3)|((rgb&31)>>2),active,ctl);
            decode(1,t.tmds_g,(((rgb>>5)&63)<<2)|((rgb>>9)&3),active,0);
            decode(2,t.tmds_r,((rgb>>11)<<3)|(rgb>>13),active,0);
            int x=k%800,y=k/800;
            require(!t.fault&&t.sx==x&&t.sy==y,"raster sequence or write fault");
            require(t.hs==!(x>=656&&x<752)&&t.vs==!(y>=490&&y<492),"sync");
            require(t.de==(x<640&&y<480),"DE");
            if(t.front!=oldbank){require(k==419999,"tear");swaps++;}
            if(x>=640||y<48||y>=432)require(!t.rgb,"letterbox/blank");
            if(t.de){
                frame[y&1][x]=t.rgb;
                if(x&1)require(t.rgb==frame[y&1][x-1],"horizontal 2x");
                if(y&1){
                    int even=frame[0][x];
                    require(t.rgb==even||t.rgb==((even>>1)&0x7bef),"vertical 2x");
                }
                if(capture){
                    fputc(t.ppu_rgb&255,raw);fputc(t.ppu_rgb>>8,raw);
                    fputc(t.gpu_rgb&255,gpu);fputc(t.gpu_rgb>>8,gpu);
                }
                cnt++;
            }
        }
        require(cnt==307200,"DE count");
        if(capture){
            fflush(f);
            if(outputs%5==0){printf("sample %d bank %d row %d prefs %d\n",outputs,t.cart,t.cursor,t.prefs);fflush(stdout);}
            outputs++;
        }
        send=launched;
    }
    fclose(f);fclose(raw);fclose(gpu);
    require(gframes>0&&gvalid==gframes*61440&&peak==8,"GPU stream or FIFO coverage");
    require(expected==gframes&&vectors==expected*7680,"V6 group count");
    printf("PASS SIMD8 %d groups, %d full raster samples match V5, max %d clocks, V5 %d / V6 %d clocks (%.3fx)\n",
        vectors,scan*420000,vpeak,slowCycles,fastCycles,(double)slowCycles/fastCycles);
    printf("PASS %d GPU renders, %d GPU words, FIFO peak %d, boundary-only selector\n",gframes,gvalid,peak);
    require(outputs==total&&valid==show*61440&&swaps==show,"transaction accounting");
    require(t.cart==3&&t.prefs==6&&!t.paused,"return or preferences");
    printf("PASS %d rasters, %d clocks, %d TMDS symbols, %d commits, %d SHOW, %d swaps, %d active words captured\n",
        scan,scan*420000,scan*1260000,commits,show,swaps,outputs*307200);
    require(reads==2653 && writes==1604,"unexpected game bus traffic");
    printf("PASS AXI-Lite baseline: %d reads, %d writes, no errors\n",reads,writes);
    // Separate real-host integration run after the launcher and five legacy games.
    // Commit the bypass during the first draw. The current frame must finish
    // the long program. The following frame must show the two Z-tested faces.
    t.reset=1;t.raw=0;t.gpu_select=0;t.v6_select=1;
    auto edge=[&](){t.clk=0;t.eval();t.clk=1;t.eval();};
    for(int i=0;i<4;i++)edge();
    t.reset=0;
    int extra=0;
    auto advance=[&](){
        edge();extra++;
        require(extra<4400000,"mesh watchdog");require(!t.fault,"mesh video fault");
    };
    auto write=[&](unsigned offset,unsigned value,int response=0){
        t.s_axi_awaddr=0x40003000u+offset;t.s_axi_wdata=value;t.s_axi_wstrb=15;
        t.s_axi_awvalid=t.s_axi_wvalid=t.s_axi_bready=1;
        for(int i=0;i<16;i++){
            t.clk=0;t.eval();
            bool aw=t.s_axi_awvalid&&t.s_axi_awready,wd=t.s_axi_wvalid&&t.s_axi_wready;
            bool ack=t.s_axi_bvalid;
            if(ack)require(t.s_axi_bresp==response,"host response");
            t.clk=1;t.eval();extra++;
            if(aw)t.s_axi_awvalid=0;
            if(wd)t.s_axi_wvalid=0;
            if(ack){t.s_axi_bready=0;return;}
        }
        require(false,"host timeout");
    };
    const unsigned mesh[]={0xc5e0ddc4,0x0020dd3c,0x6f003c00,0x0000fb88,
                           0x3be1dd3c,0xfe21ddc4,0x6f033c00,0x00003739};
    for(unsigned u:mesh){write(48,u);write(52,1);}
    write(56,0x880000cc);
    write(28,0x118007e0); // slot 7: MOV A #00FF00
    write(32,8);
    // The launcher's first update draws the menu before accepting A.
    while(extra<490000)advance();
    t.raw=4;
    while(extra<670000)advance();
    t.raw=0;
    while(!(t.show&&t.cart==0))advance();
    advance();
    write(32,0);
    write(56,0);write(52,2,2); // disabled for next frame, still busy now
    write(56,0x880000cc);
    for(int pass=0;pass<2;pass++){
        bool old=t.front;
        while(t.front==old)advance();
        require(t.v6_cycles==(pass?10756u:18436u)&&t.v6_writes==5911,"mesh counters");
        const int next=extra+420000;
        if(pass){
            // Queue 100 coincident large triangles. One render takes longer
            // than a raster. Earlier renderers must keep their old page.
            const unsigned large[]={0x0000b081,0x0000b07f,0x7f005500,0x0000f81f};
            write(56,0);write(52,2);
            for(int i=0;i<100;i++)for(unsigned word:large){write(48,word);write(52,1);}
            write(56,0x880000ff);
        }
        while(extra<next){
            advance();
            require(t.v6_active && t.rgb==t.v6_rgb,"V6 selection");
            if(!pass && t.sx<640 && t.sy>=48 && t.sy<432)
                require(t.rgb==0x07e0,"live shader changed before next SHOW");
            if(pass && t.sy==240 && t.sx==294)require(t.rgb==0x3739,"mesh left sample");
            if(pass && t.sy==240 && t.sx==346)require(t.rgb==0xfb88,"mesh right sample");
        }
    }
    printf("PASS AXI mesh upload, protected buffer, in-flight shader commit, 8-slot green frame and next-frame Z samples\n");
    bool displayed=t.front;
    while(!(t.show && t.cart==0))advance();
    while(extra%420000)advance();
    require(t.front==displayed && t.pending && t.busy,"partial present during heavy overdraw");
    for(int n=0;n<420000;n++){
        advance();
        if(n<419999)require(t.front==displayed,"page flip outside shared boundary");
    }
    require(t.front!=displayed && !t.pending && t.v6_cycles>420000,"deferred joint swap");
    while(t.sx!=320 || t.sy!=240)advance();
    require(t.rgb==0xf81f,"deferred mesh center");
    printf("PASS 100 overlapping triangles in %u clocks, held all pages through one missed boundary, joint swap and center sample\n",t.v6_cycles);
    // From power-on, navigate to the 6th tile via the physical switches.
    // The renderer selection pins stay low throughout the V6-only game.
    // Check the real front pages, rather than a tap on the geometry unit.
    t.reset=1;t.raw=0;t.v6_select=t.gpu_select=0;
    for(int i=0;i<4;i++)edge();
    t.reset=0;
    const int raceKeys[]={0,1,1,4,0,0,18,32,4,8};
    const int keyCount=sizeof(raceKeys)/sizeof(raceKeys[0]);
    int nextKey=0,frameDue=-1,raceShots=0,seenFrames=0,groupCount=0;
    bool pulse=true,menuBack=false,sawBoost=false,sawBrake=false;
    FILE* sound=fopen("../generated/motor.pcm","wb");
    require(sound!=nullptr,"motor capture");
    int nAudio=0,lastAudio=-1;
    const unsigned initialCycles[]={43851,43440,43220};
    for(scan=0;scan<28&&!menuBack;scan++){
        const bool grab=scan==frameDue;
        const int event=nextKey-1;
        const int want=nextKey<keyCount?raceKeys[nextKey]:0;
        bool fired=false;
        FILE* captureRace=nullptr;
        if(grab&&event>=3&&event<=5){
            char path[64];snprintf(path,sizeof(path),"../generated/race%d.bin",event-3);
            captureRace=fopen(path,"wb");
            require(captureRace!=nullptr,"race capture");
            require(t.v6_cycles==initialCycles[event-3],"race clock count");
        }
        if(grab&&event==8)require(t.paused,"race pause");
        if(grab&&event==9){
            require(t.cart==3&&!t.v6_active&&!t.gpu_active&&t.cursor==5,"race return to menu");
            menuBack=true;
        }
        int written=0;
        for(k=0;k<420000;k++){
            t.raw=(pulse&&k>=8000&&k<176000)?want:0;
            t.clk=0;t.eval();
            require(!t.fault,"race scanner or bus");
            if(t.fire){
                require(t.hit==want&&k==419999,"retained race buttons");
                if(nextKey<keyCount){nextKey++;frameDue=scan+2;fired=true;}
            }
            if(t.show&&t.cart==6)raceShots++;
            if(t.cart==6)require(!t.valid&&!t.gpu_valid,"narrow renderer should be idle");
            if(t.v6_valid)groupCount++;
            if(t.tx_valid&&t.cart==6&&t.tx_addr==0x40000000u&&!t.tx_write){
                if(t.tx_data==6)sawBoost=true;
                if(t.tx_data==8)sawBrake=true;
            }
            if(grab&&event>=3&&event<=8){
                require(t.v6_active&&!t.gpu_active&&t.rgb==t.v6_rgb,"race video route");
                require(!t.ppu_rgb&&!t.gpu_rgb,"race stale narrow output");
            }
            t.clk=1;t.eval();
            if(t.audio_valid){
                require(t.cart==6&&!t.paused&&t.v6_active&&!menuBack,"audio without racing video");
                const int at=scan*420000+k;
                if(lastAudio>=0)require(at-lastAudio==1050,"PCM cadence");
                lastAudio=at;
                if(nAudio<2400){fputc(t.audio_pcm&255,sound);fputc(t.audio_pcm>>8,sound);}
                nAudio++;
            }
            if(captureRace&&t.de){
                require(t.sx+640*t.sy==written,"race scan order");
                fputc(t.rgb&255,captureRace);fputc(t.rgb>>8,captureRace);
                written++;
            }
        }
        if(captureRace){
            fclose(captureRace);
            require(written==307200,"race active area");
            seenFrames++;
        }
        pulse=fired;
    }
    fclose(sound);
    // The pause key takes effect at the fire immediately following the
    // first displayed brake raster. 4 full updates and one half update.
    require(nAudio==3600,"audio start, pause or length");
    printf("PASS 24000 Hz engine sound, %d valid PCM samples, pause and menu silence\n",nAudio);
    require(menuBack&&sawBoost&&sawBrake&&seenFrames==3&&raceShots==5&&groupCount==5*7680,
        "race integration coverage");
    printf("PASS ROM 06 via debounced keys, 3 full race captures, %d V6 groups, pedals, pause, menu restoration\n",groupCount);
    // Load the shipped file via the board-facing AXI pins. Keep all display
    // and audio logic clocked. Compare with the same three frames selected
    // via buttons above. No internal memory or program select is forced.
    t.reset=1;t.raw=0;
    for(int i=0;i<4;i++)edge();
    t.reset=0;
    for(int i=0;i<270;i++)edge();
    auto read16=[&](FILE* src){
        int lo=fgetc(src),hi=fgetc(src);
        require(lo>=0 && hi>=0,"truncated data");
        return unsigned(lo)|(unsigned(hi)<<8);
    };
    FILE* image=fopen("../generated/ridge65.bfx","rb");
    require(image!=nullptr && read16(image)==0x4642 && read16(image)==0x3158,"BFX1 magic");
    unsigned header=read16(image);
    header|=read16(image)<<16;
    const unsigned crc=read16(image),words=header&8191;
    require((header>>13)==6 && words && words<=4096,"BFX1 entry, target and length");
    const unsigned program=0x1000; // write() offsets relative to GPU base
    write(program+4,header);
    for(unsigned i=0;i<words;i++)write(program+8,(i<<16)|read16(image));
    require(fgetc(image)==EOF,"BFX1 trailing data");
    fclose(image);
    write(program+12,0xb1650000|(crc^1u),2);
    write(program+12,0xb1650000|crc);
    write(program+20,2);
    FILE* audio=fopen("../generated/motor.pcm","rb");
    require(audio!=nullptr,"open audio reference");
    FILE* reference=nullptr;
    int matched=0,samples=0,shown=0,page=t.front;
    for(int i=0;i<420000*9 && (matched<921600 || samples<2400);i++){
        edge();
        require(!t.fault,"AXI cartridge video or CPU fault");
        if(t.front!=page){
            page=t.front;
            require(t.v6_active && t.cart==6 && !reference,"AXI cartridge page handoff");
            if(shown<3){
                char path[64];snprintf(path,sizeof(path),"../generated/race%d.bin",shown++);
                reference=fopen(path,"rb");
                require(reference!=nullptr,"open ROM frame");
            }
        }
        if(reference && t.de){
            require((matched%307200)==t.sx+640*t.sy,"AXI cartridge scan order");
            require(read16(reference)==t.rgb,"downloaded program differs from ROM video");
            if(++matched%307200==0){
                require(fgetc(reference)==EOF,"ROM frame size");
                fclose(reference);reference=nullptr;
            }
        }
        if(t.audio_valid && samples<2400){
            require(read16(audio)==(t.audio_pcm&65535u),"downloaded program differs from ROM PCM");
            samples++;
        }
    }
    fclose(audio);
    require(matched==921600 && samples==2400 && shown==3,"AXI cartridge comparison length");
    printf("PASS top-level BFX1 %u words CRC %04X, rejected bad commit, %d matching pixels and %d PCM samples\n",
        words,crc,matched,samples);
    t.final();
}
