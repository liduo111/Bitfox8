// Binary16 and bfloat16 conversion. Pack rounds directly from binary32.
// Expansion is exact for every finite input, including all subnormals.
module bf_g7_expand(
    input wire [15:0] half,
    input wire bf,
    output wire [31:0] value
);
    wire [4:0] exp=half[14:10];
    wire [9:0] frac=half[9:0];
    wire [3:0] shift=frac[9] ? 1 : frac[8] ? 2 : frac[7] ? 3 : frac[6] ? 4 :
                     frac[5] ? 5 : frac[4] ? 6 : frac[3] ? 7 : frac[2] ? 8 :
                     frac[1] ? 9 : 10;
    wire [9:0] sub=frac<<shift;
    wire [7:0] biased=exp==31 ? 8'hff : exp!=0 ? 8'd112+{3'd0,exp} :
                      frac!=0 ? 8'd113-{4'd0,shift} : 8'd0;
    wire nan=bf ? &half[14:7] && |half[6:0] : &exp && |frac;
    assign value=nan ? 32'h7fc00000 :
                 bf ? {half,16'd0} :
                 {half[15],biased,(exp==0 ? sub : frac),13'd0};
endmodule

module bf_g7_narrow(
    input wire [31:0] value,
    input wire bf,
    output wire [15:0] half
);
    wire [7:0] exp=value[30:23];
    wire [22:0] frac=value[22:0];
    wire nan=&exp && |frac;
    wire up_b=value[15] && (value[16] || |value[14:0]);
    wire [14:0] b=value[30:16]+{14'd0,up_b};
    // A normal half has a 10-bit fraction. Shift smaller inputs down to
    // exponent -14 before the only rounding step, preserving a sticky bit.
    wire [4:0] shift=exp>=113 ? 5'd0 : exp<102 ? 5'd12 : 5'd17-exp[4:0];
    wire [23:0] mant={1'b1,frac};
    wire [23:0] aligned=mant>>shift;
    wire sticky=|(mant & ~(24'hffffff<<shift));
    wire up_h=aligned[12] && (aligned[13] || |aligned[11:0] || sticky);
    wire [4:0] biased=exp<113 ? 5'd0 : exp[4:0]-5'd16;
    wire [14:0] h=exp>142 ? 15'h7c00 :
                  {biased,aligned[22:13]}+{14'd0,up_h};
    assign half=nan ? (bf ? 16'h7fc0 : 16'h7e00) :
                {value[31],bf ? b : h};
endmodule
