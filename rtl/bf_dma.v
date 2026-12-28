// Word-copy engine, deliberately confined to the shared 4 KiB scratchpad.
// All movement (including each read) goes through the arbiter. No side port.
`include "bf_map.vh"
module bf_dma(
    input wire clk,reset,
    input wire cs,wr, input wire [9:0] regno,
    input wire [31:0] payload, input wire [3:0] lanes,
    output reg [31:0] result, output wire bad,
    output wire busy,irq,
    output wire req,write,output wire [31:0] address,word,
    input wire complete,input wire [31:0] data,input wire [1:0] status
);
    reg [31:0] src,dst,count,buffer;
    reg [10:0] copied;
    reg active,sending,finished,failed;
    wire [31:0] mask={{8{lanes[3]}},{8{lanes[2]}},{8{lanes[1]}},{8{lanes[0]}}};
    wire [31:0] bits=mask & payload;
    wire [31:0] size={19'b0,count[10:0],2'b00};
    wire [31:0] src_end=src+size, dst_end=dst+size;
    wire legal=count!=0 && count<=1024 && src[1:0]==0 && dst[1:0]==0
            && (src & 32'hfffff000)==`BF_SHARED && (dst & 32'hfffff000)==`BF_SHARED
            && src_end<=`BF_SHARED_LIMIT && dst_end<=`BF_SHARED_LIMIT
            && (src_end<=dst || dst_end<=src || src==dst);
    assign busy=active;
    assign irq=finished || failed;
    assign req=active;
    assign write=sending;
    assign address=(sending ? dst : src)+{19'b0,copied,2'b00};
    assign word=buffer;
    assign bad=regno>4 || (wr && |lanes && (regno==4 || active));
    always @* begin
        case(regno)
            0:result=src;
            1:result=dst;
            2:result=count;
            3:result={29'b0,failed,finished,active};
            4:result={21'b0,copied};
            default:result=0;
        endcase
    end
    always @(posedge clk) begin
        if(reset) begin
            src<=0; dst<=0; count<=0; copied<=0;
            active<=0; sending<=0; finished<=0; failed<=0;
        end else begin
            if(cs && wr && !bad)case(regno)
                0:src<=(src & ~mask) | bits;
                1:dst<=(dst & ~mask) | bits;
                2:count<=(count & ~mask) | bits;
                3:begin
                    if(bits[1])finished<=0;
                    if(bits[2])failed<=0;
                    if(bits[0])begin
                        active<=legal; failed<=!legal; finished<=0;
                        sending<=0; copied<=0;
                    end
                end
                default:;
            endcase
            if(active && complete)begin
                if(status!=0)begin
                    failed<=1; active<=0;
                end else if(!sending)begin
                    buffer<=data; sending<=1;
                end else begin
                    sending<=0; copied<=copied+1'b1;
                    if({21'b0,copied}+1==count)begin
                        active<=0; finished<=1;
                    end
                end
            end
        end
    end
endmodule
