// A coalesced reader and an independent, posted 2D writer. Addresses
// are byte offsets into shared SRAM. Native requests use word indices.
// Control checks all bounds before firing either descriptor.
`include "g7_isa.vh"
module bf_g7_lsu(
    input wire clk,start,live,
    input wire issue_read,issue_store,input wire [7:0] op,
    input wire [1:0] wave,input wire [3:0] dest,
    input wire [31:0] a,b,d,input wire [4:0] width8,input wire [10:0] lines,
    input wire [63:0] predicate,input wire [2047:0] vector_data,
    output reg reading,writing,output reg [1:0] reader,
    output wire loading,loading_b,output reg [3:0] fill_lo,fill_hi,
    output reg [3:0] target,output wire finish_read,scalar_result,vector_result,
    output wire [31:0] scalar,output wire [2047:0] vector_out,
    output wire fill_a,fill_b,seal,output reg [4:0] row_width,
    output reg [6:0] row0,row1,output reg [3:0] part0,part1,
    output wire [1:0] request,output wire [1:0] read_op,
    output wire [31:0] word_addr,output wire [15:0] enables,
    output wire [31:0] operand,output wire [127:0] store_data,
    input wire [1:0] grant,input wire reply,input wire [127:0] line
);
    reg [7:0] kind;
    reg [15:0] source;
    reg [10:0] left;
    reg [31:0] arg;
    reg [6:0] cursor_row;
    reg [3:0] cursor_part;
    reg last,returning;
    reg [3:0] portion,slot;
    reg deliver;
    reg [127:0] buffer[0:15];
    wire is_tile=kind==`G7_LDA || kind==`G7_LDB;
    wire [7:0] final_row=b[7:0]-8'd1;
    assign loading=reading && is_tile;
    assign loading_b=kind==`G7_LDB;
    wire is_vector=kind==`G7_VLD || kind==`G7_VLD8;
    assign request[0]=live && reading && left!=0;
    assign read_op=kind==`G7_ATADD ? 2'd2 : kind==`G7_SWAP ? 2'd3 : 2'd0;
    assign word_addr[15:0]=source;
    assign operand=arg;
    wire take=request[0] && grant[0];
    wire arrive=live && returning && reply;
    wire final_line=arrive && last;
    assign finish_read=reading && (is_vector ? deliver : final_line);
    assign scalar_result=finish_read && !is_vector && !is_tile;
    assign vector_result=finish_read && is_vector;
    assign scalar=source[1:0]==0 ? line[31:0] : source[1:0]==1 ? line[63:32] :
                  source[1:0]==2 ? line[95:64] : line[127:96];
    assign fill_a=arrive && kind==`G7_LDA;
    assign fill_b=arrive && kind==`G7_LDB;
    wire cross0={1'b0,cursor_part}+5'd1==row_width;
    wire [3:0] col1=cross0 ? 4'd0 : cursor_part+1'b1;
    wire [6:0] r1=cursor_row+{6'd0,cross0};
    wire cross1={1'b0,col1}+5'd1==row_width;
    assign seal=last || (row1[2:0]==7 && {1'b0,part1}+5'd1==row_width);
    genvar j;
    generate for(j=0;j<16;j=j+1)begin: collect
        assign vector_out[128*j+:128]=kind==`G7_VLD8 ? buffer[j%2] : buffer[j];
    end endgenerate
    always @(posedge clk)begin
        if(start || !live)begin
            reading<=0;returning<=0;deliver<=0;kind<=0;reader<=0;
        end else if(issue_read)begin
            reading<=1;kind<=op;source<=a[17:2];arg<=b;
            fill_lo<=d[3:0];fill_hi<=d[3:0]+final_row[6:3];
            reader<=wave;target<=dest;portion<=0;
            cursor_row<={d[3:0],3'd0};cursor_part<=0;row_width<=width8;
            left<=op==`G7_LDA || op==`G7_LDB ? lines :
                  op==`G7_VLD ? 11'd16 : op==`G7_VLD8 ? 11'd2 : 11'd1;
        end else if(reading)begin
            returning<=take;
            if(take)begin
                source<=source+16'd4;left<=left-1'b1;last<=left==1;
                slot<=portion;portion<=portion+1'b1;
                row0<=cursor_row;row1<=r1;part0<=cursor_part;part1<=col1;
                cursor_row<=r1+{6'd0,cross1};cursor_part<=cross1 ? 4'd0 : col1+1'b1;
            end
            if(arrive && is_vector)buffer[slot]<=line;
            deliver<=final_line && is_vector;
            if(finish_read)reading<=0;
        end
    end

    // Latch the entire source and mask on issue. A wave can immediately
    // reuse its registers. A zero-mask line advances without a bus access.
    reg [13:0] base,step;
    reg [3:0] pos;
    reg single;
    reg [127:0] data[0:15];
    reg [3:0] mask[0:15];
    wire [3:0] select=mask[0];
    assign enables={{4{select[3]}},{4{select[2]}},{4{select[1]}},{4{select[0]}}};
    assign request[1]=live && writing && |select;
    assign word_addr[31:16]={base+{13'd0,pos[0]},2'd0};
    assign store_data=data[0];
    wire advance=live && writing && (!(|select) || grant[1]);
    always @(posedge clk)begin
        if(start || !live)writing<=0;
        else if(issue_store)begin
            writing<=1;single<=op==`G7_ST;
            base<=a[17:4];step<=b==0 ? 14'd2 : b[17:4];pos<=0;
        end else if(advance)begin
            if(pos[0])base<=base+step;
            pos<=pos+1'b1;
            if(pos==15 || single)writing<=0;
        end
    end
    generate for(j=0;j<16;j=j+1)begin: launch
        wire [127:0] following;
        wire [3:0] next_mask;
        if(j<15)begin: more
            assign following=data[j+1];
            assign next_mask=mask[j+1];
        end else begin: tail
            assign following=0;assign next_mask=0;
        end
        always @(posedge clk)begin
            if(issue_store)begin
                data[j]<=j==0 && op==`G7_ST ? {4{d}} : vector_data[128*j+:128];
                mask[j]<=j==0 && op==`G7_ST ? (4'd1<<a[3:2]) :
                         op==`G7_STP ? predicate[4*j+:4] : 4'hf;
            end else if(advance)begin
                data[j]<=following;mask[j]<=next_mask;
            end
        end
    end endgenerate
endmodule
