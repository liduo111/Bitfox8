// Eight RGB565 fragments per group. Private work RAM stores only opaque
// foreground writes. CLEAR / IMAGE replaces the background descriptor and
// invalidates 64 foreground pixels per clock. PRESENT resolves both layers.
module bf_raster8(
    input wire clk,reset,issue,input wire [3:0] opcode,input wire [15:0] arg,
    input wire [17:0] a,b,c,output wire ready,busy,output reg fault,
    output wire [7:0] paint,output wire [1:0] phase,
    input wire accept,output reg valid,output reg [8:0] ox,output reg [7:0] oy,
    output wire [127:0] colors,output reg [7:0] overlay
);
    localparam PRESENT=0,CLEAR=1,IMAGE=2,RECT=3,LINE=4,TRI=5,SPRITE=6;
    localparam IDLE=0,INVALIDATE=1,DRAW=2,RESOLVE=3;
    reg [1:0] state;
    reg [3:0] op;
    reg [15:0] ink,background;
    reg has_image,initialized;
    reg [9:0] x,y,left,right,bottom;
    reg [8:0] x0,y0,x1,y1;
    reg [9:0] sweep;
    wire [8:0] ax=a[8:0],ay=a[17:9],bx=b[8:0],by=b[17:9],cx=c[8:0],cy=c[17:9];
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
    wire [9:0] minx=opcode==SPRITE?ax:opcode==TRI?lo(lo(ax,bx),cx):lo(ax,bx);
    wire [9:0] miny=opcode==SPRITE?ay:opcode==TRI?lo(lo(ay,by),cy):lo(ay,by);
    wire [9:0] maxx=opcode==SPRITE?ax+width-1:opcode==TRI?hi(hi(ax,bx),cx):hi(ax,bx);
    wire [9:0] maxy=opcode==SPRITE?ay+(width>>1)-1:opcode==TRI?hi(hi(ay,by),cy):hi(ay,by);
    wire [9:0] alignx={minx[9:3],3'd0};

    // Bresenham uses a single covered lane, except horizontal spans.
    reg signed [12:0] err,dx,dy;
    wire signed [12:0] twice=err+err;
    wire movex=twice>=-dy,movey=twice<=dx;
    wire [9:0] adx=hi(ax,bx)-lo(ax,bx),ady=hi(ay,by)-lo(ay,by);

    // Compute edge functions once at setup. Raster steps use differences.
    function [23:0] delta(input [8:0] u,v);
        begin delta={15'd0,u}-{15'd0,v};end
    endfunction
    function [23:0] edgefn(input [8:0] u,v,s,t,input [9:0] i,j);
        reg signed [11:0] ux,uy,vx,vy;
        begin
            ux=$signed({1'b0,s})-$signed({1'b0,u});
            uy=$signed({1'b0,t})-$signed({1'b0,v});
            vx=$signed({1'b0,i})-$signed({1'b0,u});
            vy=$signed({1'b0,j})-$signed({1'b0,v});
            edgefn=ux*vy-uy*vx;
        end
    endfunction
    reg [23:0] e0,e1,e2,sx0,sx1,sx2,sy0,sy1,sy2,row0,row1,row2;
    wire [23:0] f0=edgefn(ax,ay,bx,by,alignx,miny),
                f1=edgefn(bx,by,cx,cy,alignx,miny),
                f2=edgefn(cx,cy,ax,ay,alignx,miny);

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

    // 5 half-resolution and 3 full-resolution images, packed without padding.
    reg [31:0] t0[0:32639],t1[0:32639],t2[0:32639],t3[0:32639];
    reg [15:0] atlas[0:16383];
    initial begin
        $readmemh("tex6_0.mem",t0);$readmemh("tex6_1.mem",t1);
        $readmemh("tex6_2.mem",t2);$readmemh("tex6_3.mem",t3);
        $readmemh("sprites.mem",atlas);
    end
    wire small_tex=background<5;
    wire [14:0] texaddr=small_tex ? background[2:0]*15'd1920+y[7:1]*15'd20+x[8:4] :
        (background==5?15'd9600:background==6?15'd17280:15'd24960)+slot;
    reg [31:0] q0,q1,q2,q3;
    wire [127:0] texels={q3,q2,q1,q0};
    always @(posedge clk)if(fetch)begin
        q0<=t0[texaddr];q1<=t1[texaddr];q2<=t2[texaddr];q3<=t3[texaddr];
        ox<=x[8:0];oy<=y[7:0];overlay<=covered;
    end
    genvar n;
    generate for(n=0;n<8;n=n+1)begin: lane
        reg [7:0] flags[0:959];
        (* ram_style="block" *) reg [15:0] surface[0:7679];
        reg [15:0] foreground;
        wire [9:0] ix={x[9:3],3'd0}+n;
        wire [23:0] h0=e0+sx0*n,h1=e1+sx1*n,h2=e2+sx2*n;
        wire inside_tri=((!h0[23]&&!h1[23]&&!h2[23]) ||
            ((h0[23]||h0==0)&&(h1[23]||h1==0)&&(h2[23]||h2==0))) &&
            (h0!=0||h1!=0||h2!=0);
        wire [4:0] u=(ix-x0)>>ink[9:8];
        wire [3:0] v=(y-y0)>>ink[9:8];
        wire [15:0] sprite=atlas[{ink[4:0],(ink[11]?~v:v),(ink[10]?~u:u)}];
        wire in_span=ix>=left && ix<=right;
        assign paint[n]=state==DRAW && visible && !reset &&
            (op==LINE?ix==x:in_span && (op!=TRI || inside_tri) && (op!=SPRITE || sprite!=0));
        assign masks[n]=flags[mask_addr];
        always @(posedge clk)begin
            if(!reset && (clearing || (slot[2:0]==n && |paint)))
                flags[mask_addr]<=clearing ? 8'd0 : masks[n] | paint;
            if(paint[n])surface[slot]<=op==SPRITE?sprite:ink;
            if(fetch)foreground<=surface[slot];
        end
        wire [15:0] low_res=ox[3]?texels[64+(n/2)*16+:16]:texels[(n/2)*16+:16];
        wire [15:0] image=small_tex ? low_res : texels[n*16+:16];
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
                            if(opcode==IMAGE && arg>7)fault<=1;
                        end
                        RECT,TRI,SPRITE:begin
                            if(minx<320 && miny<192)state<=DRAW;
                            if(opcode==SPRITE && arg[9:8]==3)fault<=1;
                            if(opcode==TRI)begin
                                e0<=f0;e1<=f1;e2<=f2;row0<=f0;row1<=f1;row2<=f2;
                                sx0<=delta(ay,by);sx1<=delta(by,cy);sx2<=delta(cy,ay);
                                sy0<=delta(bx,ax);sy1<=delta(cx,bx);sy2<=delta(ax,cx);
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
                DRAW:if(op==LINE)begin
                    if(x==x1&&y==y1)state<=IDLE;
                    else begin
                        if(movex)x<=x<x1?x+1'b1:x-1'b1;
                        if(movey)y<=y<y1?y+1'b1:y-1'b1;
                        err<=err-(movex?dy:13'sd0)+(movey?dx:13'sd0);
                    end
                end else if(x+7>=right)begin
                    x<={left[9:3],3'd0};
                    if(y==bottom)state<=IDLE;else y<=y+1'b1;
                    if(op==TRI)begin
                        e0<=row0+sy0;e1<=row1+sy1;e2<=row2+sy2;
                        row0<=row0+sy0;row1<=row1+sy1;row2<=row2+sy2;
                    end
                end else begin
                    x<=x+10'd8;
                    if(op==TRI)begin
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
