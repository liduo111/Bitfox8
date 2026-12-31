// CPU-only build. The host occupies M76 pair 4, as in the full system.
// Keep the complete cache, arbiter and memory RTL. No accelerator models
// are needed to simulate the CPU-to-memory critical sections.
`include "bf_q8_pins.vh"
module bf_q8_lab #(parameter integer BIG_MASK=15,CACHE_LEVEL=2,HARTS=4)(
    `BF_Q8_PINS
    `BF_Q8_IO
    output wire [3:0] returning
);
    wire [511:0] lines;
    bf_q8_cluster #(.HARTS(HARTS),.BIG_MASK(BIG_MASK)) cluster(
        .wake_team(1'b0),
        `BF_Q8_LINK
        .ready(ready),.response(response),.lines(lines),
        .device_idle(1'b1),.device_irq(1'b0),.device_bad(1'b1),.device_ready(1'b1),
        .device_result(32'd0),.device_cs(),.device_wr(),.device_addr(),.device_data(),
        .device_mask(),.relaunch(),.local_req(1'b0),.local_wr(1'b0),.local_row(10'd0),
        .local_be(16'd0),.local_din(128'd0),.local_grant(),.local_dout()
    );
    wire [5:0] rg,wg,reply;
    wire [767:0] q;
    assign io_ready=rg[4] || wg[4];
    assign io_reply=reply[4];
    assign io_value=q[512+:128];
    bf_m76_grid #(.CACHE_LEVEL(CACHE_LEVEL)) memory(
        .clk(clk),.reset(reset),.c_valid(access),.c_op(action),.c_word(word_addr),
        .c_be(mask),.c_din(payload),.c_ready(ready),.c_accept(accepted),
        .c_reply(returning),.c_dout(response),.c_lines(lines),
        .l1_hit(l1_hit),.l2_hit(l2_hit),
        .p_rd({1'b0,io_valid && !io_write,4'd0}),.p_wr({1'b0,io_valid && io_write,4'd0}),
        .p_op(12'd0),.p_word({16'd0,io_line,66'd0}),.p_line({14'd0,io_line,56'd0}),
        .p_arg(192'd0),.p_be({16'd0,io_be,64'd0}),.p_data({128'd0,io_data,512'd0}),
        .p_rgrant(rg),.p_wgrant(wg),.p_reply(reply),.p_value(q),
        .v_rd(8'd0),.v_wr(8'd0),.v_ra(24'd0),.v_wa(24'd0),.v_be(128'd0),
        .v_data(1024'd0),.v_rgrant(),.v_wgrant(),.v_value(),
        .t_rd(8'd0),.t_wr(8'd0),.t_ra(11'd0),.t_wa(11'd0),.t_be(128'd0),
        .t_data(1024'd0),.t_rgrant(),.t_wgrant(),.t_value(),
        .reading(reading),.writing(writing),.locked(locked),.merged(merged),.rmw(rmw)
    );
endmodule
