// One synchronous 16-byte port, naturally aligned. Byte enables share
// a row address so FPGA tools can pack the four lanes of each word.
// No content guarantee at reset. A read and a write never share an edge.
module bf_line_ram #(parameter integer ABITS=12)(
    input wire clk,read,
    input wire [ABITS-1:0] row,
    input wire [15:0] be,
    input wire [127:0] din,
    output wire [127:0] dout
);
    genvar i;
    generate for(i=0;i<4;i=i+1)begin: lane
        (* ram_style="block" *) reg [31:0] words[0:(1<<ABITS)-1];
        reg [31:0] q;
        always @(posedge clk) begin
            if(be[4*i])words[row][7:0]<=din[32*i+:8];
            if(be[4*i+1])words[row][15:8]<=din[32*i+8+:8];
            if(be[4*i+2])words[row][23:16]<=din[32*i+16+:8];
            if(be[4*i+3])words[row][31:24]<=din[32*i+24+:8];
            if(read)q<=words[row];
        end
        assign dout[32*i+:32]=q;
    end endgenerate
endmodule
