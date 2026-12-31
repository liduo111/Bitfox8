// Board-independent V7 top. Provide a 25.2 MHz pixel clock and synchronous
// active-high reset. Buttons [5:0] brake, boost, B/back, A/ok, next, previous.
`include "bf_m76_pins.vh"
module bitfox_system #(parameter integer STABLE=100800, B32=0, NPU_LG=4,
    M76=1,ASYNC_DDR=1,CACHE_LEVEL=2,HASH=1)(
    `BF_M76_PORTS
    // B32 only. Tie unused request inputs low. Native port 0 occupies
    // the low slice of each acc_* bus, port 1 the high slice.
    input wire [3:0] s_mem_awid, input wire [31:0] s_mem_awaddr, input wire [7:0] s_mem_awlen,
    input wire [2:0] s_mem_awsize, input wire [1:0] s_mem_awburst, input wire s_mem_awlock,
    input wire s_mem_awvalid, output wire s_mem_awready, input wire [127:0] s_mem_wdata,
    input wire [15:0] s_mem_wstrb, input wire s_mem_wlast, input wire s_mem_wvalid, output wire s_mem_wready,
    output wire [3:0] s_mem_bid, output wire [1:0] s_mem_bresp, output wire s_mem_bvalid,
    input wire s_mem_bready, input wire [3:0] s_mem_arid, input wire [31:0] s_mem_araddr,
    input wire [7:0] s_mem_arlen, input wire [2:0] s_mem_arsize, input wire [1:0] s_mem_arburst,
    input wire s_mem_arlock, input wire s_mem_arvalid, output wire s_mem_arready,
    output wire [3:0] s_mem_rid, output wire [127:0] s_mem_rdata, output wire [1:0] s_mem_rresp,
    output wire s_mem_rlast, output wire s_mem_rvalid, input wire s_mem_rready, input wire [1:0] acc_valid,
    input wire [3:0] acc_op, input wire [31:0] acc_word, input wire [255:0] acc_din,
    input wire [31:0] acc_be, output wire [1:0] acc_ready, output wire [1:0] acc_rvalid,
    output wire [255:0] acc_dout,
    input wire clk,reset,input wire [5:0] raw,input wire gpu_select,shared_art,v6_select,
    output wire [15:0] rgb,output wire hs,vs,de,output wire [9:0] sx,sy,
    output wire [9:0] tmds_r,tmds_g,tmds_b,
    output wire [2:0] cart,cursor,output wire settings,paused,auto_mode,
    output wire [2:0] prefs,output wire [5:0] level,hit,
    output wire front,pending,live,fault,fire,commit,show,valid,busy,
    output wire [11:0] pc,output wire [15:0] ppu_rgb,gpu_rgb,
    output wire [15:0] v6_rgb,output wire v6_valid,v6_active,
    output wire [31:0] v6_cycles,v6_writes,output wire [3:0] shader_length,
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
    output wire g7_busy,g7_irq,g7_mac,
    output wire tx_valid, tx_write, output wire [1:0] tx_owner, tx_resp,
    output wire [31:0] tx_addr, tx_data, output wire [3:0] tx_strb,
    output wire [4:0] tx_wait,
    output wire audio_valid,output wire signed [15:0] audio_pcm
);
    wire [8:0] wx;
    wire [7:0] wy,a,x,addr,din,dout;
    wire [15:0] pixel,insn;
    wire ready,we,running,boundary;
    wire p_busy,p_fault,g_busy,g_fault,r_fault,g_front,g_pending,g_live,g_boundary;
    wire [7:0] scene_addr,gy;
    wire [8:0] gx;
    wire [15:0] gpixel;
    wire f_busy,f_fault,f_front,f_boundary,f_pending,f_live,f_invalid;
    wire [31:0] fr0,fr1,fr2,fr3;
    wire [8:0] fx;
    wire [7:0] fy,frame_id;
    wire mesh_we;
    wire [9:0] mesh_addr;
    wire [31:0] mesh_data,mesh_control;
    wire [31:0] code0,code1,code2,code3,code4,code5,code6,code7;
    wire solo=cart==6;
    wire shadow=solo && v6_valid && fx==312 && fy==191;
    wire hold_pages=!(pending && g_pending && f_pending);
    reg selected,fast,racing;
    always @(posedge clk)begin
        if(reset)begin selected<=0;fast<=0;racing<=0;end
        else if(boundary)begin
            selected<=gpu_select;fast<=v6_select;
            if(!hold_pages)racing<=solo;
        end
    end
    assign gpu_active=selected && !v6_active;
    assign v6_active=fast||racing;
    assign rgb=v6_active?v6_rgb:selected?gpu_rgb:ppu_rgb;
    assign busy=p_busy||g_busy||f_busy;
    assign fault=cpu_fault||p_fault||g_fault||r_fault||(g_front!=front)||(g_boundary!=boundary)
        ||f_fault||f_invalid||(f_front!=front)||(f_boundary!=boundary);
    reg [1:0] skip;
    // Exactly one launch slot at the end of a raster, after a possible swap.
    // No new frame can collide with an unfinished render.
    assign fire=!cpu_fault&&boundary&&!busy&&!running&&ready&&(skip==0);
    always @(posedge clk)begin
        if(reset)skip<=0;
        else if(fire)skip<=(cart!=3&&prefs[2])?2'd3:2'd1;
        else if(boundary&&skip!=0)skip<=skip-1'b1;
    end
    bf_buttons #(.STABLE(STABLE),.WIDTH(6)) pads(clk,reset,fire,raw,level,hit);
    generate if(B32!=0)begin : wide_cpu
        // Host-launched compute/racing build. The front panel still uses
        // the low twelve word-PC bits. The BFX2 aperture exposes all 32.
        wire [31:0] byte_pc;
        wire [3:0] reason;
        assign pc=byte_pc[13:2];
        assign cpu_fault=|reason;
        assign cart=3'd6;
        assign prefs=0;
        assign paused=0;
        assign cursor=0;
        assign settings=0;
        assign auto_mode=0;
        assign addr=scene_addr;
        assign a=0;
        assign x=0;
        assign insn=0;
        assign din=0;
        bf_b32_soc #(.NPU_LG(NPU_LG),.M76(M76),.ASYNC_DDR(ASYNC_DDR),.CACHE_LEVEL(CACHE_LEVEL),.HASH(HASH)) cpu(
            `BF_M76_LINK
            .g7_busy(g7_busy),.g7_irq(g7_irq),.g7_mac(g7_mac),.g7_vwrite(),.g7_pack(),
            .npu_busy(),.npu_irq(),.npu_quant(),.npu_events(),.npu_hidden(),
            .g7_lanes(),.g7_bytes(),.g7_events(),
            .s_mem_awid(s_mem_awid), .s_mem_awaddr(s_mem_awaddr), .s_mem_awlen(s_mem_awlen),
            .s_mem_awsize(s_mem_awsize), .s_mem_awburst(s_mem_awburst), .s_mem_awlock(s_mem_awlock),
            .s_mem_awvalid(s_mem_awvalid), .s_mem_awready(s_mem_awready), .s_mem_wdata(s_mem_wdata),
            .s_mem_wstrb(s_mem_wstrb), .s_mem_wlast(s_mem_wlast), .s_mem_wvalid(s_mem_wvalid),
            .s_mem_wready(s_mem_wready), .s_mem_bid(s_mem_bid), .s_mem_bresp(s_mem_bresp),
            .s_mem_bvalid(s_mem_bvalid), .s_mem_bready(s_mem_bready), .s_mem_arid(s_mem_arid),
            .s_mem_araddr(s_mem_araddr), .s_mem_arlen(s_mem_arlen), .s_mem_arsize(s_mem_arsize),
            .s_mem_arburst(s_mem_arburst), .s_mem_arlock(s_mem_arlock), .s_mem_arvalid(s_mem_arvalid),
            .s_mem_arready(s_mem_arready), .s_mem_rid(s_mem_rid), .s_mem_rdata(s_mem_rdata),
            .s_mem_rresp(s_mem_rresp), .s_mem_rlast(s_mem_rlast), .s_mem_rvalid(s_mem_rvalid),
            .s_mem_rready(s_mem_rready), .acc_valid(acc_valid), .acc_op(acc_op), .acc_word(acc_word),
            .acc_din(acc_din), .acc_be(acc_be), .acc_ready(acc_ready), .acc_rvalid(acc_rvalid), .acc_dout(acc_dout),
            .mem_req(), .mem_take(), .mem_op(), .mem_addr(), .mem_lock(), .xbusy(), .xirq(), .local_take(),
            .local_wr(),
            .clk(clk),.reset(reset),.fire(fire),.buttons(level),.pressed(hit),
            .running(running),.ready(ready),.show(show),.commit(commit),.we(we),
            .scene_addr(scene_addr),.dout(dout),.pc(byte_pc),.fault(reason),
            .insn(),.valid(),.halted(),.reg_we(),.reg_dst(),.reg_data(),
            .cycles(),.retired(),.stalls(),.redirects(),.timer(),.vector_pc(),.epc(),
            .cause(),.irq_status(),.irq_take(),.waiting(),.address(),.wdata(),
            .lanes(),.req(),.wr(),.ack(),.rdata(),
            .mesh_we(mesh_we),.mesh_addr(mesh_addr),.mesh_data(mesh_data),.mesh_control(mesh_control),
            .frame_id(frame_id),
            .v6_cycles(v6_cycles),.v6_writes(v6_writes),.shader_length(shader_length),
            .code0(code0),.code1(code1),.code2(code2),.code3(code3),
            .code4(code4),.code5(code5),.code6(code6),.code7(code7),
            .video_status({22'd0,v6_active,f_busy,fifo_depth,gpu_active,live,g_busy,p_busy}),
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
    end else begin : classic_cpu
        `BF_M76_IDLE
        assign s_mem_awready=0; assign s_mem_wready=0; assign s_mem_bid=0; assign s_mem_bresp=0;
        assign s_mem_bvalid=0; assign s_mem_arready=0; assign s_mem_rid=0; assign s_mem_rdata=0;
        assign s_mem_rresp=0; assign s_mem_rlast=0; assign s_mem_rvalid=0; assign acc_ready=0;
        assign acc_rvalid=0; assign acc_dout=0;
        assign g7_busy=0;assign g7_irq=0;assign g7_mac=0;
        bf_soc cpu(
            .clk(clk),.reset(reset),.fire(fire),.buttons(level),.pressed(hit),
            .cart(cart),.prefs(prefs),.paused(paused),.auto_mode(auto_mode),.running(running),
            .ready(ready),.show(show),.commit(commit),.we(we),.pc(pc),.a(a),.x(x),
            .addr(addr),.din(din),.dout(dout),.insn(insn),.cursor(cursor),.settings(settings),
            .scene_addr(scene_addr),.cpu_fault(cpu_fault),
            .extended(),.halted(),.program_mode(),.flags(),.fault_code(),.stack_depth(),
            .retired(),.exec_clocks(),.private_ops(),.wait_clocks(),
            .mesh_we(mesh_we),.mesh_addr(mesh_addr),.mesh_data(mesh_data),.mesh_control(mesh_control),
            .frame_id(frame_id),
            .v6_cycles(v6_cycles),.v6_writes(v6_writes),.shader_length(shader_length),
            .code0(code0),.code1(code1),.code2(code2),.code3(code3),
            .code4(code4),.code5(code5),.code6(code6),.code7(code7),
            .video_status({22'd0,v6_active,f_busy,fifo_depth,gpu_active,live,g_busy,p_busy}),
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
    end endgenerate
    bf_ppu ppu(clk,!ready,cart,show&&!solo,we,addr,dout,p_busy,valid,pixel,wx,wy);
    bf_gpu gpu(.clk(clk),.reset(!ready),.start(show&&cart!=3&&!solo),.we(we),.shared_art(shared_art),
        .wa(scene_addr),.wd(dout),.cart(cart),.busy(g_busy),.valid(gpu_valid),
        .rgb(gpixel),.out_x(gx),.out_y(gy),.depth(fifo_depth),.fault(r_fault),
        .issue(),.command(),.xy0(),.xy1(),.xy2(),.paint());
    bf_gpu6 vector_gpu(
        .clk(clk),.reset(!ready),.start(show&&cart!=3),.we(we),.shared_art(shared_art),
        .wa(scene_addr),.wd(dout),.cart(cart),.stamp(frame_id),.length(shader_length),
        .code0(code0),.code1(code1),.code2(code2),.code3(code3),.code4(code4),.code5(code5),.code6(code6),.code7(code7),
        .mesh_we(mesh_we),.mesh_addr(mesh_addr),.mesh_data(mesh_data),.mesh_control(mesh_control),
        .kill(),.triangles(),.guard_bits(),.busy(f_busy),.valid(v6_valid),.rgb0(fr0),.rgb1(fr1),.rgb2(fr2),.rgb3(fr3),
        .out_x(fx),.out_y(fy),.fault(f_invalid),.last_cycles(v6_cycles),.last_writes(v6_writes),
        .issue(),.command(),.xy0(),.xy1(),.xy2(),.depth(),.paint(),.phase(),.recycle(),
        .fetch(),.fx(),.fy(),.overlay(),.raw0(),.raw1(),.raw2(),.raw3()
    );
    // Hold completed pages if heavy overdraw takes more than one raster.
    // All three pending flags are registered. The next boundary after the
    // slowest writer finishes releases every page at the same time.
    // Independent double buffers. Only the launcher is mirrored.
    bf_scan8 third(
        .clk(clk),.reset(reset),.valid(cart==3?valid:v6_valid),
        .wx(cart==3?wx:fx),.wy(cart==3?wy:fy),.wide(cart!=3),
        .rgb0(cart==3?{16'd0,pixel}:fr0),.rgb1(fr1),.rgb2(fr2),.rgb3(fr3),
        .lines(prefs[1]),.hold(hold_pages),.boundary(f_boundary),.front(f_front),.pending(f_pending),
        .live(f_live),.fault(f_fault),.rgb(v6_rgb),.sx(),.sy(),.hs(),.vs(),.de()
    );
    bf_scan second(.clk(clk),.reset(reset),.valid(cart==3?valid:gpu_valid),
        .wx(cart==3?wx:gx),.wy(cart==3?wy:gy),.pixel(cart==3?pixel:gpixel),.shadow(shadow),
        .lines(prefs[1]),.hold(hold_pages),.boundary(g_boundary),.front(g_front),.pending(g_pending),
        .live(g_live),.fault(g_fault),.rgb(gpu_rgb),.sx(),.sy(),.hs(),.vs(),.de());
    bf_scan panel(clk,reset,valid,wx,wy,pixel,prefs[1],hold_pages,boundary,front,pending,
        live,p_fault,sx,sy,hs,vs,de,ppu_rgb,shadow);
    bf_audio6 audio(clk,reset,!ready,boundary&&!hold_pages,solo,paused,we,scene_addr,dout,
        audio_valid,audio_pcm);
    bf_tmds red(clk,reset,de,{rgb[15:11],rgb[15:13]},2'b00,tmds_r);
    bf_tmds green(clk,reset,de,{rgb[10:5],rgb[10:9]},2'b00,tmds_g);
    bf_tmds blue(clk,reset,de,{rgb[4:0],rgb[4:2]},{vs,hs},tmds_b);
endmodule
