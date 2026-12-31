// Optional B32 M76 interface. Named connections keep all three layers
// identical. Tie inactive valid/request inputs low. The classic B8 top
// and the M76=0 compatibility profile never drive a DDR request.
`ifndef BF_M76_PINS_VH
`define BF_M76_PINS_VH
`define BF_M76_PEER_PORTS \
    input wire [2:0] peer_valid, input wire [5:0] peer_op, input wire [47:0] peer_word, \
    input wire [95:0] peer_din, input wire [11:0] peer_be, output wire [2:0] peer_ready, \
    output wire [95:0] peer_dout,
`define BF_M76_PEER_LINK \
    .peer_valid(peer_valid), .peer_op(peer_op), .peer_word(peer_word), \
    .peer_din(peer_din), .peer_be(peer_be), .peer_ready(peer_ready), \
    .peer_dout(peer_dout),
`define BF_M76_PEER_IDLE \
    assign peer_ready=0; assign peer_dout=0;
`define BF_M76_TILE_PORTS \
    input wire [7:0] tile_rd,tile_wr, input wire [10:0] tile_ra,tile_wa, \
    input wire [127:0] tile_be, input wire [1023:0] tile_data, \
    output wire [7:0] tile_rgrant,tile_wgrant, output wire [1023:0] tile_value,
`define BF_M76_TILE_LINK \
    .tile_rd(tile_rd), .tile_wr(tile_wr), .tile_ra(tile_ra), .tile_wa(tile_wa), \
    .tile_be(tile_be), .tile_data(tile_data), .tile_rgrant(tile_rgrant), \
    .tile_wgrant(tile_wgrant), .tile_value(tile_value),
`define BF_M76_TILE_IDLE \
    assign tile_rgrant=0; assign tile_wgrant=0; assign tile_value=0;
`define BF_M76_DDR_PORTS \
    input wire ddr_clk, output wire ddr_resetn, output wire [3:0] m_ddr_arid, \
    output wire [31:0] m_ddr_araddr, output wire [7:0] m_ddr_arlen, \
    output wire [2:0] m_ddr_arsize, output wire [1:0] m_ddr_arburst, \
    output wire m_ddr_arlock, output wire [3:0] m_ddr_arcache, \
    output wire [2:0] m_ddr_arprot, output wire [3:0] m_ddr_arqos, \
    output wire m_ddr_arvalid, input wire m_ddr_arready, input wire [3:0] m_ddr_rid, \
    input wire [511:0] m_ddr_rdata, input wire [1:0] m_ddr_rresp, \
    input wire m_ddr_rlast,m_ddr_rvalid, output wire m_ddr_rready, \
    output wire [3:0] m_ddr_awid, output wire [31:0] m_ddr_awaddr, \
    output wire [7:0] m_ddr_awlen, output wire [2:0] m_ddr_awsize, \
    output wire [1:0] m_ddr_awburst, output wire m_ddr_awlock, \
    output wire [3:0] m_ddr_awcache, output wire [2:0] m_ddr_awprot, \
    output wire [3:0] m_ddr_awqos, output wire m_ddr_awvalid, input wire m_ddr_awready, \
    output wire [511:0] m_ddr_wdata, output wire [63:0] m_ddr_wstrb, \
    output wire m_ddr_wlast,m_ddr_wvalid, input wire m_ddr_wready, \
    input wire [3:0] m_ddr_bid, input wire [1:0] m_ddr_bresp, input wire m_ddr_bvalid, \
    output wire m_ddr_bready,
`define BF_M76_DDR_LINK \
    .ddr_clk(ddr_clk), .ddr_resetn(ddr_resetn), .m_ddr_arid(m_ddr_arid), \
    .m_ddr_araddr(m_ddr_araddr), .m_ddr_arlen(m_ddr_arlen), .m_ddr_arsize(m_ddr_arsize), \
    .m_ddr_arburst(m_ddr_arburst), .m_ddr_arlock(m_ddr_arlock), \
    .m_ddr_arcache(m_ddr_arcache), .m_ddr_arprot(m_ddr_arprot), .m_ddr_arqos(m_ddr_arqos), \
    .m_ddr_arvalid(m_ddr_arvalid), .m_ddr_arready(m_ddr_arready), .m_ddr_rid(m_ddr_rid), \
    .m_ddr_rdata(m_ddr_rdata), .m_ddr_rresp(m_ddr_rresp), .m_ddr_rlast(m_ddr_rlast), \
    .m_ddr_rvalid(m_ddr_rvalid), .m_ddr_rready(m_ddr_rready), .m_ddr_awid(m_ddr_awid), \
    .m_ddr_awaddr(m_ddr_awaddr), .m_ddr_awlen(m_ddr_awlen), .m_ddr_awsize(m_ddr_awsize), \
    .m_ddr_awburst(m_ddr_awburst), .m_ddr_awlock(m_ddr_awlock), \
    .m_ddr_awcache(m_ddr_awcache), .m_ddr_awprot(m_ddr_awprot), .m_ddr_awqos(m_ddr_awqos), \
    .m_ddr_awvalid(m_ddr_awvalid), .m_ddr_awready(m_ddr_awready), \
    .m_ddr_wdata(m_ddr_wdata), .m_ddr_wstrb(m_ddr_wstrb), .m_ddr_wlast(m_ddr_wlast), \
    .m_ddr_wvalid(m_ddr_wvalid), .m_ddr_wready(m_ddr_wready), .m_ddr_bid(m_ddr_bid), \
    .m_ddr_bresp(m_ddr_bresp), .m_ddr_bvalid(m_ddr_bvalid), .m_ddr_bready(m_ddr_bready),
`define BF_M76_DDR_IDLE \
    assign ddr_resetn=0; assign m_ddr_arid=0; assign m_ddr_araddr=0; assign m_ddr_arlen=0; \
    assign m_ddr_arsize=0; assign m_ddr_arburst=0; assign m_ddr_arlock=0; \
    assign m_ddr_arcache=0; assign m_ddr_arprot=0; assign m_ddr_arqos=0; \
    assign m_ddr_arvalid=0; assign m_ddr_rready=0; assign m_ddr_awid=0; \
    assign m_ddr_awaddr=0; assign m_ddr_awlen=0; assign m_ddr_awsize=0; \
    assign m_ddr_awburst=0; assign m_ddr_awlock=0; assign m_ddr_awcache=0; \
    assign m_ddr_awprot=0; assign m_ddr_awqos=0; assign m_ddr_awvalid=0; \
    assign m_ddr_wdata=0; assign m_ddr_wstrb=0; assign m_ddr_wlast=0; \
    assign m_ddr_wvalid=0; assign m_ddr_bready=0;
`define BF_M76_PROBE_PORTS \
    output wire [3:0] m76_busy,m76_irq, output wire [255:0] m76_events,
`define BF_M76_PROBE_LINK \
    .m76_busy(m76_busy), .m76_irq(m76_irq), .m76_events(m76_events),
`define BF_M76_PROBE_IDLE \
    assign m76_busy=0; assign m76_irq=0; assign m76_events=0;
`define BF_M76_PORTS `BF_M76_PEER_PORTS `BF_M76_TILE_PORTS `BF_M76_DDR_PORTS `BF_M76_PROBE_PORTS
`define BF_M76_LINK `BF_M76_PEER_LINK `BF_M76_TILE_LINK `BF_M76_DDR_LINK `BF_M76_PROBE_LINK
`define BF_M76_IDLE `BF_M76_PEER_IDLE `BF_M76_TILE_IDLE `BF_M76_DDR_IDLE `BF_M76_PROBE_IDLE
`endif
