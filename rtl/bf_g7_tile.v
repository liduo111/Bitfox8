// One 16 KiB operand store. Eight banks feed eight distinct rows in
// parallel. A bank holds sixteen 128-byte rows. The two 64-bit halves
// can be written at different addresses, including across a row boundary
// in a dense 24-byte matrix. No host padding or transpose stage is needed.
module bf_g7_tile(
    input wire clk,start,
    input wire fill,seal,input wire [127:0] line,input wire [4:0] width8,
    input wire [6:0] row0,row1,input wire [3:0] part0,part1,
    input wire insert,input wire [511:0] packed_bytes,
    input wire read,row_view,input wire [3:0] group,input wire [4:0] word_index,
    output wire [4:0] columns8,output wire [3:0] height,
    output wire [255:0] column,output wire [511:0] block8
);
    // A descriptor becomes visible only after the complete group has
    // landed. Missing rows of the last group read as zeros. PACK at
    // position zero begins a fresh group and every append is checked.
    reg [15:0] known;
    reg [8:0] shape[0:15];
    wire [3:0] update=insert ? group : row1[6:3];
    wire [4:0] extent={1'b0,word_index[4:1]}+1'b1;
    always @(posedge clk)begin
        if(start)known<=0;
        else if(insert || (fill && seal))begin
            known<=known | (16'd1<<update);
            shape[update]<=insert ? {extent,4'd8} : {width8,({1'b0,row1[2:0]}+4'd1)};
        end
    end
    wire [8:0] descriptor=(|(known & (16'd1<<group))) ? shape[group] : 9'd0;
    assign columns8=descriptor[8:4];
    assign height=descriptor[3:0];
    reg [3:0] active_rows;
    reg half,high,show_rows;
    always @(posedge clk)if(read)begin
        active_rows<=height;show_rows<=row_view;
        half<=word_index[1];high<=word_index[0];
    end
    wire [6:0] read_row={group,word_index[4:2]};
    wire [6:0] cell0={row0[6:3],part0[3:1]},cell1={row1[6:3],part1[3:1]};
    // Reduce bytes as the two halves arrive. Each row has one bank.
    // Appends accumulate, while part zero discards old contents. The
    // descriptor masks partial groups and invalidates all rows on launch.
    function automatic [7:0] reduce8(input [63:0] v);
        reduce8=v[7:0]|v[15:8]|v[23:16]|v[31:24]|
                v[39:32]|v[47:40]|v[55:48]|v[63:56];
    endfunction
    wire [7:0] lo=reduce8(line[63:0]),hi=reduce8(line[127:64]);
    genvar i;
    generate for(i=0;i<8;i=i+1)begin: bank
        wire put0=fill && row0[2:0]==i;
        wire put1=fill && row1[2:0]==i;
        wire [3:0] target=insert ? group : put0 ? row0[6:3] : row1[6:3];
        wire fresh=insert ? word_index==0 : (put0 && part0==0) || (put1 && part1==0);
        wire [7:0] incoming=insert ? reduce8(packed_bytes[64*i+:64]) :
                                     (put0 ? lo : 8'b0) | (put1 ? hi : 8'b0);
        (* ram_style="distributed" *) reg [7:0] summary[0:15];
        reg [7:0] summary_q;
        always @(posedge clk)begin
            if(insert || put0 || put1)summary[target]<=incoming | (fresh ? 8'b0 : summary[target]);
            if(read)summary_q<=summary[group];
        end
        wire push_e=insert && !word_index[1];
        wire push_o=insert && word_index[1];
        wire we=push_e || (put0 && !part0[0]) || (put1 && !part1[0]);
        wire wo=push_o || (put0 &&  part0[0]) || (put1 &&  part1[0]);
        wire first_e=put0 && !part0[0];
        wire first_o=put0 &&  part0[0];
        wire [6:0] ae=push_e ? read_row : first_e ? cell0 : cell1;
        wire [6:0] ao=push_o ? read_row : first_o ? cell0 : cell1;
        wire [63:0] de=push_e ? packed_bytes[64*i+:64] : first_e ? line[63:0] : line[127:64];
        wire [63:0] odd_data=push_o ? packed_bytes[64*i+:64] : first_o ? line[63:0] : line[127:64];
        (* ram_style="block" *) reg [63:0] even[0:127],odd[0:127];
        reg [63:0] even_q,odd_q;
        always @(posedge clk)begin
            if(we)even[ae]<=de;
            if(wo)odd[ao]<=odd_data;
            if(read)begin even_q<=even[read_row];odd_q<=odd[read_row];end
        end
        wire [63:0] chunk=active_rows>i ? (half ? odd_q : even_q) : 64'd0;
        assign column[32*i+:32]=high ? chunk[63:32] : chunk[31:0];
        assign block8[64*i+:64]=show_rows ? {8{active_rows>i ? summary_q : 8'd0}} : chunk;
    end endgenerate
endmodule
