// Private 16 KiB SRAM in four synchronous byte banks. Scrub one word
// per clock on each launch. An aligned read is acknowledged one cycle
// after issue; stores and write strobes are applied on retirement.
module b32_sram(
    input wire clk,reset,clear,input wire [11:0] clear_pos,
    input wire req,wr,input wire [11:0] address,input wire [3:0] lanes,
    input wire [31:0] wdata,output wire ack,output reg [31:0] rdata
);
    (* ram_style="block" *) reg [7:0] b0[0:4095],b1[0:4095],b2[0:4095],b3[0:4095];
    reg pending;
    wire [11:0] addr=clear ? clear_pos : address;
    wire [3:0] strb=clear ? 4'hf : req && wr && !reset ? lanes : 4'd0;
    wire [31:0] data=clear ? 32'd0 : wdata;
    assign ack=req && (wr || pending);
    always @(posedge clk)begin
        pending<=!reset && !clear && req && !wr && !pending;
        if(strb[0])b0[addr]<=data[7:0];
        if(strb[1])b1[addr]<=data[15:8];
        if(strb[2])b2[addr]<=data[23:16];
        if(strb[3])b3[addr]<=data[31:24];
        if(req && !wr && !pending)rdata<={b3[address],b2[address],b1[address],b0[address]};
    end
endmodule
