// BITFOX PPU v4.1. Feed synchronous memory writes and an accepted SHOW strobe.
// The caller holds CPU commits until busy deasserts. Raster stream has no stalls.
module bf_ppu(
    input wire clk,reset,
    input wire [2:0] cart,
    input wire start,we,input wire [7:0] wa,wd,
    output wire busy,valid,output wire [15:0] rgb,
    output wire [8:0] out_x,output wire [7:0] out_y
);
    reg [7:0] r0,r1,r2,r3,r4,r5,r6,r7,r8,r9,r10,r11,r12,r13,r14;
    always @(posedge clk) begin
        if(reset)begin
            r0<=0;r1<=0;r2<=0;r3<=0;r4<=0;r5<=0;r6<=0;r7<=0;r8<=0;r9<=0;
            r10<=0;r11<=0;r12<=0;r13<=0;r14<=0;
        end else if(we && !busy)case(wa)
            0:r0<=wd;1:r1<=wd;2:r2<=wd;3:r3<=wd;4:r4<=wd;
            5:r5<=wd;6:r6<=wd;7:r7<=wd;8:r8<=wd;9:r9<=wd;
            10:r10<=wd;11:r11<=wd;12:r12<=wd;13:r13<=wd;14:r14<=wd;
            default:;
        endcase
    end
    wire [15:0] road,orbit,garden,hud,menu,arcade;
    reg [8:0] px,qx; reg [7:0] py,qy;
    reg scan,waiting,qvalid;
    wire drawing;
    assign busy=waiting||scan||qvalid;
    wire accept=start&&!busy;
    bf_road road_pipe(clk,px,py,r0,r2,r3,r4,r6,r8,r9,r10,road);
    bf_orbit orbit_pipe(clk,px,py,r0,r1,r2,r3,r4,r5,r9,orbit);
    bf_garden garden_pipe(clk,reset,accept&&(cart==2),scan&&(cart==2),px,py,
        we&&!busy,wa,wd,r1,r2,drawing,garden);
    bf_arcade arcade_pipe(clk,cart==5,px,py,r0,r1,r2,r3,r4,r6,arcade);
    bf_hud hud_pipe(clk,cart,px,py,r1,r2,r5,r6,r7,r10,r11,r12,r13,r14,hud);
    bf_menu launcher(clk,px,py,r0[2:0],r1[0],r2[2:0],r3,menu);
    always @(posedge clk)begin
        if(reset)begin
            scan<=0;waiting<=0;qvalid<=0;px<=0;py<=0;qx<=0;qy<=0;
        end else begin
            qx<=px;qy<=py;qvalid<=scan;
            if(accept)begin
                px<=0;py<=0;waiting<=(cart==2);scan<=(cart!=2);
            end else if(waiting && !drawing)begin scan<=1;waiting<=0;end
            else if(scan)begin
                if(px==319)begin
                    px<=0;
                    if(py==191)begin py<=0;scan<=0;end
                    else py<=py+1'b1;
                end else px<=px+1'b1;
            end
        end
    end
    assign valid=qvalid;
    assign out_x=qx;
    assign out_y=qy;
    assign rgb=cart==3?menu:((hud!=0)?hud:(cart>=4?arcade:(cart==0?road:(cart==1?orbit:garden))));
endmodule
