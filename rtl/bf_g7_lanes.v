// 64 independent integer lanes. Tile and vector instructions share these
// exact multipliers, partial sums, accumulators and architectural registers.
`include "g7_isa.vh"
module bf_g7_dot(
    input wire clk,seed,feed,reduce,accumulate,replace_sum,
    input wire [31:0] lhs,rhs,initial_value,
    output wire [31:0] result
);
    // Signed 8 x 8 -> 16. Four products need 18 bits including +65536.
    wire [15:0] products[0:3];
    genvar b;
    generate for(b=0;b<4;b=b+1)begin: octet
        wire signed [7:0] x=lhs[8*b+:8];
        wire signed [7:0] y=rhs[8*b+:8];
        reg signed [15:0] p;
        always @(posedge clk)if(feed)p<=x*y;
        assign products[b]=p;
    end endgenerate
    wire signed [16:0] lo=$signed(products[0])+$signed(products[1]);
    wire signed [16:0] hi=$signed(products[2])+$signed(products[3]);
    reg signed [17:0] partial;
    reg [31:0] sum;
    always @(posedge clk)begin
        if(reduce)partial<=lo+hi;
        if(seed)sum<=initial_value;
        else if(accumulate)sum<=result;
    end
    // A fresh MM starts at the adder, not at issue. The preceding
    // wave can still be accumulating when this tile starts reading.
    assign result=(replace_sum ? 32'd0 : sum)+{{14{partial[17]}},partial};
endmodule

module bf_g7_lanes(
    input wire clk,
    input wire [5:0] rd_a,rd_b,rd_d,wr_addr,
    input wire use_a,use_b,use_d,write,
    input wire [7:0] op,input wire [11:0] imm,input wire [31:0] scalar,
    input wire [63:0] predicate,output wire [63:0] compare,
    input wire seed,feed,reduce,accumulate,replace_sum,tile,write_dot,write_load,write_unpack,
    input wire [255:0] left,right,
    input wire [2047:0] load_data,input wire [511:0] unpack_data,
    input wire fp_write,input wire [2047:0] fp_data,
    output wire [2047:0] operand_a,operand_b,destination,write_data,output wire [511:0] packed_bytes
);
    wire [31:0] first[0:63];
    wire [31:0] ext={{20{imm[11]}},imm};
    genvar i;
    generate for(i=0;i<64;i=i+1)begin: lane
        // Each context has 16 register slots. Valid bits in the scheduler
        // make a fresh wave see zero without a 4096-word power-up sweep.
        (* ram_style="distributed" *) reg [31:0] vr[0:63];
        always @(posedge clk)if(write)vr[wr_addr]<=write_data[32*i+:32];
        wire [31:0] a=use_a ? vr[rd_a] : 32'd0;
        wire [31:0] b=use_b ? vr[rd_b] : 32'd0;
        wire [31:0] d=use_d ? vr[rd_d] : 32'd0;
        assign first[i]=a;
        assign operand_a[32*i+:32]=a;
        assign operand_b[32*i+:32]=b;
        assign destination[32*i+:32]=d;
        assign packed_bytes[8*i+:8]=d[7:0];
        wire lt=$signed(a)<$signed(b);
        assign compare[i]=op==`G7_PEQ ? a==b : op==`G7_PNE ? a!=b :
                          op==`G7_PLE ? lt || a==b : lt;
        // A six-distance XOR exchange network implements in-wave reductions.
        wire [31:0] peer=imm==1 ? first[i^1] : imm==2 ? first[i^2] :
                         imm==4 ? first[i^4] : imm==8 ? first[i^8] :
                         imm==16 ? first[i^16] : first[i^32];
        wire [31:0] dot;
        bf_g7_dot mac(
            .clk(clk),.seed(seed),.feed(feed),.reduce(reduce),.accumulate(accumulate),
            .replace_sum(replace_sum),.initial_value(d),
            .lhs(tile ? left[32*(i/8)+:32] : a),
            .rhs(tile ? right[32*(i%8)+:32] : b),.result(dot)
        );
        reg [31:0] alu;
        always @* begin
            case(op)
                `G7_VID:alu=i;
                `G7_SPLAT:alu=scalar;
                `G7_VADDI:alu=a+ext;
                `G7_VADD:alu=a+b;
                `G7_VSUB:alu=a-b;
                `G7_VMUL:alu=$signed(a[15:0])*$signed(b[15:0]);
                `G7_VMAX:alu=lt ? b : a;
                `G7_VMIN:alu=lt ? a : b;
                `G7_VAND:alu=a&b;
                `G7_VOR:alu=a|b;
                `G7_VXOR:alu=a^b;
                `G7_VSHL:alu=a<<imm[4:0];
                `G7_VSHR:alu=a>>imm[4:0];
                `G7_VSAR:alu=$signed(a)>>>imm[4:0];
                `G7_VSHX:alu=peer;
                `G7_VSEL:alu=predicate[i] ? a : b;
                `G7_VANDI:alu=a&{20'd0,imm};
                `G7_VXORI:alu=a^{20'd0,imm};
                `G7_VRELU:alu=a[31] ? 32'd0 : a>127 ? 32'd127 : a;
                default:alu=0;
            endcase
        end
        assign write_data[32*i+:32]=fp_write ? fp_data[32*i+:32] : write_dot ? dot : write_load ? load_data[32*i+:32] :
                          write_unpack ? {24'd0,unpack_data[8*i+:8]} : alu;
    end endgenerate
endmodule
