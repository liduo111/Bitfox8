// Shared pin list for the cluster, memory lab and heterogeneous system.
`ifndef BF_Q8_PINS_VH
`define BF_Q8_PINS_VH
`define BF_Q8_PINS \
    input wire clk,reset,cfg_valid, \
    input wire [2:0] cfg_op, \
    input wire [31:0] cfg_data,keys, \
    input wire [3:0] external_irq, \
    output wire cfg_error,published,uploading,busy,done, \
    output wire [14:0] received, \
    output wire [15:0] checksum, \
    output wire [2:0] error, \
    output wire [3:0] team,pending,barrier,dot_issue,vec_load,vec_busy,valid,halted,commit,reg_we,irq_take,show,scene_we, \
    output wire [15:0] fault,reg_dst, \
    output wire [31:0] elapsed,scene_addr,scene_data, \
    output wire [127:0] pc,insn,cycles,retired,stalls,redirects,reg_data, \
    output wire [3:0] access, \
    output wire [7:0] action, \
    output wire [63:0] word_addr, \
    output wire [15:0] mask, \
    output wire [127:0] payload,
`define BF_Q8_LINK \
    .clk(clk),.reset(reset),.cfg_valid(cfg_valid), \
    .cfg_op(cfg_op), \
    .cfg_data(cfg_data),.keys(keys), \
    .external_irq(external_irq), \
    .cfg_error(cfg_error),.published(published),.uploading(uploading),.busy(busy), \
    .done(done), \
    .received(received), \
    .checksum(checksum), \
    .error(error), \
    .team(team),.pending(pending),.barrier(barrier),.dot_issue(dot_issue), \
    .vec_load(vec_load),.vec_busy(vec_busy),.valid(valid),.halted(halted), \
    .commit(commit),.reg_we(reg_we),.irq_take(irq_take),.show(show), \
    .scene_we(scene_we), \
    .fault(fault),.reg_dst(reg_dst), \
    .elapsed(elapsed),.scene_addr(scene_addr),.scene_data(scene_data), \
    .pc(pc),.insn(insn),.cycles(cycles),.retired(retired), \
    .stalls(stalls),.redirects(redirects),.reg_data(reg_data), \
    .access(access), \
    .action(action), \
    .word_addr(word_addr), \
    .mask(mask), \
    .payload(payload),
`define BF_Q8_IO \
    input wire io_valid,io_write, \
    input wire [13:0] io_line, \
    input wire [15:0] io_be, \
    input wire [127:0] io_data, \
    output wire io_ready,io_reply, \
    output wire [127:0] io_value, \
    output wire [3:0] accepted,l1_hit,l2_hit,ready, \
    output wire [127:0] response, \
    output wire [7:0] reading,writing,locked,merged,rmw,
`define BF_Q8_IO_LINK \
    .io_valid(io_valid),.io_write(io_write), \
    .io_line(io_line), \
    .io_be(io_be), \
    .io_data(io_data), \
    .io_ready(io_ready),.io_reply(io_reply), \
    .io_value(io_value), \
    .accepted(accepted),.l1_hit(l1_hit),.l2_hit(l2_hit),.ready(ready), \
    .response(response), \
    .reading(reading),.writing(writing),.locked(locked),.merged(merged), \
    .rmw(rmw),
`endif
