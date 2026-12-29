// BFX2 loader. Host-only aperture at 0x40005000 on the B32 target.
// Separate 64 KiB active and upload banks. Word 0 is a byte address of 0.
// First metadata, then consecutive words. Rejected commits leave the
// previously published image, entry point and generation unmodified.
module b32_program(
    input wire clk,reset,cs,wr,input wire [9:0] regno,
    input wire [31:0] payload,input wire [3:0] lanes,
    output reg [31:0] result,output reg bad,
    input wire idle,running,clearing,armed,halted,input wire [3:0] fault,
    input wire [31:0] pc,cycles,retired,stalls,redirects,
    output wire start,disarm,output wire [15:0] entry,output wire [14:0] words,
    input wire fetch,input wire [13:0] fetch_word,output reg [31:0] instruction
);
    (* ram_style="block" *) reg [31:0] image[0:32767];
    reg bank,published,upload;
    reg [31:0] header,active,generation;
    reg [14:0] count;
    reg [15:0] crc;
    assign words=active[14:0];
    assign entry=active[31:16];
    wire applicable=idle && (!armed || halted || |fault);
    wire legal=payload[15:0]!=0 && payload[15:0]<=16384 && payload[17:16]==0
        && {2'b0,payload[31:18]}<payload[15:0];
    function [15:0] advance;
        input [15:0] init;
        input [31:0] word;
        integer i;
        reg [15:0] v;
        begin
            v=init;
            for(i=31;i>=0;i=i-1)v={v[14:0],1'b0}^((v[15]^word[i])?16'h1021:16'd0);
            advance=v;
        end
    endfunction
    always @* begin
        result=0;bad=0;
        if(wr)begin
            case(regno)
                1:bad=upload || !legal;
                2:bad=!upload || count>=header[14:0];
                3:bad=!upload || !applicable || count!=header[14:0] || payload!={16'hb166,crc};
                4:case(payload)
                    1:bad=!idle || !published;
                    2:bad=0;
                    3:bad=!idle;
                    default:bad=1;
                endcase
                default:bad=1;
            endcase
            if(lanes!=4'hf)bad=1;
        end else case(regno)
            0:result={20'd0,fault,bank,halted,running,clearing,armed,idle,published,upload};
            1:result=header;
            2:result={17'd0,count};
            3:result={16'd0,crc};
            4:result=active;
            5:result=generation;
            6:result=pc;
            7:result=cycles;
            8:result=retired;
            9:result=stalls;
            10:result=redirects;
            11:result=32'h32584642; // BFX2
            default:bad=1;
        endcase
    end
    wire accept=cs && wr && !bad && !reset;
    assign start=accept && regno==4 && payload==1;
    assign disarm=accept && ((regno==4 && payload==3) || regno==3);
    always @(posedge clk)begin
        if(fetch)instruction<=image[{bank,fetch_word}];
        if(accept && regno==2)image[{!bank,count[13:0]}]<=payload;
        if(reset)begin
            bank<=0;published<=0;upload<=0;header<=0;count<=0;active<=0;generation<=0;crc<=0;
        end else if(accept)begin
            case(regno)
                1:begin upload<=1;header<=payload;count<=0;crc<=advance(16'hffff,payload);end
                2:begin count<=count+1'b1;crc<=advance(crc,payload);end
                3:begin
                    bank<=!bank;published<=1;upload<=0;active<=header;generation<=generation+1'b1;
                end
                4:if(payload==2)upload<=0;
                default:;
            endcase
        end
    end
endmodule
