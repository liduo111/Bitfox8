// One programmable RGB888 fragment instruction, shared by the 8-lane
// pipeline and the compiled single-pixel debugger. No floating point.
// [31:28] opcode | [27] dst | [26:23] src0 | [22:19] src1 |
// [18:16] predicate | [15:0] RGB565 literal (MIX uses the low byte).
module bf_channel(
    input wire [3:0] op,input wire [7:0] a,b,old,weight,output reg [7:0] result
);
    wire [7:0] distance=a>=b?a-b:b-a;
    wire [7:0] x=op==6?distance:a;
    wire [7:0] y=op==6?weight:b;
    wire [15:0] product=x*y;
    // Round product/255 to nearest. MIX interpolates toward the second source.
    wire [15:0] biased=product+16'd128;
    wire [15:0] rounded=biased+{8'd0,biased[15:8]};
    wire [7:0] scaled=rounded[15:8];
    wire [8:0] sum=op==5?{1'b0,old}+scaled:{1'b0,a}+b;
    always @*begin
        case(op)
            1:result=a;
            2,5:result=sum[8]?8'hff:sum[7:0];
            3:result=a>=b?a-b:0;
            4:result=scaled;
            6:result=a>=b?a-scaled:a+scaled;
            7:result=product[15]?8'hff:product[14:7];
            8:result=a<b?a:b;
            9:result=a>b?a:b;
            10:result=distance;
            11:result=a^b;
            12:result=a&b;
            13:result=~a;
            15:result=a>=b?255:0;
            default:result=old;
        endcase
    end
endmodule

// Only the source image, coordinates and timestamp affect these values.
// Carry them with each fragment, including through the feedback loop.
// Shift-add constants keep the multipliers for programmable RGB work.
module bf_inputs6(
    input wire [8:0] x,input wire [7:0] y,time_id,input wire [23:0] src,
    output wire [47:0] params
);
    wire [9:0] sum={2'd0,src[23:16]}+{1'd0,src[15:8],1'b0}+{2'd0,src[7:0]}+10'd2;
    wire [7:0] luma=sum[9:2];
    wire [15:0] ix={7'd0,x},iy={8'd0,y};
    wire [15:0] xpos=((ix<<7)+(ix<<6))+((ix<<3)+(ix<<2))+ix;
    wire [15:0] ypos=((iy<<7)+(iy<<5))+((iy<<3)+(iy<<1))+iy;
    wire [7:0] u=xpos[15:8],v=ypos[14:7];
    wire [7:0] du=u<128 ? 8'd127-u : u-8'd128;
    wire [7:0] dv=v<128 ? 8'd127-v : v-8'd128;
    wire [7:0] light=8'd255-du-dv;
    wire [7:0] phase=x[7:0]+{y[6:0],1'b0}+{time_id[5:0],2'b0};
    wire [7:0] wave=phase[7]?{~phase[6:0],1'b1}:{phase[6:0],1'b0};
    wire [7:0] seed=x[7:0]^{y[2:0],y[7:3]}^time_id^{8{x[8]}};
    wire [7:0] grain=(seed*8'd73)^{seed[4:0],seed[7:5]};
    assign params={u,v,wave,luma,light,grain};
endmodule

// Single-pixel entry used by the register debugger.
module bf_fragment(
    input wire clk,enable,input wire [31:0] insn,
    input wire [8:0] x,input wire [7:0] y,time_id,input wire covered,
    input wire [23:0] src,a,b,output wire [23:0] na,nb
);
    wire [47:0] params;
    bf_inputs6 attr(x,y,time_id,src,params);
    bf_operator6 op(clk,enable,insn,x[2],y[2],y[0],time_id,covered,src,params,a,b,na,nb);
endmodule

module bf_operator6(
    input wire clk,enable,input wire [31:0] insn,
    input wire x2,y2,odd,input wire [7:0] time_id,input wire covered,
    input wire [23:0] src,input wire [47:0] params,
    input wire [23:0] a,b,output reg [23:0] na,nb
);
    wire [7:0] u,v,wave,luma,light,grain;
    assign {u,v,wave,luma,light,grain}=params;
    wire [3:0] op=insn[31:28];
    wire dst=insn[27];
    wire [23:0] literal={insn[15:11],insn[15:13],insn[10:5],insn[10:9],insn[4:0],insn[4:2]};
    function [23:0] pick(input [3:0] index,input [23:0] aa,bb,orig,k,
        input [7:0] xx,yy,stamp,w,lum,fall,noise);
        begin
            case(index)
                0:pick=aa;1:pick=bb;2:pick=orig;3:pick=k;
                4:pick={3{xx}};5:pick={3{yy}};6:pick={3{stamp}};7:pick={3{w}};
                8:pick={3{lum}};9:pick={3{fall}};10:pick={3{noise}};
                11:pick=24'hffffff;12:pick=0;
                13:pick={3{orig[23:16]}};14:pick={3{orig[15:8]}};
                default:pick={3{orig[7:0]}};
            endcase
        end
    endfunction
    wire [23:0] lhs=pick(insn[26:23],a,b,src,literal,u,v,time_id,wave,luma,light,grain);
    wire [23:0] rhs=pick(insn[22:19],a,b,src,literal,u,v,time_id,wave,luma,light,grain);
    wire [23:0] old=dst?b:a;
    wire [23:0] value;
    genvar k;
    generate for(k=0;k<3;k=k+1)begin: channel
        bf_channel unit(op,lhs[8*k+:8],rhs[8*k+:8],old[8*k+:8],insn[7:0],value[8*k+:8]);
    end endgenerate
    wire [23:0] out_color=op==14 ? {lhs[7:0],lhs[15:8],lhs[23:16]} : value;
    reg execute;
    always @*begin
        case(insn[18:16])
            0:execute=1;
            1:execute=covered;
            2:execute=!covered;
            3:execute=odd;
            4:execute=!odd;
            5:execute=luma>=128;
            6:execute=luma<128;
            default:execute=x2^y2;
        endcase
    end
    always @(posedge clk)if(enable)begin
        na<=execute&&!dst ? out_color : a;
        nb<=execute&&dst ? out_color : b;
    end
endmodule
