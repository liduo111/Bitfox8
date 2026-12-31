// Single-issue, in-order arithmetic unit. Results stay valid until the
// core consumes them on the next edge. The B32 baseline retains 32 steps.
module b32_math #(parameter integer FAST=0,SCALAR_DOT=1)(
    input wire clk,reset,issue,
    input wire [7:0] op,
    input wire [31:0] a,b,acc,
    output wire done,output wire [31:0] result,low_product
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
    wire [31:0] rem1=fits ? shifted-den : shifted;
    wire [31:0] second={rem1[30:0],quotient[30]};
    wire fits2=rem1[31] || second>=den;
    wire [31:0] dividend=signed_div && a[31] ? -a : a;
    wire [31:0] divisor=signed_div && b[31] ? -b : b;
    wire [31:0] high_signed=hi-(a[31]?b:32'd0)-(b[31]?a:32'd0);
    wire [31:0] q=(signed_div && (a[31]^b[31]))?-quotient:quotient;
    wire [31:0] r=(signed_div && a[31])?-remainder:remainder;
    assign result=SCALAR_DOT && op==B_DOT8 ? acc+lanes :
                  op==B_MAC ? acc+lo : op==B_MUL ? lo :
                  op==B_MULH ? high_signed : op==B_MULHU ? hi :
                  (op==B_DIV || op==B_DIVU) ? q : r;
    assign done=ready;
    assign low_product=lo;
    always @(posedge clk)begin
        if(reset)begin
            left<=0;ready<=0;
        end else begin
            ready<=0;
            if(issue)begin
                if(op>=B_DIV)begin
                    den<=divisor;
                    if(FAST && (dividend<divisor || divisor==1))begin
                        quotient<=divisor==1 ? dividend : 0;
                        remainder<=divisor==1 ? 0 : dividend;
                        left<=0;ready<=1;
                    end else begin
                        // Skip groups of leading zero pairs. Each subsequent
                        // step appends two quotient bits, including leading 0s.
                        remainder<=0;
                        if(FAST && dividend[31:8]==0)begin left<=4;quotient<=dividend<<24;end
                        else if(FAST && dividend[31:16]==0)begin left<=8;quotient<=dividend<<16;end
                        else if(FAST && dividend[31:24]==0)begin left<=12;quotient<=dividend<<8;end
                        else begin left<=FAST ? 16 : 32;quotient<=dividend;end
                    end
                end else begin
                    lo<=product[31:0];hi<=product[63:32];lanes<=ab+cd;
                    ready<=!(FAST && (op==B_MUL || op==B_MAC));
                end
            end else if(left!=0)begin
                quotient<=FAST ? {quotient[29:0],fits,fits2} : {quotient[30:0],fits};
                remainder<=FAST ? (fits2 ? second-den : second) : rem1;
                left<=left-1'b1;ready<=left==1;
            end
        end
    end
endmodule
