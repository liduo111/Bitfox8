// AXI4 manager for a controller's user interface. One ordered ID per
// direction. Physical DDR training, pin timing and refresh belong to IP
// beyond these pins. All memory and MMIO traffic remains on clk.
`include "bf_m76_pins.vh"
module bf_m76_dma #(parameter integer ASYNC_DDR=1)(
    `BF_M76_DDR_PORTS
    input wire fenced,poison,input wire [12:0] published,input wire [11:0] cut,jump,
    output wire [1:0] available,idle,output wire [7:0] errors,
    input wire clk,reset,relaunch,cs,host,wr,input wire [5:0] regno,
    input wire [3:0] lanes,input wire [31:0] payload,
    output wire [31:0] result,output wire bad,output wire [1:0] busy,irq,
    output wire [3:0] rd,wrq,output wire [11:0] ra,wa,output wire [63:0] be,
    output wire [511:0] data,input wire [3:0] rg,wg,input wire [511:0] value
);
    wire ui,drst;
    bf_m76_reset #(.ASYNC(ASYNC_DDR)) reset_bridge(clk,reset,ddr_clk,ui,drst);
    assign ddr_resetn=!drst;
    wire [31:0] load_result,store_result;
    wire rb,wb;
    wire [25:0] araddr,awaddr;
    wire [5:0] arlen,awlen;
    wire arvalid,arready,awvalid,awready;
    wire rvalid,rready,rlast,wrong_rid,wrong_bid;
    wire wvalid,wready,wlast,bvalid,bready;
    wire [1:0] rresp,bresp;
    wire [511:0] rdata,wdata;
    wire [63:0] wstrb;
    assign result=regno[5] ? store_result : load_result;
    assign bad=regno[5] ? wb : rb;
    bf_m76_channel #(.LOAD(1)) ingress(
        .cut(fenced ? cut : 12'd0),.jump(jump),.fenced(1'b0),.poison(1'b0),.published(13'd0),
        .available(available[0]),.idle(idle[0]),.error(errors[3:0]),
        .clk(clk),.reset(reset),.relaunch(relaunch),.cs(cs && !regno[5]),
        .host(host),.wr(wr),.regno(regno[4:0]),.lanes(lanes),.payload(payload),
        .result(load_result),.bad(rb),.busy(busy[0]),.irq(irq[0]),
        .request(wrq),.row(wa),.data(data),.be(be),.grant(wg),.value(512'd0),
        .av(arvalid),.ar(arready),.address(araddr),.len(arlen),
        .rv(rvalid),.rr(rready),.rlast(rlast),.rdata(rdata),.resp(rresp),.id_error(wrong_rid),
        .wv(),.wlast(),.wdata(),.strobe(),.wready(1'b0)
    );
    bf_m76_channel #(.LOAD(0)) egress(
        .cut(12'd0),.jump(12'd0),.fenced(fenced),.poison(poison),.published(published),
        .available(available[1]),.idle(idle[1]),.error(errors[7:4]),
        .clk(clk),.reset(reset),.relaunch(relaunch),.cs(cs && regno[5]),
        .host(host),.wr(wr),.regno(regno[4:0]),.lanes(lanes),.payload(payload),
        .result(store_result),.bad(wb),.busy(busy[1]),.irq(irq[1]),
        .request(rd),.row(ra),.data(),.be(),.grant(rg),.value(value),
        .av(awvalid),.ar(awready),.address(awaddr),.len(awlen),
        .rv(bvalid),.rr(bready),.rlast(1'b0),.rdata(512'd0),.resp(bresp),.id_error(wrong_bid),
        .wv(wvalid),.wlast(wlast),.wdata(wdata),.strobe(wstrb),.wready(wready)
    );

    // Full-width incrementing bursts. No lock, non-cacheable normal
    // memory. Lengths count from zero. Headers cannot cross a 4 KiB page.
    assign m_ddr_arid=0;
    assign m_ddr_awid=1;
    assign m_ddr_arsize=6;
    assign m_ddr_awsize=6;
    assign m_ddr_arburst=1;
    assign m_ddr_awburst=1;
    assign m_ddr_arlock=0;
    assign m_ddr_awlock=0;
    assign m_ddr_arcache=4'b0011;
    assign m_ddr_awcache=4'b0011;
    assign m_ddr_arprot=0;
    assign m_ddr_awprot=0;
    assign m_ddr_arqos=0;
    assign m_ddr_awqos=0;
    assign m_ddr_araddr[5:0]=0;
    assign m_ddr_awaddr[5:0]=0;
    assign m_ddr_arlen[7:6]=0;
    assign m_ddr_awlen[7:6]=0;
    bf_m76_cdc #(.WIDTH(32),.LG(3),.ASYNC(ASYNC_DDR)) read_commands(
        .s_clk(clk),.s_reset(reset),.s_data({araddr,arlen}),.s_valid(arvalid),.s_ready(arready),
        .m_clk(ui),.m_reset(drst),.m_data({m_ddr_araddr[31:6],m_ddr_arlen[5:0]}),
        .m_valid(m_ddr_arvalid),.m_ready(m_ddr_arready)
    );
    bf_m76_cdc #(.WIDTH(32),.LG(3),.ASYNC(ASYNC_DDR)) write_commands(
        .s_clk(clk),.s_reset(reset),.s_data({awaddr,awlen}),.s_valid(awvalid),.s_ready(awready),
        .m_clk(ui),.m_reset(drst),.m_data({m_ddr_awaddr[31:6],m_ddr_awlen[5:0]}),
        .m_valid(m_ddr_awvalid),.m_ready(m_ddr_awready)
    );
    bf_m76_cdc #(.WIDTH(516),.LG(5),.ASYNC(ASYNC_DDR)) read_data(
        .s_clk(ui),.s_reset(drst),.s_data({|m_ddr_rid,m_ddr_rresp,m_ddr_rlast,m_ddr_rdata}),
        .s_valid(m_ddr_rvalid),.s_ready(m_ddr_rready),
        .m_clk(clk),.m_reset(reset),.m_data({wrong_rid,rresp,rlast,rdata}),.m_valid(rvalid),.m_ready(rready)
    );
    bf_m76_cdc #(.WIDTH(577),.LG(5),.ASYNC(ASYNC_DDR)) write_data(
        .s_clk(clk),.s_reset(reset),.s_data({wlast,wstrb,wdata}),.s_valid(wvalid),.s_ready(wready),
        .m_clk(ui),.m_reset(drst),.m_data({m_ddr_wlast,m_ddr_wstrb,m_ddr_wdata}),
        .m_valid(m_ddr_wvalid),.m_ready(m_ddr_wready)
    );
    bf_m76_cdc #(.WIDTH(3),.LG(3),.ASYNC(ASYNC_DDR)) write_responses(
        .s_clk(ui),.s_reset(drst),.s_data({m_ddr_bid!=1,m_ddr_bresp}),.s_valid(m_ddr_bvalid),.s_ready(m_ddr_bready),
        .m_clk(clk),.m_reset(reset),.m_data({wrong_bid,bresp}),.m_valid(bvalid),.m_ready(bready)
    );
endmodule
