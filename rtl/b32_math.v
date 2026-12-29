// Single-issue, in-order arithmetic unit. Results stay valid until the
// core consumes them on the next edge. No clocks are skipped in division.
module b32_math(
    input wire clk,reset,issue,
    input wire [7:0] op,
    input wire [31:0] a,b,acc,
    output wire done,output wire [31:0] result
);
    `include "b32_isa.vh"
    // Four signed lanes, reduced in a balanced tree. Accumulate modulo 2^32.
    function [31:0] lane;
        input [7:0] x,y;
        reg signed [15:0] p;
        begin
            p=$signed(x)*$signed(y);
            lane={{16{p[15]}},p};
        end
    endfunction
    wire [31:0] ab=lane(a[7:0],b[7:0])+lane(a[15:8],b[15:8]);
    wire [31:0] cd=lane(a[23:16],b[23:16])+lane(a[31:24],b[31:24]);
    // Use a single 32 x 32 multiplier for low, high, signed high and MAC.
    wire [63:0] product=a*b;
    reg [31:0] lo,hi,lanes;
    reg ready;
    reg [5:0] left;
    reg [31:0] quotient,remainder,den;
    wire signed_div=op==B_DIV || op==B_REM;
    wire [31:0] shifted={remainder[30:0],quotient[31]};
    wire fits=remainder[31] || shifted>=den;
    wire [31:0] high_signed=hi-(a[31]?b:32'd0)-(b[31]?a:32'd0);
    wire [31:0] q=(signed_div && (a[31]^b[31]))?-quotient:quotient;
    wire [31:0] r=(signed_div && a[31])?-remainder:remainder;
    assign result=op==B_DOT8 ? acc+lanes :
                  op==B_MAC ? acc+lo : op==B_MUL ? lo :
                  op==B_MULH ? high_signed : op==B_MULHU ? hi :
                  (op==B_DIV || op==B_DIVU) ? q : r;
    assign done=ready;
    always @(posedge clk)begin
        if(reset)begin
            left<=0;ready<=0;
        end else begin
            ready<=0;
            if(issue)begin
                if(op>=B_DIV)begin
                    quotient<=signed_div&&a[31] ? -a : a;
                    den<=signed_div&&b[31] ? -b : b;
                    remainder<=0;left<=32;
                end else begin
                    lo<=product[31:0];hi<=product[63:32];lanes<=ab+cd;
                    ready<=1;
                end
            end else if(left!=0)begin
                quotient<={quotient[30:0],fits};
                remainder<=fits ? shifted-den : shifted;
                left<=left-1'b1;ready<=left==1;
            end
        end
    end
endmodule
