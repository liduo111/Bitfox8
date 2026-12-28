// Scalar V5 reference renderer. The list decoder is shared as RTL with V6.
module bf_gpu(
    input wire clk,reset,start,we,shared_art,input wire [7:0] wa,wd,input wire [2:0] cart,
    output wire busy,valid,output wire [15:0] rgb,
    output wire [8:0] out_x,output wire [7:0] out_y,
    output wire issue,output wire [31:0] command,
    output wire [17:0] xy0,xy1,xy2,output wire [3:0] depth,
    output wire paint,output wire fault
);
    wire ready,running,invalid;
    wire [7:0] r1,r2,r5,r6,r7,r10,r11,r12,r13,r14;
    bf_list commands(clk,reset,start,we,shared_art,wa,wd,cart,ready,running,invalid,busy,
        issue,command,xy0,xy1,xy2,depth,fault,r1,r2,r5,r6,r7,r10,r11,r12,r13,r14);
    wire [15:0] base,hud;
    wire [8:0] sx;
    wire [7:0] sy;
    bf_raster engine(clk,reset,issue,command[19:16],command[15:0],xy0,xy1,xy2,
        ready,running,invalid,paint,sx,sy,valid,out_x,out_y,base);
    // Both paths use the same text and results contract. The rasterizer
    // below the HUD has no bank, game, score or collision inputs.
    bf_hud labels(clk,cart,sx,sy,r1,r2,r5,r6,r7,
        r10,r11,r12,r13,r14,hud);
    assign rgb=hud!=0?hud:base;
endmodule
