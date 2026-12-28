// Board-independent V4 top. Provide a 25.2 MHz pixel clock and synchronous
// active-high reset. Buttons from MSB to LSB: B/back, A/ok, next, previous.
module bitfox_system #(parameter integer STABLE=100800)(
    input wire clk,reset,input wire [3:0] raw,
    output wire [15:0] rgb,output wire hs,vs,de,output wire [9:0] sx,sy,
    output wire [9:0] tmds_r,tmds_g,tmds_b,
    output wire [2:0] cart,cursor,output wire settings,paused,auto_mode,
    output wire [2:0] prefs,output wire [3:0] level,hit,
    output wire front,pending,live,fault,fire,commit,show,valid,busy,
    output wire [7:0] pc
);
    wire [8:0] wx;
    wire [7:0] wy,a,x,addr,din,dout;
    wire [15:0] pixel,insn;
    wire ready,we,running,boundary;
    reg [1:0] skip;
    // Exactly one launch slot at the end of a raster, after a possible swap.
    // No new frame can collide with an unfinished render.
    assign fire=boundary&&!busy&&!running&&ready&&(skip==0);
    always @(posedge clk)begin
        if(reset)skip<=0;
        else if(fire)skip<=(cart!=3&&prefs[2])?2'd3:2'd1;
        else if(boundary&&skip!=0)skip<=skip-1'b1;
    end
    bf_buttons #(.STABLE(STABLE)) pads(clk,reset,fire,raw,level,hit);
    bf_soc cpu(clk,reset,fire,level,hit,cart,prefs,paused,auto_mode,running,
        ready,show,commit,we,pc,a,x,addr,din,dout,insn,cursor,settings);
    bf_ppu ppu(clk,!ready,cart,show,we,addr,dout,busy,valid,pixel,wx,wy);
    bf_scan panel(clk,reset,valid,wx,wy,pixel,prefs[1],boundary,front,pending,
        live,fault,sx,sy,hs,vs,de,rgb);
    bf_tmds red(clk,reset,de,{rgb[15:11],rgb[15:13]},2'b00,tmds_r);
    bf_tmds green(clk,reset,de,{rgb[10:5],rgb[10:9]},2'b00,tmds_g);
    bf_tmds blue(clk,reset,de,{rgb[4:0],rgb[4:2]},{vs,hs},tmds_b);
endmodule
