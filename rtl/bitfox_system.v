// Board-independent V5 top. Provide a 25.2 MHz pixel clock and synchronous
// active-high reset. Buttons from MSB to LSB: B/back, A/ok, next, previous.
module bitfox_system #(parameter integer STABLE=100800)(
    input wire clk,reset,input wire [3:0] raw,input wire gpu_select,shared_art,
    output wire [15:0] rgb,output wire hs,vs,de,output wire [9:0] sx,sy,
    output wire [9:0] tmds_r,tmds_g,tmds_b,
    output wire [2:0] cart,cursor,output wire settings,paused,auto_mode,
    output wire [2:0] prefs,output wire [3:0] level,hit,
    output wire front,pending,live,fault,fire,commit,show,valid,busy,
    output wire [7:0] pc,output wire [15:0] ppu_rgb,gpu_rgb,
    output wire gpu_valid,gpu_active,output wire [3:0] fifo_depth
);
    wire [8:0] wx;
    wire [7:0] wy,a,x,addr,din,dout;
    wire [15:0] pixel,insn;
    wire ready,we,running,boundary;
    wire p_busy,p_fault,g_busy,g_fault,r_fault,g_front,g_pending,g_live,g_boundary;
    wire [7:0] scene_addr,gy;
    wire [8:0] gx;
    wire [15:0] gpixel;
    reg selected;
    always @(posedge clk)begin
        if(reset)selected<=0;else if(boundary)selected<=gpu_select;
    end
    assign gpu_active=selected;
    assign rgb=selected?gpu_rgb:ppu_rgb;
    assign busy=p_busy||g_busy;
    assign fault=p_fault||g_fault||r_fault||(g_front!=front)||(g_boundary!=boundary);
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
        ready,show,commit,we,pc,a,x,addr,din,dout,insn,cursor,settings,scene_addr);
    bf_ppu ppu(clk,!ready,cart,show,we,addr,dout,p_busy,valid,pixel,wx,wy);
    bf_gpu gpu(.clk(clk),.reset(!ready),.start(show&&cart!=3),.we(we),.shared_art(shared_art),
        .wa(scene_addr),.wd(dout),.cart(cart),.busy(g_busy),.valid(gpu_valid),
        .rgb(gpixel),.out_x(gx),.out_y(gy),.depth(fifo_depth),.fault(r_fault),
        .issue(),.command(),.xy0(),.xy1(),.xy2(),.paint());
    // Independent double buffers. The launcher is mirrored to both panels.
    bf_scan second(.clk(clk),.reset(reset),.valid(cart==3?valid:gpu_valid),
        .wx(cart==3?wx:gx),.wy(cart==3?wy:gy),.pixel(cart==3?pixel:gpixel),
        .lines(prefs[1]),.boundary(g_boundary),.front(g_front),.pending(g_pending),
        .live(g_live),.fault(g_fault),.rgb(gpu_rgb),.sx(),.sy(),.hs(),.vs(),.de());
    bf_scan panel(clk,reset,valid,wx,wy,pixel,prefs[1],boundary,front,pending,
        live,p_fault,sx,sy,hs,vs,de,ppu_rgb);
    bf_tmds red(clk,reset,de,{rgb[15:11],rgb[15:13]},2'b00,tmds_r);
    bf_tmds green(clk,reset,de,{rgb[10:5],rgb[10:9]},2'b00,tmds_g);
    bf_tmds blue(clk,reset,de,{rgb[4:0],rgb[4:2]},{vs,hs},tmds_b);
endmodule
