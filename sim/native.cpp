// Verilator system test. Drives only the raw pad pins, reset and clock.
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
    const int seq[]={0,4,0,1,4,0,4,8,2,4,0,8,2,4,2,0,8,2,4,0,1,8,2,4,0,2,8,2,4,4,2,4,2,4,8,2,4,0,4,8};
    const int total=sizeof(seq)/sizeof(seq[0]);
    auto top=std::make_unique<Vbitfox_system>();auto& t=*top;
    t.raw=0;t.reset=1;
    for(int i=0;i<4;i++){t.clk=0;t.eval();t.clk=1;t.eval();}
    t.reset=0;
    int launches=0,outputs=0,due=-1,show=0,swaps=0,valid=0,commits=0,prevfire=-1,spacing=0;
    int frame[2][640]={};
    bool send=true;
    FILE* f=fopen("../generated/golden.csv","w");
    FILE* raw=fopen("../generated/screen.bin","wb");
    require(f&&raw,"open files");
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
            t.clk=0;t.eval();
            bool trigger=t.fire,oldbank=t.front,active=t.de;
            int rgb=t.rgb,ctl=2*t.vs+t.hs;
            if(trigger){
                require(k==419999&&t.hit==want&&!t.level,"keys or launch time");
                if(prevfire>=0)require(scan-prevfire==spacing,"game cadence");
                prevfire=scan;spacing=(t.cart!=3&&(t.prefs&4))?4:2;
                if(launches<total){due=scan+2;launches++;launched=true;}
            }
            if(t.show)show++;
            if(t.commit)commits++;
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
                    fputc(t.rgb&255,raw);fputc(t.rgb>>8,raw);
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
    fclose(f);fclose(raw);
    require(outputs==total&&valid==show*61440&&swaps==show,"transaction accounting");
    require(t.cart==3&&t.prefs==6&&!t.paused,"return or preferences");
    printf("PASS %d rasters, %d clocks, %d TMDS symbols, %d commits, %d SHOW, %d swaps, %d active words captured\n",
        scan,scan*420000,scan*1260000,commits,show,swaps,outputs*307200);
    t.final();
}
