// Eight RGB565 fragments per group. Private work RAM stores only opaque
// foreground writes. CLEAR / IMAGE replaces the background descriptor and
// invalidates 64 foreground pixels per clock. PRESENT resolves both layers.
module bf_raster8 #(parameter COURSE_ONLY=0)(
    input wire clk,reset,issue,input wire [3:0] opcode,input wire [15:0] arg,
    input wire [17:0] a,b,c,output wire ready,busy,output reg fault,
    output wire [7:0] paint,output wire [1:0] phase,
    input wire accept,output reg valid,output reg [8:0] ox,output reg [7:0] oy,
    output wire [127:0] colors,output reg [7:0] overlay,
    input wire [7:0] base_z,input wire [31:0] dzdx,dzdy,
    input wire disable_z,show_depth,output wire [7:0] kill,
    input wire [11:0] guard_bits
);
    localparam PRESENT=0,CLEAR=1,IMAGE=2,RECT=3,LINE=4,TRI=5,SPRITE=6,ZTRI=7;
    // The optional course-only build accepts CLEAR, IMAGE, ZTRI, PRESENT.
    wire sprite_cmd=!COURSE_ONLY && opcode==SPRITE;
    wire triangle=COURSE_ONLY || opcode==TRI || opcode==ZTRI;
    reg [31:0] z,row_z,zx,zy;
    reg no_test,depth_view;
    localparam IDLE=0,INVALIDATE=1,DRAW=2,RESOLVE=3;
    reg [1:0] state;
    reg [3:0] op;
    reg [15:0] ink,background;
    reg has_image,initialized;
    reg [9:0] x,y,left,right,bottom;
    reg [8:0] x0,y0,x1,y1;
    reg [9:0] sweep;
    // Z triangles can straddle an edge of the display. Only clamp the
    // bounding box. Edge functions and depth still use original vertices.
    wire [11:0] ex=opcode==ZTRI?guard_bits:12'd0;
    wire signed [10:0] vx0={ex[1:0],a[8:0]},vy0={ex[3:2],a[17:9]},
                       vx1={ex[5:4],b[8:0]},vy1={ex[7:6],b[17:9]},
                       vx2={ex[9:8],c[8:0]},vy2={ex[11:10],c[17:9]};
    function [8:0] bound(input signed [10:0] p);
        begin bound=p<0?0:p>511?511:p[8:0];end
    endfunction
    wire [8:0] ax=bound(vx0),ay=bound(vy0),bx=bound(vx1),by=bound(vy1),cx=bound(vx2),cy=bound(vy2);
    assign phase=state;
    assign busy=state!=IDLE || valid;
    assign ready=!busy && !reset;
    wire fetch=state==RESOLVE && (!valid || accept);
    function [8:0] lo(input [8:0] p,q);
        begin lo=p<q?p:q;end
    endfunction
    function [8:0] hi(input [8:0] p,q);
        begin hi=p>q?p:q;end
    endfunction
    wire [9:0] width=arg[9]?128:arg[8]?64:32;
    wire [9:0] minx=sprite_cmd?ax:triangle?lo(lo(ax,bx),cx):lo(ax,bx);
    wire [9:0] miny=sprite_cmd?ay:triangle?lo(lo(ay,by),cy):lo(ay,by);
    wire [9:0] maxx=sprite_cmd?ax+width-1:triangle?hi(hi(ax,bx),cx):hi(ax,bx);
    wire [9:0] maxy=sprite_cmd?ay+(width>>1)-1:triangle?hi(hi(ay,by),cy):hi(ay,by);
    wire [9:0] alignx={minx[9:3],3'd0};

    // Signed affine reciprocal depth. Two's-complement wrap in setup is
    // safe because only the final low 32 bits are used, with saturation
    // applied at the covered sample. Set up from the aligned group origin.
    wire [31:0] origin={16'd0,base_z,8'd0}+dzdx*({22'd0,alignx}-{{21{vx0[10]}},vx0})+
        dzdy*({22'd0,miny}-{{21{vy0[10]}},vy0});

    // Bresenham uses a single covered lane, except horizontal spans.
    reg signed [12:0] err,dx,dy;
    wire signed [12:0] twice=err+err;
    wire movex=twice>=-dy,movey=twice<=dx;
    wire [9:0] adx=hi(ax,bx)-lo(ax,bx),ady=hi(ay,by)-lo(ay,by);

    // Compute edge functions once at setup. Raster steps use differences.
    function [23:0] delta(input signed [10:0] u,v);
        begin delta={{13{u[10]}},u}-{{13{v[10]}},v};end
    endfunction
    function [23:0] edgefn(input signed [10:0] u,v,s,t,input [9:0] i,j);
        reg signed [11:0] ux,uy,vx,vy;
        begin
            ux=s-u;
            uy=t-v;
            vx=$signed({1'b0,i})-u;
            vy=$signed({1'b0,j})-v;
            edgefn=ux*vy-uy*vx;
        end
    endfunction
    reg [23:0] e0,e1,e2,sx0,sx1,sx2,sy0,sy1,sy2,row0,row1,row2;
    wire [23:0] f0=edgefn(vx0,vy0,vx1,vy1,alignx,miny),
                f1=edgefn(vx1,vy1,vx2,vy2,alignx,miny),
                f2=edgefn(vx2,vy2,vx0,vy0,alignx,miny);

    // 8 mask banks x 960 entries x 8 foreground bits. One read-modify-write
    // per group. Each color lane has its own single-write surface RAM.
    wire visible=x<320 && y<192;
    wire [12:0] slot=visible ? y*13'd40+x[8:3] : 0;
    wire [7:0] masks[0:7];
    wire [7:0] covered=slot[2:0]==0?masks[0]:slot[2:0]==1?masks[1]:
        slot[2:0]==2?masks[2]:slot[2:0]==3?masks[3]:slot[2:0]==4?masks[4]:
        slot[2:0]==5?masks[5]:slot[2:0]==6?masks[6]:masks[7];
    wire clearing=state==INVALIDATE;
    wire [9:0] mask_addr=clearing?sweep:slot[12:3];

    // Five compact backgrounds, three full-size backgrounds, then the
    // studio at 32640, then a 512 x 128 scrolling panorama at 34560.
    reg [31:0] t0[0:42751],t1[0:42751],t2[0:42751],t3[0:42751];
    initial begin
        $readmemh("tex6_0.mem",t0);$readmemh("tex6_1.mem",t1);
        $readmemh("tex6_2.mem",t2);$readmemh("tex6_3.mem",t3);
    end
    wire small_tex=background<5 || background==8;
    wire [15:0] texaddr=small_tex ? (background==8 ? 16'd32640 : background[2:0]*16'd1920)+y[7:1]*16'd20+x[8:4] :
        (background==5?15'd9600:background==6?15'd17280:15'd24960)+slot;
    // Bank pairs form a 16-pixel window. Select any 8 consecutive
    // samples, including across an unaligned camera pan.
    wire skyline=background[7:0]==9;
    wire [8:0] pan_x=x[8:0]+{1'b0,background[15:8]};
    wire [6:0] pan_y=y>127?7'd127:y[6:0];
    wire [15:0] bank=skyline?16'd34560+{pan_y,pan_x[8:3]}:texaddr;
    wire [15:0] neighbor=16'd34560+{pan_y,pan_x[8:3]+6'd1};
    reg [31:0] q0,q1,q2,q3,r0,r1,r2,r3;
    reg [2:0] pan_sub;
    wire [127:0] texels={q3,q2,q1,q0};
    always @(posedge clk)if(fetch)begin
        q0<=t0[bank];q1<=t1[bank];q2<=t2[bank];q3<=t3[bank];
        if(skyline)begin
            r0<=t0[neighbor];r1<=t1[neighbor];r2<=t2[neighbor];r3<=t3[neighbor];
            pan_sub<=pan_x[2:0];
        end
        ox<=x[8:0];oy<=y[7:0];overlay<=covered;
    end
    // Compute the next group while the current one retires. The setup
    // cycle primes synchronous Z and sprite reads. The last group of a row
    // wraps to the next row's aligned left edge. Back-to-back triangles
    // have an issue edge between them, including when their first slot and
    // the preceding triangle's final slot happen to coincide.
    wire opening=state==IDLE && issue && ready && minx<320 && miny<192;
    wire last_x=x+7>=right;
    wire advancing=state==DRAW && !(last_x && y==bottom);
    wire [9:0] next_x=opening ? alignx : last_x ? {left[9:3],3'd0} : x+10'd8;
    wire [9:0] next_y=opening ? miny : last_x ? y+10'd1 : y;
    wire [12:0] next_slot=next_y[7:0]*13'd40+next_x[8:3];
    wire load_z=(opening && opcode==ZTRI) || (advancing && op==ZTRI);
    wire load_sprite=!COURSE_ONLY && ((opening && sprite_cmd) || (advancing && op==SPRITE));

    // A group samples at most eight consecutive source texels. Fetch two
    // neighboring packed rows from four 32-bit dual-read ROMs. Replication,
    // X mirroring and edge masking take place after the synchronous read.
    wire [15:0] desc=opening?arg:ink;
    wire [4:0] su=(next_x-(opening?ax:x0))>>desc[9:8];
    wire [3:0] sv=(next_y-(opening?ay:y0))>>desc[9:8];
    wire [8:0] strip={desc[4:0],(desc[11]?~sv:sv)};
    wire [1:0] first=desc[10]?~su[4:3]:su[4:3];
    wire [1:0] second=first+(desc[10]?2'd3:2'd1);
    wire [10:0] sa={strip,first},sb={strip,second};
    reg [1:0] tile;
    reg [31:0] sprite0[0:2047],sprite1[0:2047],sprite2[0:2047],sprite3[0:2047];
    reg [31:0] a0,a1,a2,a3,b0,b1,b2,b3;
    initial begin
        $readmemh("spr6_0.mem",sprite0);$readmemh("spr6_1.mem",sprite1);
        $readmemh("spr6_2.mem",sprite2);$readmemh("spr6_3.mem",sprite3);
    end
    always @(posedge clk)if(load_sprite)begin
        tile<=first;
        a0<=sprite0[sa];a1<=sprite1[sa];a2<=sprite2[sa];a3<=sprite3[sa];
        b0<=sprite0[sb];b1<=sprite1[sb];b2<=sprite2[sb];b3<=sprite3[sb];
    end
    function [15:0] sample8(input [2:0] offset,input [31:0] p,q,r,s);
        begin
            case(offset)
                0:sample8=p[15:0];1:sample8=p[31:16];
                2:sample8=q[15:0];3:sample8=q[31:16];
                4:sample8=r[15:0];5:sample8=r[31:16];
                6:sample8=s[15:0];default:sample8=s[31:16];
            endcase
        end
    endfunction
    genvar n;
    generate for(n=0;n<8;n=n+1)begin: lane
        reg [7:0] flags[0:959];
        (* ram_style="block" *) reg [15:0] surface[0:7679];
        reg [15:0] foreground;
        (* ram_style="block" *) reg [15:0] zbuffer[0:7679];
        reg [15:0] stored_z;
        always @(posedge clk)if(load_z)stored_z<=zbuffer[next_slot];
        wire [31:0] z_full=z+zx*n;
        wire [15:0] z_sample=z_full[31]?16'd0:z_full>65535?16'hffff:z_full[15:0];
        wire [15:0] z_color={z_sample[15:11],z_sample[15:10],z_sample[15:11]};
        wire [9:0] ix={x[9:3],3'd0}+n;
        wire [23:0] h0=e0+sx0*n,h1=e1+sx1*n,h2=e2+sx2*n;
        wire inside_tri=((!h0[23]&&!h1[23]&&!h2[23]) ||
            ((h0[23]||h0==0)&&(h1[23]||h1==0)&&(h2[23]||h2==0))) &&
            (h0!=0||h1!=0||h2!=0);
        wire [4:0] u=(ix-x0)>>ink[9:8];
        wire [4:0] sample_u=ink[10]?~u:u;
        wire [15:0] sprite=sample_u[4:3]==tile ?
            sample8(sample_u[2:0],a0,a1,a2,a3):sample8(sample_u[2:0],b0,b1,b2,b3);
        wire in_span=ix>=left && ix<=right;
        wire eligible=state==DRAW && visible && !reset &&
            (COURSE_ONLY ? (in_span && inside_tri) : (op==LINE?ix==x:in_span && ((op!=TRI && op!=ZTRI) || inside_tri) && (op!=SPRITE || sprite!=0)));
        assign kill[n]=eligible && op==ZTRI && !no_test && covered[n] && z_sample<stored_z;
        assign paint[n]=eligible && !kill[n];
        assign masks[n]=flags[mask_addr];
        always @(posedge clk)begin
            if(!reset && (clearing || (slot[2:0]==n && |paint)))
                flags[mask_addr]<=clearing ? 8'd0 : masks[n] | paint;
            if(paint[n])surface[slot]<=!COURSE_ONLY&&op==SPRITE?sprite:(op==ZTRI&&depth_view?z_color:ink);
            if(paint[n]&&op==ZTRI)zbuffer[slot]<=z_sample;
            if(fetch)foreground<=surface[slot];
        end
        wire [15:0] low_res=ox[3]?texels[64+(n/2)*16+:16]:texels[(n/2)*16+:16];
        function [15:0] pan_sample(input [2:0] shift,input [255:0] row);
            begin
                case(shift)
                    0:pan_sample=row[n*16+:16];1:pan_sample=row[(n+1)*16+:16];
                    2:pan_sample=row[(n+2)*16+:16];3:pan_sample=row[(n+3)*16+:16];
                    4:pan_sample=row[(n+4)*16+:16];5:pan_sample=row[(n+5)*16+:16];
                    6:pan_sample=row[(n+6)*16+:16];default:pan_sample=row[(n+7)*16+:16];
                endcase
            end
        endfunction
        wire [15:0] image=skyline?pan_sample(pan_sub,{r3,r2,r1,r0,texels}):small_tex ? low_res : texels[n*16+:16];
        assign colors[n*16+:16]=overlay[n]?foreground:(has_image?image:background);
    end endgenerate

    always @(posedge clk)begin
        if(reset)begin
            state<=IDLE;fault<=0;valid<=0;initialized<=0;x<=0;y<=0;sweep<=0;
            background<=0;has_image<=0;
        end else begin
            if(!valid || accept)valid<=fetch;
            case(state)
                IDLE:if(issue&&ready)begin
                    op<=opcode;ink<=arg;
                    x0<=ax;y0<=ay;x1<=bx;y1<=by;
                    x<=alignx;y<=miny;left<=minx;
                    right<=maxx>319?319:maxx;bottom<=maxy>191?191:maxy;
                    if(!initialized && opcode!=CLEAR && opcode!=IMAGE)fault<=1;
                    case(opcode)
                        PRESENT:begin state<=RESOLVE;initialized<=0;x<=0;y<=0;end
                        CLEAR,IMAGE:begin
                            has_image<=opcode==IMAGE;background<=arg;
                            sweep<=0;state<=INVALIDATE;initialized<=1;
                            if(opcode==IMAGE && arg>8 && !(arg[7:0]==9 && arg[15:8]<=192))fault<=1;
                        end
                        RECT,TRI,SPRITE,ZTRI:begin
                            if(minx<320 && miny<192)state<=DRAW;
                            if(sprite_cmd && arg[9:8]==3)fault<=1;
                            if(triangle)begin
                                z<=origin;row_z<=origin;zx<=dzdx;zy<=dzdy;
                                no_test<=disable_z;depth_view<=show_depth;
                                e0<=f0;e1<=f1;e2<=f2;row0<=f0;row1<=f1;row2<=f2;
                                sx0<=delta(vy0,vy1);sx1<=delta(vy1,vy2);sx2<=delta(vy2,vy0);
                                sy0<=delta(vx1,vx0);sy1<=delta(vx2,vx1);sy2<=delta(vx0,vx2);
                            end
                        end
                        LINE:begin
                            if(ay==by)begin
                                op<=RECT;
                                if(minx<320 && miny<192)state<=DRAW;
                            end else begin
                                state<=DRAW;x<=ax;y<=ay;dx<=adx;dy<=ady;
                                err<=$signed({1'b0,adx})-$signed({1'b0,ady});
                            end
                        end
                        default:fault<=1;
                    endcase
                end
                INVALIDATE:if(sweep==959)state<=IDLE;else sweep<=sweep+1'b1;
                DRAW:if(!COURSE_ONLY && op==LINE)begin
                    if(x==x1&&y==y1)state<=IDLE;
                    else begin
                        if(movex)x<=x<x1?x+1'b1:x-1'b1;
                        if(movey)y<=y<y1?y+1'b1:y-1'b1;
                        err<=err-(movex?dy:13'sd0)+(movey?dx:13'sd0);
                    end
                end else if(x+7>=right)begin
                    x<={left[9:3],3'd0};
                    if(y==bottom)state<=IDLE;else y<=y+1'b1;
                    if(COURSE_ONLY || op==TRI || op==ZTRI)begin
                        z<=row_z+zy;row_z<=row_z+zy;
                        e0<=row0+sy0;e1<=row1+sy1;e2<=row2+sy2;
                        row0<=row0+sy0;row1<=row1+sy1;row2<=row2+sy2;
                    end
                end else begin
                    x<=x+10'd8;
                    if(COURSE_ONLY || op==TRI || op==ZTRI)begin
                        z<=z+(zx<<3);
                        e0<=e0+(sx0<<3);e1<=e1+(sx1<<3);e2<=e2+(sx2<<3);
                    end
                end
                RESOLVE:if(fetch)begin
                    if(x==312)begin
                        x<=0;
                        if(y==191)begin y<=0;state<=IDLE;end else y<=y+1'b1;
                    end else x<=x+10'd8;
                end
                default:state<=IDLE;
            endcase
        end
    end
endmodule
