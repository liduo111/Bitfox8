// B32 with the legacy control plane, shared data plane G7 and N75.
`include "bf_map.vh"
`include "bf_m76_pins.vh"
module bf_b32_soc #(parameter integer NPU_LG=4,
    M76=0,ASYNC_DDR=1,CACHE_LEVEL=2,HASH=1)(
    `BF_M76_PORTS
    output wire npu_busy,npu_irq,npu_quant,
    output wire [127:0] npu_events,output wire [255:0] npu_hidden,
    output wire g7_busy,g7_irq,g7_mac,g7_vwrite,g7_pack,
    output wire [127:0] g7_events,output wire [2047:0] g7_lanes,
    output wire [511:0] g7_bytes,
    input wire clk,reset,fire,input wire [5:0] buttons,pressed,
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
    output wire [255:0] acc_dout, output wire [7:0] mem_req, output wire [7:0] mem_take,
    output wire [15:0] mem_op, output wire [127:0] mem_addr, output wire [3:0] mem_lock,
    output wire [1:0] xbusy, output wire [1:0] xirq, output wire local_take, output wire local_wr,
    output wire running,ready,show,commit,we,output wire [7:0] scene_addr,dout,
    output reg [7:0] frame_id,input wire [31:0] video_status,
    output wire [31:0] pc,insn,output wire valid,halted,output wire [3:0] fault,
    output wire reg_we,output wire [3:0] reg_dst,output wire [31:0] reg_data,
    output wire [31:0] cycles,retired,stalls,redirects,
    output wire [31:0] timer,vector_pc,epc,output wire [1:0] cause,
    output wire [3:0] irq_status,output wire irq_take,waiting,
    output wire [31:0] address,wdata,output wire [3:0] lanes,
    output wire req,wr,ack,output wire [31:0] rdata,
    output wire mesh_we,output wire [9:0] mesh_addr,
    output wire [31:0] mesh_data,mesh_control,
    input wire [31:0] v6_cycles,v6_writes,
    output wire [3:0] shader_length, output wire [31:0] code0,code1,code2,code3,code4,code5,code6,code7,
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
    wire start,disarm,fetch;
    wire [13:0] fetch_word;
    wire [15:0] entry;
    wire [14:0] words;
    wire [31:0] program_rd,program_data;
    wire program_cs,program_bad;
    reg armed,clearing;
    reg [11:0] clear_pos;
    reg [5:0] keys,events;
    reg [7:0] sine[0:255];
    wire [7:0] sine_index;
    initial $readmemh("sin.mem",sine);
    // Wait until every consumer is idle before a host takes ownership.
    wire idle=!running && !clearing && !fire && !reset && !(|xbusy) && !(|m76_busy) && !g7_busy && !npu_busy &&
        !video_status[8] && !video_status[1] && !video_status[0];
    assign ready=armed && !clearing && !reset;
    always @(posedge clk)begin
        if(reset || start || disarm)begin
            armed<=0;clearing<=start;clear_pos<=0;
            keys<=0;events<=0;frame_id<=0;
        end else if(clearing)begin
            if(clear_pos==4095)begin clearing<=0;armed<=1;end
            clear_pos<=clear_pos+1'b1;
        end else begin
            if(fire && ready && !running)begin keys<=buttons;events<=pressed;end
            if(show)frame_id<=frame_id+1'b1;
        end
    end
    wire [31:0] input_data=insn[1:0]==0 ? {26'd0,keys|events} :
        insn[1:0]==1 ? {26'd0,events} : insn[1:0]==2 ? {24'd0,frame_id} : {26'd0,keys};

    b32_program loader(
        .clk(clk),.reset(reset),.cs(program_cs),.wr(tx_write),.regno(tx_addr[11:2]),
        .payload(program_data),.lanes(tx_strb),.result(program_rd),.bad(program_bad),
        .idle(idle),.running(running),.clearing(clearing),.armed(armed),.halted(halted),
        .fault(fault),.pc(pc),.cycles(cycles),.retired(retired),.stalls(stalls),.redirects(redirects),
        .start(start),.disarm(disarm),.entry(entry),.words(words),
        .fetch(fetch),.fetch_word(fetch_word),.instruction(insn)
    );
    wire cpu_done,sram_done;
    wire [1:0] cpu_status;
    wire [31:0] cpu_result,sram_data;
    wire private_ram=address<32'h4000;
    wire legacy_busy,legacy_irq,x_cs,x_bad,x_ready,local_req,local_grant;
    wire [31:0] x_data,x_rd;
    wire [9:0] local_row;
    wire [15:0] local_be;
    wire [127:0] local_din,local_dout;
    assign dma_busy=legacy_busy || |xbusy || |m76_busy;
    assign dma_irq=legacy_irq || |xirq || |m76_irq;
    bf_xmem #(.NPU_LG(NPU_LG),.M76(M76),.ASYNC_DDR(ASYNC_DDR),.CACHE_LEVEL(CACHE_LEVEL),.HASH(HASH)) fabric128(
        .rt_notify(),.rt_hold(),.rt_poison(),.rt_published(),
        .scalar_lines(),
        `BF_M76_LINK
        .npu_busy(npu_busy),.npu_irq(npu_irq),.npu_quant(npu_quant),
        .npu_events(npu_events),.npu_hidden(npu_hidden),
        .g7_busy(g7_busy),.g7_irq(g7_irq),.g7_mac(g7_mac),.g7_vwrite(g7_vwrite),.g7_pack(g7_pack),
        .g7_events(g7_events),.g7_lanes(g7_lanes),.g7_bytes(g7_bytes),
        .clk(clk),.reset(reset),.relaunch(start || disarm),
        .cs(x_cs),.wr(tx_write),.host(tx_owner==2),.whole(tx_owner==2 || lanes==15),
        .addr(tx_addr),.payload(x_data),.lanes(tx_strb),.ready(x_ready),.result(x_rd),.bad(x_bad),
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
        .mem_req(mem_req), .mem_take(mem_take), .mem_op(mem_op), .mem_addr(mem_addr), .mem_lock(mem_lock),
        .xbusy(xbusy), .xirq(xirq), .local_take(local_take), .local_wr(local_wr),
        .local_req(local_req),.local_row(local_row),.local_be(local_be),
        .local_din(local_din),.local_grant(local_grant),.local_dout(local_dout)
    );
    assign ack=private_ram?sram_done:cpu_done;
    assign rdata=private_ram?sram_data:cpu_result;
    b32_sram ram(
        .early_word(1'b0),
        .dma_req(local_req),.dma_wr(local_wr),.dma_row(local_row),.dma_be(local_be),
        .dma_din(local_din),.dma_grant(local_grant),.dma_dout(local_dout),
        .clk(clk),.reset(reset),.clear(clearing),.clear_pos(clear_pos),
        .req(req && private_ram),.wr(wr),.address(address[13:2]),.lanes(lanes),
        .wdata(wdata),.ack(sram_done),.rdata(sram_data)
    );
    bitfox32 core(
        .early_word(),.local_line(128'd0),
        .hart(2'd0),.threads(3'd1),.widths(4'd0),.line(128'd0),
        .clear_vec(1'b0),.clear_slot(9'd0),.enabled(1'b1),.release_bar(1'b0),.ipi(1'b0),
        .barrier(),.consume(),.send(),.dot_issue(),.vec_load(),.vec_busy(),
        .clk(clk),.reset(reset || clearing || !armed),.fire(fire && ready),
        .clear_reg(clearing && clear_pos<16),.clear_index(clear_pos[3:0]),
        .entry(entry),.words(words),.fetch(fetch),.fetch_word(fetch_word),
        .insn(insn),.pc(pc),.valid(valid),.running(running),.halted(halted),.fault(fault),
        .req(req),.wr(wr),.address(address),.wdata(wdata),.lanes(lanes),
        .ack(ack),.error(!private_ram && cpu_status!=0),.rdata(rdata),
        .dma_irq(dma_irq || g7_irq || npu_irq),.input_data(input_data),.sine(sine[sine_index]),.sine_index(sine_index),
        .scene_addr(scene_addr),.scene_data(dout),.scene_we(we),
        .commit(commit),.show(show),.reg_we(reg_we),.reg_dst(reg_dst),.reg_data(reg_data),
        .cycles(cycles),.retired(retired),.stalls(stalls),.redirects(redirects),
        .timer(timer),.vector_pc(vector_pc),.epc(epc),.cause(cause),
        .irq_status(irq_status),.irq_take(irq_take),.waiting(waiting)
    );
    bf_fabric #(.PROGRAM_BASE(`BF_B32_PROGRAM),.ABI(`BF_B32_VERSION),.XMEM(1)) fabric(
        .x_cs(x_cs),.x_data(x_data),.x_ready(x_ready),.x_bad(x_bad),.x_rd(x_rd),
        .clk(clk),.reset(reset),.cpu_req(req && !private_ram),.cpu_write(wr),
        .cpu_indirect(insn[31:24]!=8'h02),.cpu_addr({address[31:2],2'd0}),
        .cpu_data(wdata),.cpu_strb(lanes),.cpu_done(cpu_done),.cpu_result(cpu_result),
        .cpu_status(cpu_status),
        .mesh_we(mesh_we),.mesh_addr(mesh_addr),.mesh_data(mesh_data),.mesh_control(mesh_control),
        .v6_cycles(v6_cycles),.v6_writes(v6_writes),.shader_length(shader_length),
        .code0(code0),.code1(code1),.code2(code2),.code3(code3),
        .code4(code4),.code5(code5),.code6(code6),.code7(code7),
        .local_rd(32'd0),.video_status(video_status),
        .program_cs(program_cs),.program_data(program_data),.program_rd(program_rd),.program_bad(program_bad),
        .s_axi_awaddr(s_axi_awaddr), .s_axi_awprot(s_axi_awprot), .s_axi_awvalid(s_axi_awvalid),
        .s_axi_wdata(s_axi_wdata), .s_axi_wstrb(s_axi_wstrb), .s_axi_wvalid(s_axi_wvalid),
        .s_axi_bready(s_axi_bready), .s_axi_araddr(s_axi_araddr), .s_axi_arprot(s_axi_arprot),
        .s_axi_arvalid(s_axi_arvalid), .s_axi_rready(s_axi_rready), .s_axi_awready(s_axi_awready),
        .s_axi_wready(s_axi_wready), .s_axi_bvalid(s_axi_bvalid), .s_axi_bresp(s_axi_bresp),
        .s_axi_arready(s_axi_arready), .s_axi_rvalid(s_axi_rvalid), .s_axi_rdata(s_axi_rdata),
        .s_axi_rresp(s_axi_rresp),
        .dev_present(dev_present), .dev_ready(dev_ready), .dev_error(dev_error), .dev_rdata(dev_rdata),
        .dev_valid(dev_valid), .dev_write(dev_write), .dev_addr(dev_addr), .dev_wdata(dev_wdata),
        .dev_strb(dev_strb), .dev_prot(dev_prot), .dma_busy(legacy_busy), .dma_irq(legacy_irq),
        .tx_valid(tx_valid), .tx_write(tx_write), .tx_owner(tx_owner), .tx_resp(tx_resp),
        .tx_addr(tx_addr), .tx_data(tx_data), .tx_strb(tx_strb), .tx_wait(tx_wait)
    );
endmodule
