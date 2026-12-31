// Heterogeneous Q8 compute top. The same M76 scalar ports feed both
// CPU-only experiments and this build with G7, N75, DMA and AXI attached.
// Hart zero owns the MMIO aperture. A host may issue a control request
// when host_ready rises. Bulk host reads use pair 4 or the AXI slave.
`include "bf_q8_pins.vh"
`include "bf_m76_pins.vh"
`include "bf_map.vh"
module bf_q8_soc #(parameter integer BIG_MASK=15,CACHE_LEVEL=2,NPU_LG=4,ASYNC_DDR=1,HARTS=4,SYSTEM=0)(
    `BF_Q8_PINS
    `BF_Q8_IO
    `BF_M76_TILE_PORTS
    `BF_M76_DDR_PORTS
    `BF_M76_PROBE_PORTS
    input wire [3:0] s_mem_awid, input wire [31:0] s_mem_awaddr, input wire [7:0] s_mem_awlen,
    input wire [2:0] s_mem_awsize, input wire [1:0] s_mem_awburst, input wire s_mem_awlock,
    input wire s_mem_awvalid, output wire s_mem_awready, input wire [127:0] s_mem_wdata,
    input wire [15:0] s_mem_wstrb, input wire s_mem_wlast, input wire s_mem_wvalid, output wire s_mem_wready,
    output wire [3:0] s_mem_bid, output wire [1:0] s_mem_bresp, output wire s_mem_bvalid,
    input wire s_mem_bready, input wire [3:0] s_mem_arid, input wire [31:0] s_mem_araddr,
    input wire [7:0] s_mem_arlen, input wire [2:0] s_mem_arsize, input wire [1:0] s_mem_arburst,
    input wire s_mem_arlock, input wire s_mem_arvalid, output wire s_mem_arready,
    output wire [3:0] s_mem_rid, output wire [127:0] s_mem_rdata, output wire [1:0] s_mem_rresp,
    output wire s_mem_rlast, output wire s_mem_rvalid, input wire s_mem_rready,
    input wire host_valid,host_wr,input wire [31:0] host_addr,host_data,
    output wire host_ready,host_error,output wire [31:0] host_result,
    output wire [3:0] returning,output wire [1:0] xbusy,xirq,
    output wire npu_busy,npu_irq,g7_busy,g7_irq,
    output wire npu_quant,g7_mac,g7_pack,output wire [127:0] npu_events,g7_events,
    output wire [255:0] npu_hidden,output wire [511:0] g7_bytes,
    output wire device_write,output wire [11:0] reg_offset,output wire [31:0] reg_value,
    output wire rt_notify,rt_hold,rt_poison,output wire [12:0] rt_published
);
    wire [511:0] lines;
    wire device_cs,device_wr,relaunch;
    wire [31:0] device_addr,device_data;
    wire [3:0] device_mask;
    wire local_req,local_wr,local_grant;
    wire [9:0] local_row;
    wire [15:0] local_be;
    wire [127:0] local_din,local_dout;
    wire host_ok=(host_addr & 32'hfffff000)==`BF_XCTRL && host_addr[1:0]==0;
    wire host_access=!device_cs && !access[0] && !relaunch && !reset;
    wire host_cs=host_valid && host_access && host_ok;
    wire [1:0] mode=action[1:0];
    wire [13:0] base=mode==2 ? 14'h840 : mode==3 ? 14'h880 : 14'h800;
    wire [31:0] addr=device_cs ? device_addr : host_cs ? host_addr : {base,word_addr[15:0],2'b00};
    wire ok,bad;
    wire [31:0] result;
    wire [1:0] grants,replies;
    wire [255:0] values;
    assign host_ready=host_access && (!host_ok || ok);
    assign host_error=host_valid && host_ready && (!host_ok || bad);
    assign host_result=result;
    assign device_write=device_cs && device_wr && ok && !bad;
    assign reg_offset=device_addr[11:0];
    assign reg_value=device_data;
    assign io_ready=grants[0];
    assign io_reply=replies[0];
    assign io_value=values[127:0];
    assign response[31:0]=result;
    assign ready[0]=access[0] && ok;
    assign {rmw,returning,accepted,l2_hit,l1_hit}={m76_events[63:56],m76_events[47:32]};
    assign {merged,locked,writing,reading}=m76_events[31:0];
    wire idle=!(|xbusy || |m76_busy || g7_busy || npu_busy);
    wire irq=|xirq || |m76_irq || g7_irq || npu_irq;
    bf_q8_cluster #(.HARTS(HARTS),.BIG_MASK(BIG_MASK),.HAS_CTRL(1),.SYSTEM(SYSTEM)) cluster(
        .wake_team(rt_notify),
        `BF_Q8_LINK
        .ready(ready),.response(response),.lines(lines),
        .device_idle(idle),.device_irq(irq),.device_bad(bad),.device_ready(ok),
        .device_result(result),.device_cs(device_cs),.device_wr(device_wr),
        .device_addr(device_addr),.device_data(device_data),.device_mask(device_mask),
        .relaunch(relaunch),.local_req(local_req),.local_wr(local_wr),.local_row(local_row),
        .local_be(local_be),.local_din(local_din),.local_grant(local_grant),.local_dout(local_dout)
    );
    bf_xmem #(.M76(1),.Q8(1),.NPU_LG(NPU_LG),.ASYNC_DDR(ASYNC_DDR),.CACHE_LEVEL(CACHE_LEVEL),.SYSTEM(SYSTEM)) fabric(
        .rt_notify(rt_notify),.rt_hold(rt_hold),.rt_poison(rt_poison),.rt_published(rt_published),
        `BF_M76_TILE_LINK
        `BF_M76_DDR_LINK
        `BF_M76_PROBE_LINK
        .clk(clk),.reset(reset),.relaunch(relaunch),.scalar_lines(lines),
        .peer_valid(access[3:1]),.peer_op(action[7:2]),.peer_word(word_addr[63:16]),
        .peer_din(payload[127:32]),.peer_be(mask[15:4]),.peer_ready(ready[3:1]),
        .peer_dout(response[127:32]),
        .cs(device_cs || access[0] || host_cs),.wr(device_cs ? device_wr : host_cs ? host_wr : mode==1),
        .host(host_cs),.whole(host_cs || device_cs || mask[3:0]==15),.addr(addr),
        .payload(device_cs ? device_data : host_cs ? host_data : payload[31:0]),
        .lanes(device_cs ? device_mask : host_cs ? 4'hf : mask[3:0]),
        .ready(ok),.result(result),.bad(bad),
        .npu_busy(npu_busy),.npu_irq(npu_irq),.npu_quant(npu_quant),
        .npu_events(npu_events),.npu_hidden(npu_hidden),
        .g7_busy(g7_busy),.g7_irq(g7_irq),.g7_mac(g7_mac),.g7_vwrite(),.g7_pack(g7_pack),
        .g7_events(g7_events),.g7_lanes(),.g7_bytes(g7_bytes),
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
        .s_mem_rready(s_mem_rready),
        .acc_valid({1'b0,io_valid}),.acc_op({3'd0,io_write}),.acc_word({16'd0,io_line,2'd0}),
        .acc_din({128'd0,io_data}),.acc_be({16'd0,io_be}),.acc_ready(grants),
        .acc_rvalid(replies),.acc_dout(values),
        .mem_req(),.mem_take(),.mem_op(),.mem_addr(),.mem_lock(),.xbusy(xbusy),.xirq(xirq),
        .local_take(),.local_wr(local_wr),.local_req(local_req),.local_row(local_row),
        .local_be(local_be),.local_din(local_din),.local_grant(local_grant),.local_dout(local_dout)
    );
endmodule
