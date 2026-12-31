// Read-only telemetry. Shares start/freeze/clear with the legacy XMEM
// counters. No synchronized copies of signals from the DDR clock domain.
module bf_m76_perf #(parameter integer ASYNC_DDR=1,CACHE_LEVEL=2,HASH=1)(
    input wire clk,clear,enable,input wire [255:0] events,
    input wire [5:0] regno,output reg [31:0] data,output reg bad
);
    function [3:0] count(input [7:0] mask);
        integer k;
        begin
            count=0;
            for(k=0;k<8;k=k+1)count=count+{3'd0,mask[k]};
        end
    endfunction
    wire [7:0] rd=events[7:0],wr=events[15:8],lock=events[23:16];
    wire [7:0] combined=events[31:24];
    wire [3:0] l1=events[35:32],l2=events[39:36],accept=events[43:40];
    wire [3:0] ready=events[51:48],request=events[55:52];
    wire [7:0] mask[0:15];
    assign mask[0]=rd;
    assign mask[1]=wr;
    assign mask[2]=lock;
    assign mask[3]=combined;
    assign mask[4]={4'd0,l1};
    assign mask[5]={4'd0,l2};
    assign mask[6]={4'd0,accept};
    assign mask[7]={4'd0,request & ~ready};
    assign mask[8]={2'd0,events[81:76]};      // paired R
    assign mask[9]={2'd0,events[87:82]};      // paired W
    assign mask[10]={4'd0,events[115:112]};   // N75 R
    assign mask[11]={4'd0,events[123:120]};   // N75 W
    assign mask[12]={4'd0,events[119:116]};   // XRAM -> DDR
    assign mask[13]={4'd0,events[127:124]};   // DDR -> XRAM
    assign mask[14]=events[151:144];          // tile R
    assign mask[15]=events[159:152];          // tile W
    wire [31:0] totals[0:15],banks[0:15];
    genvar i;
    generate for(i=0;i<16;i=i+1)begin: meter
        reg [31:0] hits,beats;
        always @(posedge clk)begin
            if(clear)begin hits<=0;beats<=0;end
            else if(enable)begin
                hits<=hits+{28'd0,count(mask[i])};
                if(events[i])beats<=beats+1;
            end
        end
        assign totals[i]=hits;
        assign banks[i]=beats;
    end endgenerate
    reg [31:0] both,saturated,busy;
    always @(posedge clk)begin
        if(clear)begin both<=0;saturated<=0;busy<=0;end
        else if(enable)begin
            if((|rd) && (|wr))both<=both+1;
            if((&rd) && (&wr))saturated<=saturated+1;
            if(|(rd | wr | lock))busy<=busy+1;
        end
    end
    always @* begin
        data=0;bad=0;
        if(regno[5:4]==1)data=totals[regno[3:0]];
        else if(regno[5:4]==2)data=banks[regno[3:0]];
        else case(regno)
            0:data=32'h4d373601; // M76 ABI 1
            1:data={28'd0,ASYNC_DDR!=0,HASH!=0,CACHE_LEVEL[1:0]};
            2:data={8'd8,8'd4,8'd6,8'd3}; // banks, scalars, pairs, vectors
            3:data={16'd128,16'd128};
            4:data=CACHE_LEVEL>=1 ? 512 : 0;
            5:data=CACHE_LEVEL>=2 ? 4096 : 0;
            6:data=both;
            7:data=saturated;
            8:data=busy;
            default:bad=1;
        endcase
    end
endmodule
