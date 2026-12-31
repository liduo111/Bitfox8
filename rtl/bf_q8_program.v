// BFX2 stream. Two true dual-port replicas, four independent fetch PCs.
// Uploads reclaim port A while the team is idle. Beginning a valid upload
// unpublishes the old image. A malformed or partial image cannot execute.
module bf_q8_code(
    input wire clk,write,input wire [13:0] upload,input wire [31:0] data,
    input wire [1:0] fetch,input wire [27:0] addr,output wire [63:0] insn
);
    (* ram_style="block" *) reg [31:0] words[0:16383];
    reg [31:0] a,b;
    wire [13:0] row=write ? upload : addr[13:0];
    always @(posedge clk)begin
        if(write)words[row]<=data;
        else if(fetch[0])a<=words[row];
        if(fetch[1])b<=words[addr[27:14]];
    end
    assign insn={b,a};
endmodule

module bf_q8_program #(parameter integer HARTS=4)(
    input wire clk,reset,idle,cfg_valid,input wire [2:0] cfg_op,input wire [31:0] cfg_data,
    output wire cfg_error,start,abort,output reg published,uploading,
    output reg [14:0] received,output reg [15:0] checksum,
    output wire [15:0] entry,output wire [14:0] words,
    input wire [3:0] fetch,input wire [55:0] fetch_word,output wire [127:0] insn
);
    reg [31:0] header;
    assign entry=header[31:16];
    assign words=header[14:0];
    function [15:0] crc;
        input [15:0] init;
        input [31:0] word;
        integer k;
        reg [15:0] v;
        begin
            v=init;
            for(k=31;k>=0;k=k-1)
                v={v[14:0],1'b0}^((v[15]^word[k])?16'h1021:16'd0);
            crc=v;
        end
    endfunction
    wire legal=cfg_data[15:0]!=0 && cfg_data[15:0]<=16384 && cfg_data[17:16]==0 &&
               {2'b0,cfg_data[31:18]}<cfg_data[15:0];
    reg bad;
    always @* case(cfg_op)
        1:bad=!idle || uploading || !legal;
        2:bad=!idle || !uploading || received>=words;
        3:bad=!idle || !uploading || received!=words || cfg_data!={16'hb166,checksum};
        4:bad=!idle || !published || cfg_data<1 || cfg_data>HARTS;
        5:bad=!idle;
        6:bad=idle;
        default:bad=1;
    endcase
    assign cfg_error=cfg_valid && (reset || bad);
    wire accept=cfg_valid && !cfg_error;
    wire writing=accept && cfg_op==2;
    assign start=accept && cfg_op==4;
    assign abort=accept && cfg_op==6;
    always @(posedge clk)begin
        if(reset)begin
            header<=0;published<=0;uploading<=0;received<=0;checksum<=0;
        end else if(accept)case(cfg_op)
            1:begin
                header<=cfg_data;published<=0;uploading<=1;
                received<=0;checksum<=crc(16'hffff,cfg_data);
            end
            2:begin received<=received+1'b1;checksum<=crc(checksum,cfg_data);end
            3:begin published<=1;uploading<=0;end
            5:uploading<=0;
            default:;
        endcase
    end
    genvar j;
    // A true dual-port instruction memory serves each pair. Designs
    // with one or two physical cores therefore need only one replica.
    generate if(HARTS<=2)begin: unused_pair
        assign insn[127:64]=64'd0;
    end
    for(j=0;j<(HARTS+1)/2;j=j+1)begin: replica
        bf_q8_code rom(clk,writing,received[13:0],cfg_data,fetch[2*j+:2],
            fetch_word[28*j+:28],insn[64*j+:64]);
    end endgenerate
endmodule
