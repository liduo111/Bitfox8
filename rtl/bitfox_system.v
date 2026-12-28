// Single-clock integration. Frame output is an active-only write stream.
// step permits one CPU commit per cycle. cart remains constant outside reset.
module bitfox_system(
    input wire clk,reset,step,auto_mode,input wire [1:0] cart,keys,
    output wire busy,valid,output wire [15:0] rgb,
    output wire [8:0] out_x,output wire [7:0] out_y,
    output wire [7:0] pc,a,x,addr,din,dout,
    output wire [15:0] insn,output wire z,c,we,show,halt,ready,commit
);
    wire [7:0] unused;
    bf_soc soc(.clk(clk),.reset(reset),.step(step&&!busy),.auto_mode(auto_mode),
        .cart(cart),.keys(keys),.host_addr(8'b0),.host_data(unused),
        .pc(pc),.a(a),.x(x),.addr(addr),.dout(dout),.din(din),
        .insn(insn),.z(z),.c(c),.we(we),.show(show),.halt(halt),.ready(ready),.commit(commit));
    bf_ppu ppu(clk,reset,cart,show,we,addr,dout,busy,valid,rgb,out_x,out_y);
endmodule
