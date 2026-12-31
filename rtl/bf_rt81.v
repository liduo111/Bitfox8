// One opt-in N75 -> G7 -> CPU timeline. Placement is independent of
// matrix dimensions. The producer supplies exclusive 64-byte frontiers,
// the consumer signals a program-chosen aligned word after a store fence.
// No private data, XRAM contents or job codes enter this unit.
module bf_rt81(
    input wire clk,reset,relaunch,cs,wr,host,
    input wire [2:0] index,input wire [3:0] lanes,input wire [31:0] payload,
    output reg [31:0] result,output wire bad,
    input wire n_busy,g_busy,flow_busy,n_start,
    input wire [11:0] origin,wrow,input wire [18:0] bytes,
    input wire publish,input wire [3:0] n_error,
    input wire read_req,write_accept,input wire [11:0] read_block,
    input wire [13:0] write_line,input wire [3:0] write_enable,
    output reg armed,tracking,poison,
    output reg [12:0] published,output wire hold_read,output reg notify
);
    reg [12:0] first,limit;
    reg [13:0] door;
    reg [31:0] waits,posts;
    wire [13:0] bound={2'd0,origin}+{1'd0,bytes[18:6]}+{13'd0,|bytes[5:0]};
    wire [12:0] frontier={1'b0,wrow}+1'b1;
    wire [12:0] block_id={1'b0,read_block};
    // G7 can continue to fetch code arguments, weights and earlier tiles.
    // No read of a partially committed row can enter the M76 arbiter.
    assign hold_read=tracking && read_req && block_id>=published && block_id<limit;
    wire ring=tracking && !poison && write_accept && write_line==door && &write_enable;
    // Configure while both devices are quiescent. A nonzero write arms
    // exactly one producer. Explicit disarm is required before the next.
    assign bad=wr && (index!=0 || lanes!=15 || host || n_busy || g_busy || flow_busy ||
                    (payload!=0 && (armed || payload[3:0]!=1 || |payload[31:18])));
    wire configure=cs && wr && !bad;
    always @* begin
        case(index)
            0:result=32'h544c8101; // TL, ABI 1
            1:result={13'd0,published,6'd0};
            2:result=waits;
            3:result=posts;
            4:result={29'd0,poison,tracking,armed};
            5:result={13'd0,first,6'd0};
            6:result={13'd0,limit,6'd0};
            default:result={14'd0,door,4'd0};
        endcase
    end
    always @(posedge clk)begin
        if(reset || relaunch || configure)begin
            armed<=!reset && !relaunch && configure && payload[0];
            tracking<=0;poison<=0;notify<=0;
            first<=0;limit<=0;published<=0;waits<=0;posts<=0;
            door<=configure ? payload[17:4] : 14'd0;
        end else begin
            notify<=ring;
            if(ring)posts<=posts+1'b1;
            if(hold_read)waits<=waits+1'b1;
            if(armed && n_start && !tracking)begin
                first<={1'b0,origin};published<={1'b0,origin};
                limit<=bound[12:0];tracking<=1;
                if(bytes==0 || bound>4096)poison<=1;
            end else if(tracking && !poison)begin
                // A final panel can advance by more than one 64-byte
                // block. The N75 sink asserts publish only after every
                // stripe of that row, including earlier panels, landed.
                if(|n_error || (!n_busy && published!=limit))poison<=1;
                if(publish)begin
                    if(frontier<=published || frontier>limit)poison<=1;
                    else published<=frontier;
                end
            end
        end
    end
endmodule
