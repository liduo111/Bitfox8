// Command-driven, single-pixel 2D rasterizer. All coordinates are unsigned.
// Shapes use inclusive endpoints. Later writes win, texel 0 is transparent.
// The first command must initialize the surface. PRESENT drains in row order.
module bf_raster(
    input wire clk,reset,issue,input wire [3:0] opcode,input wire [15:0] arg,
    input wire [17:0] a,b,c,output wire ready,busy,output reg fault,
    output wire paint,output wire [8:0] sx,output wire [7:0] sy,
    output reg valid,output reg [8:0] ox,output reg [7:0] oy,output reg [15:0] rgb
);
    localparam PRESENT=0,CLEAR=1,IMAGE=2,RECT=3,LINE=4,TRI=5,SPRITE=6;
    localparam IDLE=0,DRAW=1,READOUT=2;
    reg [1:0] state;
    reg [3:0] op;
    reg [15:0] ink;
    reg [9:0] x,y,xmin,xmax,ymax;
    reg [8:0] x0,y0,x1,y1,x2,y2;
    wire [8:0] ax=a[8:0],ay=a[17:9],bx=b[8:0],by=b[17:9],cx=c[8:0],cy=c[17:9];
    reg signed [12:0] err,dx,dy;
    wire signed [12:0] twice=err+err;
    wire movex=twice>=-dy,movey=twice<=dx;
    wire [9:0] adx=ax>bx?ax-bx:bx-ax,ady=ay>by?ay-by:by-ay;
    function [8:0] lo(input [8:0] p,q);
        begin lo=p<q?p:q;end
    endfunction
    function [8:0] hi(input [8:0] p,q);
        begin hi=p>q?p:q;end
    endfunction
    function signed [23:0] edgefn(input [8:0] u,v,s,t,input [9:0] i,j);
        reg signed [11:0] ux,uy,vx,vy;
        begin
            ux=$signed({1'b0,s})-$signed({1'b0,u});
            uy=$signed({1'b0,t})-$signed({1'b0,v});
            vx=$signed({1'b0,i})-$signed({1'b0,u});
            vy=$signed({1'b0,j})-$signed({1'b0,v});
            edgefn=ux*vy-uy*vx;
        end
    endfunction
    wire signed [23:0] e0=edgefn(x0,y0,x1,y1,x,y),e1=edgefn(x1,y1,x2,y2,x,y),
                       e2=edgefn(x2,y2,x0,y0,x,y);
    wire covers=((e0>=0&&e1>=0&&e2>=0)||(e0<=0&&e1<=0&&e2<=0))&&
                (e0!=0||e1!=0||e2!=0);
    reg [15:0] images[0:76799],atlas[0:16383],full[0:122879],moon[0:61439];
    initial begin
        $readmemh("backdrops.mem",images);
        $readmemh("sprites.mem",atlas);
        $readmemh("scenes.mem",full);
        $readmemh("moon.mem",moon);
    end
    wire [4:0] u=((x-x0)>>ink[9:8]);
    wire [3:0] v=((y-y0)>>ink[9:8]);
    wire [13:0] texel={ink[4:0],(ink[11]?~v:v),(ink[10]?~u:u)};
    wire [15:0] sprite=atlas[texel];
    wire [16:0] bgaddr=ink[2:0]*17'd15360+y[7:1]*17'd160+x[8:1];
    wire [15:0] addr=y*16'd320+x;
    wire [15:0] image_color=ink==5?moon[addr]:
        (ink>=6?full[(ink==7?17'd61440:17'd0)+addr]:images[bgaddr]);
    wire [15:0] color=op==SPRITE?sprite:(op==IMAGE?image_color:ink);
    (* ram_style="block" *) reg [15:0] surface[0:61439];
    assign paint=!reset&&state==DRAW&&x<320&&y<192&&
                 (op!=TRI||covers)&&(op!=SPRITE||sprite!=0);
    assign busy=state!=IDLE||valid;
    assign ready=state==IDLE&&!valid;
    assign sx=x[8:0];assign sy=y[7:0];
    reg initialized;
    always @(posedge clk)begin
        if(paint)surface[addr]<=color;
        if(state==READOUT)begin rgb<=surface[addr];ox<=sx;oy<=sy;end
        valid<=state==READOUT;
        if(reset)begin
            valid<=0;state<=IDLE;fault<=0;initialized<=0;x<=0;y<=0;
        end else case(state)
            IDLE:if(issue&&ready)begin
                op<=opcode;ink<=arg;
                x0<=ax;y0<=ay;x1<=bx;y1<=by;x2<=cx;y2<=cy;
                x<=0;y<=0;xmin<=0;xmax<=319;ymax<=191;
                state<=DRAW;
                if(!initialized&&opcode!=CLEAR&&opcode!=IMAGE)fault<=1;
                case(opcode)
                    PRESENT:begin state<=READOUT;initialized<=0;end
                    CLEAR:initialized<=1;
                    IMAGE:begin initialized<=1;if(arg>7)fault<=1;end
                    RECT:begin
                        x<=lo(ax,bx);xmin<=lo(ax,bx);xmax<=hi(ax,bx);
                        y<=lo(ay,by);ymax<=hi(ay,by);
                    end
                    LINE:begin
                        x<=ax;y<=ay;dx<=adx;dy<=ady;
                        err<=$signed({1'b0,adx})-$signed({1'b0,ady});
                    end
                    TRI:begin
                        x<=lo(lo(ax,bx),cx);xmin<=lo(lo(ax,bx),cx);xmax<=hi(hi(ax,bx),cx);
                        y<=lo(lo(ay,by),cy);ymax<=hi(hi(ay,by),cy);
                    end
                    SPRITE:begin
                        x<=ax;y<=ay;xmin<=ax;
                        xmax<=ax+(arg[9]?128:(arg[8]?64:32))-1;
                        ymax<=ay+(arg[9]?64:(arg[8]?32:16))-1;
                        if(arg[9:8]==3)fault<=1;
                    end
                    default:begin fault<=1;state<=IDLE;end
                endcase
            end
            DRAW:if(op==LINE)begin
                if(x==x1&&y==y1)state<=IDLE;
                else begin
                    if(movex)x<=x<x1?x+1'b1:x-1'b1;
                    if(movey)y<=y<y1?y+1'b1:y-1'b1;
                    err<=err-(movex?dy:13'sd0)+(movey?dx:13'sd0);
                end
            end else if(x==xmax)begin
                x<=xmin;
                if(y==ymax)state<=IDLE;else y<=y+1'b1;
            end else x<=x+1'b1;
            READOUT:if(x==319)begin
                x<=0;
                if(y==191)begin y<=0;state<=IDLE;end else y<=y+1'b1;
            end else x<=x+1'b1;
            default:state<=IDLE;
        endcase
    end
endmodule
