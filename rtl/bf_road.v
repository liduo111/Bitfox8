// Layer compositor for Sunset Run. Q10 road coefficients and Q7 palm sampling.
// Pixel inputs on cycle t. Registered atlas reads and layer decisions at t+1.
module bf_palm #(parameter [2:0] SLOT=0)(
    input wire clk,input wire [4:0] phase,
    input wire [8:0] px, input wire [7:0] py,
    input wire signed [9:0] bend,player, output reg opaque
);
    reg [31:0] param_rom[0:255];
    reg mask[0:4607];
    initial begin
        $readmemh("trees.mem",param_rom);
        $readmemh("leaf.mem",mask);
    end
    wire [31:0] p=param_rom[{SLOT,phase}];
    // Precompute both depth-only factors. No per-pixel k*k path.
    reg [18:0] bend_lut[0:31];
    reg [17:0] steer_lut[0:31];
    integer t;
    initial for(t=0;t<32;t=t+1) begin
        bend_lut[t]=t*t*292;
        steer_lut[t]=t*5390;
    end
    wire signed [19:0] cb=$signed({1'b0,bend_lut[p[4:0]]});
    wire signed [18:0] cs=$signed({1'b0,steer_lut[p[4:0]]});
    wire signed [27:0] offset=bend*cb-player*cs+28'sd524288;
    wire signed [10:0] origin=11'sd160+$signed(offset[27:20]);
    wire signed [10:0] scale=$signed({1'b0,p[14:5]});
    reg signed [10:0] dx,dy;
    reg signed [21:0] u,v;
    always @* begin
        dx=$signed({1'b0,px})-origin;
        if(dx<0) dx=-dx;
        dx=dx-$signed({1'b0,p[23:15]});
        dy=$signed({1'b0,p[31:24]})-$signed({1'b0,py});
        u=22'sd28+((dx*scale+22'sd64)>>>7);
        v=22'sd54-((dy*scale+22'sd64)>>>7);
    end
    wire inside_mask=(u>=0 && u<64 && v>=0 && v<72);
    wire [12:0] maddr=inside_mask?{v[6:0],u[5:0]}:13'd0;
    reg ok;
    reg tex;
    always @(posedge clk) begin
        tex<=mask[maddr];
        ok<=inside_mask;
    end
    always @* opaque=ok&&tex;
endmodule

module bf_road(
    input wire clk,input wire [8:0] px,input wire [7:0] py,
    input wire [7:0] timepos,car,depth,lane,flash,steer,curve,danger,
    output reg [15:0] color
);
    reg [31:0] profile[0:255],sky[0:255],gems[0:255],asphalt[0:255];
    reg [17:0] coeff[0:255];
    reg [15:0] city[0:46079],sprite[0:11519];
    initial begin
        $readmemh("city.mem",city);
        $readmemh("sports.mem",sprite);
        $readmemh("road.mem",profile);
        $readmemh("curve.mem",coeff);
        $readmemh("asphalt.mem",asphalt);
        $readmemh("gem.mem",gems);
        $readmemh("sky.mem",sky);
    end
    wire signed [9:0] bend=$signed({2'b00,curve})-10'sd128;
    wire signed [9:0] player=$signed({2'b00,car})-10'sd128;
    wire [7:0] tree_bits;
    genvar n;
    generate for(n=0;n<8;n=n+1) begin:tree
        bf_palm #(.SLOT(n[2:0])) p(clk,timepos[6:2],px,py,bend,player,tree_bits[n]);
    end endgenerate
    wire [31:0] row=profile[py],suncol=sky[py],gem=gems[depth],pave=asphalt[py];
    wire [17:0] ab=coeff[py];
    integer x,y,w,edge_w,sw,dash,mark,tile,mid,dist_x,road_x;
    reg signed [9:0] sdx,sdy;
    reg signed [20:0] radius2;
    integer gem_x,gem_y,gem_s,gd_x,gd_y,du,dv,view_x,car_x,car_u,car_v,car_base;
    reg [15:0] ground,road_front,object_front;
    reg [15:0] bg_addr;
    reg [13:0] car_addr;
    reg car_hit,shine;
    function integer mag(input integer q);
        begin mag=q<0?-q:q;end
    endfunction
    always @* begin
        x=px; y=py;
        // Horizontal scroll of the skyline. The lower water plane does not scroll.
        view_x=x-((bend*23+128)>>>8);
        if(view_x<0)view_x=view_x+320;
        if(view_x>=320)view_x=view_x-320;
        bg_addr=(y<144)?(y*320+((y<94)?view_x:x)):0;
        sdx=x-177-((bend*25+128)>>>8);sdy=y-62;
        ground=suncol[31:16];
        radius2=sdx*sdx+sdy*sdy;
        if(radius2<=1024 && suncol[15:0]!=0)begin
            ground=suncol[15:0];
            if(y<53)bg_addr=0;
        end
        if(y>=144)ground=16'h1086;
        // Scanline surface. Coefficients are small tables, not rendered pixels.
        w=row[31:24];edge_w=row[23:20];sw=row[19:17];dash=row[11:6];mark=w-row[5:0];
        tile=row[16:12]+timepos[7:1];
        mid=160+((bend*$signed({1'b0,ab[17:8]})-player*$signed({1'b0,ab[7:0]})+512)>>>10);
        road_x=x-mid;
        dist_x=mag(road_x);
        road_front=0;
        if(y>=94)begin
            if(road_x>=-w && road_x<w) road_front=tile[3]?pave[15:0]:pave[31:16];
            if(mag(dist_x-w)<=(edge_w>>1)) road_front=tile[3]?16'hff17:16'hfa0c;
            if(mag(dist_x-((w*289+128)>>>8))<=(sw>>1))road_front=16'he9cc;
            if((road_x>=mark && road_x<mark+sw)||(road_x>=-mark && road_x<-mark+sw))road_front=16'hfe93;
            if(dist_x==((w*220+128)>>>8))road_front=16'hd20f;
            if(tile[4:0]<17 && ((road_x>=dash&&road_x<dash+sw)||(road_x>=-dash&&road_x<-dash+sw)))road_front=16'hedf6;
        end
        gem_x=160+((bend*$signed({1'b0,gem[10:4]})-player*$signed({1'b0,gem[3:0]})*4+
             ($signed({1'b0,lane})-128)*$signed({1'b0,gem[19:11]})+128)>>>8);
        gem_y=gem[31:24];gem_s=gem[23:20];
        gd_x=x-gem_x;gd_y=y-gem_y;
        du=mag(gd_x);dv=mag(gd_y);
        object_front=0;
        if(depth>24) begin
            if(du*5+dv*4 <= gem_s*4+2)begin
                object_front=16'hdfff;
                if(du*5+dv*4 < gem_s*4-4)
                    object_front=gd_y>0?(gd_x>=0?16'h2339:16'h0e3b):(gd_x>=0?16'h255c:16'h67fe);
                if(danger!=0)begin
                    object_front=(gd_y>0)?16'hd885:16'hfa07;
                    if(mag(du-dv)<=1)object_front=16'hff56;
                end
            end
        end
        car_x=160+((player*223+128)>>>8);
        car_u=x-car_x+40;car_v=y-137;
        car_base=steer[7]?0:((steer==0)?3840:7680);
        car_hit=(car_u>=0 && car_u<80 && car_v>=0 && car_v<48);
        car_addr=car_hit?(car_base+car_v*80+car_u):0;
        shine=0;
        if(flash!=0)begin
            du=mag(x-car_x); dv=mag(y-145+((11-flash)*2));
            shine=mag(du+dv-(10+(11-flash)*4))<=1 && (du[2:0]<2 || dv[2:0]<2);
        end
    end
    reg [15:0] bg_tex,car_tex,back_q,road_q,object_q;
    reg show_car,shine_q;
    always @(posedge clk) begin
        bg_tex<=city[bg_addr]; car_tex<=sprite[car_addr];
        back_q<=ground; road_q<=road_front; object_q<=object_front;
        show_car<=car_hit; shine_q<=shine;
    end
    always @* begin
        color=bg_tex!=0?bg_tex:back_q;
        if(road_q!=0)color=road_q;
        if(|tree_bits)color=16'h1066;
        if(object_q!=0)color=object_q;
        if(show_car && car_tex!=0)color=car_tex;
        if(shine_q)color=16'h7fff;
    end
endmodule
