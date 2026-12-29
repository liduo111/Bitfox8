// Shared binary32 pipeline. Vector input is sliced into four groups.
// For 8x8 tiles, cycle through four independent rows-of-two. At K+1 the
// result of the same group from K feeds the accumulator directly.
`include "g7_isa.vh"
module bf_g7_fp(
    input wire clk,live,launch,start,matrix,
    input wire [6:0] width,input wire [7:0] op,input wire [5:0] rd,
    input wire [2047:0] va,vb,vc,
    input wire [255:0] left,right,
    input wire [3:0] group_a,group_b,
    output reg [3:0] held_a,held_b,
    output reg computing,
    output wire tile_read,output wire [4:0] tile_index,
    output wire occupied,feed,retire,last_beat,
    output wire [5:0] dest,output wire [2047:0] data
);
    reg [1:0] index;
    reg [1535:0] rest_a,rest_b,rest_c;
    reg [511:0] seed0;
    reg [5:0] held_tag;
    reg [7:0] held_op;
    reg [7:0] step,last;
    reg [3:0] valid;
    reg [8:0] pipe0,pipe1,pipe2,pipe3;
    reg [511:0] p0,p1,p2;
    wire [511:0] result;
    // A second tile may launch its synchronous read on the final feed
    // of the first. The result tag still belongs to the outgoing tile.
    assign last_beat=computing && step==last;
    assign occupied=|index || computing;
    assign feed=live && ((start && !matrix) || occupied);
    wire advance=live && (feed || |valid);
    wire begin_tile=start && matrix;
    assign tile_read=live && (begin_tile || (computing && &step[2:0] && step!=last));
    assign tile_index=begin_tile ? 5'd0 : step[7:3]+5'd1;
    // Broadcast 2 rows of A and 8 rows of B^T per beat. The operand
    // stores deliver two k positions per 32-bit word.
    wire bf=held_op==`G7_BMM || held_op==`G7_BMMA;
    wire [63:0] rows=step[1] ? (step[0] ? left[255:192] : left[191:128]) :
                               (step[0] ? left[127:64] : left[63:0]);
    wire [31:0] ax[0:1],by[0:7];
    genvar i;
    generate
        for(i=0;i<2;i=i+1)begin: a_decode
            bf_g7_expand cv(.half(step[2] ? rows[32*i+16+:16] : rows[32*i+:16]),.bf(bf),.value(ax[i]));
        end
        for(i=0;i<8;i=i+1)begin: b_decode
            bf_g7_expand cv(.half(step[2] ? right[32*i+16+:16] : right[32*i+:16]),.bf(bf),.value(by[i]));
        end
    endgenerate
    wire [511:0] a=start ? va[511:0] : rest_a[511:0];
    wire [511:0] b=start ? vb[511:0] : rest_b[511:0];
    wire [511:0] c=start ? vc[511:0] : rest_c[511:0];
    wire [511:0] seed=step[1] ? (step[0] ? rest_c[1535:1024] : rest_c[1023:512]) :
                                (step[0] ? rest_c[511:0] : seed0);
    wire [511:0] partial=|step[7:2] ? result : held_op[0] ? seed : 512'b0;
    wire [7:0] mode=computing ? `G7_VFMA : start ? op : held_op;
    wire [511:0] accum=computing ? partial : c;
    genvar j;
    generate for(j=0;j<16;j=j+1)begin: unit
        bf_g7_fp_lane fpu(.clk(clk),.enable(advance),.op(mode),
            .x(computing ? ax[j/8] : a[j*32+:32]),.y(computing ? by[j%8] : b[j*32+:32]),
            .z(accum[j*32+:32]),.result(result[j*32+:32]));
    end endgenerate
    always @(posedge clk)begin
        if(launch || !live)begin
            index<=0;valid<=0;computing<=0;step<=0;
        end else begin
            if(begin_tile)begin
                step<=0;last<={width[5:0],2'b00}-8'd1;computing<=1;
                held_a<=group_a;held_b<=group_b;seed0<=vc[511:0];
            end else if(computing)begin
                step<=step+1'b1;
                if(step==last)computing<=0;
            end else if(feed)index<=index+1'b1;
            if(start)begin
                held_tag<=rd;held_op<=op;
                rest_a<=va[2047:512];rest_b<=vb[2047:512];rest_c<=vc[2047:512];
            end else if(|index && index!=3)begin
                rest_a<=rest_a>>512;rest_b<=rest_b>>512;rest_c<=rest_c>>512;
            end
            if(advance)begin
                valid<={valid[2:0],feed};
                pipe0<={!computing || step[7:2]==last[7:2],(start && !computing)?rd:held_tag,computing?step[1:0]:index};
                pipe1<=pipe0;pipe2<=pipe1;pipe3<=pipe2;
            end
            if(valid[3] && pipe3[8])case(pipe3[1:0])
                0:p0<=result;
                1:p1<=result;
                2:p2<=result;
                default:begin end
            endcase
        end
    end
    assign dest=pipe3[7:2];
    assign retire=live && valid[3] && pipe3[8] && pipe3[1:0]==3;
    assign data={result,p2,p1,p0};
endmodule
