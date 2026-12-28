// Shared V6 transfer observer. Include once per synthesized core.
static int DRIVER(u32 *s,int live,int update,u32 len){
    ENGINE.reset=ENGINE.we=0;ENGINE.start=1;CLOCK();ENGINE.start=0;
    u32 pixels=0;
    // A fully overdrawn mesh may legitimately span several video rasters.
    const u32 limit=(cpu.mesh_control>>31)?2000000:390000;
    while(pixels<61440){
        CLOCK();s[0]++;
        if(ENGINE.fault || s[0]>limit)return -21;
        if(ENGINE.issue){
            if(s[8]>=(last_cart==6?514:cpu.mesh_control>>31?257:128))return -22;
            if(live)clocks6[s[8]]=s[0];
            if(live&&last_cart==6){
                u32 at=s[8]*5;
                packets[at]=ENGINE.command;
                // The other operations have no defined operands.
                u32 tri=((ENGINE.command>>16)&15)==7;
                packets[at+1]=tri?ENGINE.xy0:0;packets[at+2]=tri?ENGINE.xy1:0;
                packets[at+3]=tri?ENGINE.xy2:0;packets[at+4]=tri?ENGINE.guard_bits:0;
            }
            s[8]++;
        }
        if(ENGINE.depth>s[9])s[9]=ENGINE.depth;
        if(ENGINE.phase==2)s[3]++;
        if(ENGINE.phase==1)s[4]++;
        if(ENGINE.phase==3)s[5]++;
        s[6]+=ENGINE.recycle;
        for(u32 n=ENGINE.kill;n;n&=n-1)s[14]++;
        for(u32 n=ENGINE.paint;n;n&=n-1)s[1]++;
        if(ENGINE.fetch){
            u32 p=s[7]++*8;
            if(p>=61440 || p!=320*ENGINE.fy+ENGINE.fx)return -23;
            unpack6(before+p,ENGINE.raw0,ENGINE.raw1,ENGINE.raw2,ENGINE.raw3);
            for(int i=0;i<8;i++)mask6[p+i]=(ENGINE.overlay>>i)&1;
        }
        if(ENGINE.valid){
            if(320*ENGINE.out_y+ENGINE.out_x!=pixels)return -24;
            if(pixels==0)s[13]=s[0];
            s[2]++;
            unpack6(preview+pixels,ENGINE.rgb0,ENGINE.rgb1,ENGINE.rgb2,ENGINE.rgb3);
            pixels+=8;
            if(live){
                third.wide=third.valid=1;third.wx=ENGINE.out_x;third.wy=ENGINE.out_y;
                third.rgb0=ENGINE.rgb0;third.rgb1=ENGINE.rgb1;third.rgb2=ENGINE.rgb2;third.rgb3=ENGINE.rgb3;
                third_tick();
            }
        }
    }
    if(s[7]!=7680 || s[2]!=7680 || s[6]!=(len>4?7680:0))return -25;
    CLOCK();
    if(ENGINE.busy || ENGINE.last_cycles!=s[0] || ENGINE.last_writes!=s[1])return -26;
    s[15]=(last_cart==6||cpu.mesh_control>>31)?ENGINE.triangles:0;
    if(live&&last_cart==6)data[18]=s[8];
    if(update){
        third.valid=0;
        cpu.v6_cycles=ENGINE.last_cycles;cpu.v6_writes=ENGINE.last_writes;
    }
    return 0;
}

#undef ENGINE
#undef DRIVER
#undef CLOCK
