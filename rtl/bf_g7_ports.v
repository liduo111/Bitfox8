// Fair sharing of the two native bank request slots with the external
// sockets. Lock the selected source under backpressure. Carry a distinct
// return tag across the synchronous read edge, including atomic replies.
module bf_g7_ports(
    input wire clk,reset,
    input wire [1:0] ext_req,input wire [3:0] ext_op,input wire [31:0] ext_addr,ext_be,
    input wire [255:0] ext_data,output wire [1:0] ext_grant,ext_reply,
    input wire [1:0] gpu_req,gpu_op,input wire [31:0] gpu_addr,
    input wire [15:0] gpu_be,input wire [31:0] operand,input wire [127:0] gpu_data,
    output wire [1:0] gpu_grant,output wire gpu_reply,
    output wire [1:0] valid,output wire [3:0] op,output wire [31:0] word_addr,be,
    output wire [255:0] data,input wire [1:0] accepted,returned
);
    wire [1:0] chosen,tag;
    wire [255:0] payload={gpu_data,96'd0,operand};
    wire [31:0] lanes={gpu_be,16'd0};
    wire [3:0] action={2'd1,gpu_op};
    genvar j;
    generate for(j=0;j<2;j=j+1)begin: channel
        reg prefer_gpu,reply_gpu;
        assign chosen[j]=gpu_req[j] && (!ext_req[j] || prefer_gpu);
        assign tag[j]=reply_gpu;
        assign op[2*j+:2]=chosen[j] ? action[2*j+:2] : ext_op[2*j+:2];
        assign word_addr[16*j+:16]=chosen[j] ? gpu_addr[16*j+:16] : ext_addr[16*j+:16];
        assign be[16*j+:16]=chosen[j] ? lanes[16*j+:16] : ext_be[16*j+:16];
        assign data[128*j+:128]=chosen[j] ? payload[128*j+:128] : ext_data[128*j+:128];
        always @(posedge clk)begin
            if(reset)begin prefer_gpu<=0;reply_gpu<=0;end
            else begin
                if(valid[j])prefer_gpu<=chosen[j]^accepted[j];
                reply_gpu<=accepted[j] && chosen[j];
            end
        end
    end endgenerate
    assign valid=gpu_req | ext_req;
    assign gpu_grant=accepted & chosen;
    assign ext_grant=accepted & ~chosen;
    assign ext_reply=returned & ~tag;
    assign gpu_reply=returned[0] && tag[0];
endmodule
