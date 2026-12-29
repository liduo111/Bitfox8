// One pipelined binary32 lane. Four stages, one result per clock.
// RNE including subnormals. Invalid arithmetic canonicalizes to 7fc00000.
// The product keeps all 48 bits until the addend is aligned and combined.
`include "g7_isa.vh"
module bf_g7_fp_lane(
    input wire clk,enable,
    input wire [7:0] op,
    input wire [31:0] x,y,z,
    output wire [31:0] result
);
    localparam [31:0] NAN32=32'h7fc00000;
    // Exponents are biased by an additional 127 until after alignment.
    // Unnormalized subnormal significands use encoded exponent 1.
    wire add=op==`G7_VFADD || op==`G7_VFSUB;
    wire itof=op==`G7_VITOF;
    wire [31:0] a=x,b=add ? 32'h3f800000 : y;
    wire psign=a[31]^b[31];
    wire [31:0] c=add ? {y[31]^(op==`G7_VFSUB),y[30:0]} :
                  op==`G7_VFMA ? z : {psign,31'b0};
    wire [7:0] ea=a[30:23],eb=b[30:23],ec=c[30:23];
    wire [23:0] ma={|ea,a[22:0]},mb={|eb,b[22:0]},mc={|ec,c[22:0]};
    wire [8:0] pe={1'b0,(|ea ? ea : 8'd1)}+{1'b0,(|eb ? eb : 8'd1)};
    wire [8:0] ce={1'b0,(|ec ? ec : 8'd1)}+9'd127;
    wire [31:0] magnitude=x[31] ? -x : x;

    wire anan=&ea && |a[22:0],bnan=&eb && |b[22:0],cnan=&ec && |c[22:0];
    wire pinf=&ea || &eb;
    wire invalid=anan || bnan || cnan || (&ea && !mb) || (&eb && !ma) ||
                 (pinf && &ec && psign!=c[31]);
    wire [31:0] exceptional=invalid ? NAN32 : {pinf ? psign : c[31],8'hff,23'd0};
    // Numeric comparison and minimumNumber / maximumNumber.
    wire ynan=&y[30:23] && |y[22:0];
    wire ordered=!(anan || ynan);
    wire zeros=!(|x[30:0]) && !(|y[30:0]);
    wire equal=x==y || zeros;
    wire less=!equal && (x[31]!=y[31] ? x[31] :
              x[31] ? x[30:0]>y[30:0] : x[30:0]<y[30:0]);
    wire take_x=op==`G7_VFMIN ? less : !less;
    wire [31:0] extreme=anan ? (ynan ? NAN32 : y) : ynan ? x : zeros ?
                       {op==`G7_VFMIN ? x[31]|y[31] : x[31]&y[31],31'b0} : take_x ? x : y;
    // Truncate toward zero. Saturate both endpoints. NaN converts to zero.
    wire [31:0] integer_bits={ma,8'd0}>>(8'd158-ea);
    wire [31:0] converted=anan || ea<127 ? 0 :
                   ea>=158 ? (x[31] ? 32'h80000000 : 32'h7fffffff) :
                   x[31] ? -integer_bits : integer_bits;
    wire cmp=op==`G7_VFEQ || op==`G7_VFLT || op==`G7_VFLE;
    wire cast=op>=`G7_VPKH && op<=`G7_VHIB;
    wire [31:0] expanded;
    wire [15:0] half_lo,half_hi;
    bf_g7_expand expand(.half(op[0] ? x[31:16] : x[15:0]),.bf(op[2]),.value(expanded));
    bf_g7_narrow pack_lo(.value(x),.bf(op[0]),.half(half_lo));
    bf_g7_narrow pack_hi(.value(y),.bf(op[0]),.half(half_hi));
    wire [31:0] cast_result=op<=`G7_VPKB ? {half_hi,half_lo} : expanded;
    wire bypass=cast || op==`G7_VFTOI || cmp || op==`G7_VFMAX || op==`G7_VFMIN ||
                (!itof && (pinf || &ec));
    wire [31:0] other=cast ? cast_result : op==`G7_VFTOI ? converted :
                   cmp ? {31'd0,ordered && (op==`G7_VFEQ ? equal : op==`G7_VFLT ? less : less || equal)} :
                   op==`G7_VFMAX || op==`G7_VFMIN ? extreme : exceptional;

    reg [47:0] product;
    reg [23:0] addend;
    reg [8:0] ep1,ec1;
    reg sp1,sc1;
    reg [32:0] special1,special2,special3,special4;
    // The 32-bit integer's bit 31 occupies significand position 46.
    always @(posedge clk)if(enable)begin
        product<=itof ? {1'b0,magnitude,15'd0} : ma*mb;
        addend<=itof ? 24'd0 : mc;
        // A zero multiplicand carries no exponent. Align to the addend.
        ep1<=itof ? 9'd285 : !ma || !mb ? 9'd128 : pe;
        ec1<=itof ? 9'd128 : ce;
        sp1<=itof ? x[31] : psign;
        sc1<=itof ? 1'b0 : c[31];
        special1<={bypass,other};
    end

    // Align once. Jam all discarded bits into bit zero for the final tie.
    wire [51:0] p={1'b0,product,3'b0},q={2'b0,addend,26'b0};
    wire swap=ep1<ec1;
    wire [8:0] delta=swap ? ec1-ep1 : ep1-ec1;
    wire [5:0] sh=delta>52 ? 6'd52 : delta[5:0];
    wire [51:0] small_m=swap ? p : q;
    wire [51:0] shifted=small_m>>sh;
    wire lost=|(small_m & ~(52'hfffffffffffff<<sh));
    reg [51:0] left2,right2;
    reg sign2,other2;
    reg [8:0] exp2;
    always @(posedge clk)if(enable)begin
        left2<=swap ? q : p;
        right2<={shifted[51:1],shifted[0]|lost};
        exp2<=(swap ? ec1 : ep1)-9'd127;
        sign2<=swap ? sc1 : sp1;
        other2<=swap ? sp1 : sc1;
        special2<=special1;
    end

    wire opposite=sign2!=other2;
    wire small_left=left2<right2;
    wire [51:0] combined=opposite ?
                 (small_left ? right2-left2 : left2-right2) : left2+right2;
    reg [51:0] sum;
    reg sign3;
    reg [8:0] exp3;
    always @(posedge clk)if(enable)begin
        sum<=combined;
        sign3<=opposite && left2==right2 ? 1'b0 : opposite && small_left ? other2 : sign2;
        exp3<=exp2;
        special3<=special2;
    end

    // Balanced leading-one tree. Keep subnormals at exponent 1.
    function [5:0] top_bit;
        input [51:0] u;
        reg [31:0] m;
        reg [15:0] h;
        reg [7:0] o;
        reg [3:0] n;
        reg [1:0] t;
        begin
            top_bit[5]=|u[51:32];m=top_bit[5] ? {12'd0,u[51:32]} : u[31:0];
            top_bit[4]=|m[31:16];h=top_bit[4] ? m[31:16] : m[15:0];
            top_bit[3]=|h[15:8];o=top_bit[3] ? h[15:8] : h[7:0];
            top_bit[2]=|o[7:4];n=top_bit[2] ? o[7:4] : o[3:0];
            top_bit[1]=|n[3:2];t=top_bit[1] ? n[3:2] : n[1:0];
            top_bit[0]=t[1];
        end
    endfunction
    wire [5:0] high=top_bit(sum);
    wire [5:0] desired=6'd49-high;
    wire [5:0] lshift=exp3>{3'd0,desired} ? desired : exp3[5:0]-6'd1;
    wire [51:0] norm=high==51 ? sum>>2 : high==50 ? sum>>1 : sum<<lshift;
    wire extra=high==51 ? |sum[1:0] : high==50 && sum[0];
    wire [8:0] exp_adj=high>49 ? exp3+{3'd0,high}-9'd49 : exp3-{3'd0,lshift};
    reg sign4,round4,empty4;
    reg [8:0] exp4;
    reg [23:0] frac4;
    always @(posedge clk)if(enable)begin
        sign4<=sign3;exp4<=exp_adj;empty4<=!(|sum);
        frac4<=norm[49:26];
        round4<=norm[25] && (norm[26] || |norm[24:0] || extra);
        special4<=special3;
    end
    wire [24:0] rounded={1'b0,frac4}+{24'd0,round4};
    wire [8:0] final_exp=exp4+{8'd0,rounded[24]};
    wire [7:0] field=|rounded[24:23] ? final_exp[7:0] : 8'd0;
    assign result=special4[32] ? special4[31:0] :
                  empty4 ? {sign4,31'd0} :
                  final_exp>=255 ? {sign4,8'hff,23'd0} :
                  {sign4,field,rounded[22:0]};
endmodule
