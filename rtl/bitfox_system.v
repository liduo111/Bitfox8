// Board-independent V5.5 top. Provide a 25.2 MHz pixel clock and synchronous
// active-high reset. Buttons from MSB to LSB: B/back, A/ok, next, previous.
module bitfox_system #(parameter integer STABLE=100800)(
    input wire clk,reset,input wire [3:0] raw,input wire gpu_select,shared_art,
    output wire [15:0] rgb,output wire hs,vs,de,output wire [9:0] sx,sy,
    output wire [9:0] tmds_r,tmds_g,tmds_b,
    output wire [2:0] cart,cursor,output wire settings,paused,auto_mode,
    output wire [2:0] prefs,output wire [3:0] level,hit,
    output wire front,pending,live,fault,fire,commit,show,valid,busy,
    output wire [7:0] pc,output wire [15:0] ppu_rgb,gpu_rgb,
    output wire gpu_valid,gpu_active,output wire [3:0] fifo_depth, output wire cpu_fault,
    input wire [31:0] s_axi_awaddr, input wire [2:0] s_axi_awprot, input wire s_axi_awvalid,
    input wire [31:0] s_axi_wdata, input wire [3:0] s_axi_wstrb, input wire s_axi_wvalid,
    input wire s_axi_bready, input wire [31:0] s_axi_araddr, input wire [2:0] s_axi_arprot,
    input wire s_axi_arvalid, input wire s_axi_rready, output wire s_axi_awready,
    output wire s_axi_wready, output wire s_axi_bvalid, output wire [1:0] s_axi_bresp,
    output wire s_axi_arready, output wire s_axi_rvalid, output wire [31:0] s_axi_rdata,
    output wire [1:0] s_axi_rresp,
    // External synchronous peripheral window, 0x5000_0000 .. 0x5000_FFFF.
    input wire dev_present, dev_ready, dev_error, input wire [31:0] dev_rdata,
    output wire dev_valid, dev_write, output wire [15:0] dev_addr,
    output wire [31:0] dev_wdata, output wire [3:0] dev_strb, output wire [2:0] dev_prot,
    output wire dma_busy, dma_irq,
    output wire tx_valid, tx_write, output wire [1:0] tx_owner, tx_resp,
    output wire [31:0] tx_addr, tx_data, output wire [3:0] tx_strb,
    output wire [4:0] tx_wait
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
    assign fault=cpu_fault||p_fault||g_fault||r_fault||(g_front!=front)||(g_boundary!=boundary);
    reg [1:0] skip;
    // Exactly one launch slot at the end of a raster, after a possible swap.
    // No new frame can collide with an unfinished render.
    assign fire=!cpu_fault&&boundary&&!busy&&!running&&ready&&(skip==0);
    always @(posedge clk)begin
        if(reset)skip<=0;
        else if(fire)skip<=(cart!=3&&prefs[2])?2'd3:2'd1;
        else if(boundary&&skip!=0)skip<=skip-1'b1;
    end
    bf_buttons #(.STABLE(STABLE)) pads(clk,reset,fire,raw,level,hit);
    bf_soc cpu(
        .clk(clk),.reset(reset),.fire(fire),.buttons(level),.pressed(hit),
        .cart(cart),.prefs(prefs),.paused(paused),.auto_mode(auto_mode),.running(running),
        .ready(ready),.show(show),.commit(commit),.we(we),.pc(pc),.a(a),.x(x),
        .addr(addr),.din(din),.dout(dout),.insn(insn),.cursor(cursor),.settings(settings),
        .scene_addr(scene_addr),.cpu_fault(cpu_fault),
        .video_status({24'd0,fifo_depth,selected,live,g_busy,p_busy}),
        .s_axi_awaddr(s_axi_awaddr), .s_axi_awprot(s_axi_awprot), .s_axi_awvalid(s_axi_awvalid),
        .s_axi_wdata(s_axi_wdata), .s_axi_wstrb(s_axi_wstrb), .s_axi_wvalid(s_axi_wvalid),
        .s_axi_bready(s_axi_bready), .s_axi_araddr(s_axi_araddr), .s_axi_arprot(s_axi_arprot),
        .s_axi_arvalid(s_axi_arvalid), .s_axi_rready(s_axi_rready), .s_axi_awready(s_axi_awready),
        .s_axi_wready(s_axi_wready), .s_axi_bvalid(s_axi_bvalid), .s_axi_bresp(s_axi_bresp),
        .s_axi_arready(s_axi_arready), .s_axi_rvalid(s_axi_rvalid), .s_axi_rdata(s_axi_rdata),
        .s_axi_rresp(s_axi_rresp),
        .dev_present(dev_present), .dev_ready(dev_ready), .dev_error(dev_error), .dev_rdata(dev_rdata),
        .dev_valid(dev_valid), .dev_write(dev_write), .dev_addr(dev_addr), .dev_wdata(dev_wdata),
        .dev_strb(dev_strb), .dev_prot(dev_prot), .dma_busy(dma_busy), .dma_irq(dma_irq),
        .tx_valid(tx_valid), .tx_write(tx_write), .tx_owner(tx_owner), .tx_resp(tx_resp),
        .tx_addr(tx_addr), .tx_data(tx_data), .tx_strb(tx_strb), .tx_wait(tx_wait)
    );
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
