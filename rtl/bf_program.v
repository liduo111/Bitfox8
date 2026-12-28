// Dual 4K x 16 instruction store, clocked fetch and transactional HOST port.
// At most one physical write per clock, always to the non-executing half.
// The registered output receives the next retirement address from the core.
// BEGIN's high then low halfwords, followed by words in PC order, feed a
// CRC-16 (poly 1021, initial FFFF, MSB first). This detects transfer errors.
module bf_program #(parameter BUILTIN=0)(
    input wire clk,reset,cs,wr,
    input wire [9:0] regno,input wire [31:0] payload,input wire [3:0] lanes,
    output reg [31:0] result,output reg bad,
    input wire safe,launch,halted,extended,
    input wire [11:0] fetch_pc,current_pc,input wire [2:0] cart,
    input wire [3:0] fault,input wire [4:0] depth,
    input wire [31:0] retired,clocks,visits,stalls,
    output reg [15:0] instruction,
    output reg [1:0] mode,output reg request,
    output wire [2:0] target,output wire [11:0] entry,
    output wire [12:0] length
);
    localparam LEGACY=2'd0,COMPILED=2'd1,LOADED=2'd2;
    reg active,valid,loading;
    reg [31:0] staged,published,generation;
    reg [12:0] count;
    reg [15:0] crc;
    wire allow=safe && !request;
    assign target=mode==LOADED ? published[15:13] : 3'd6;
    assign entry=published[27:16];
    assign length=published[12:0];

    function [15:0] update;
        input [15:0] prev,word;
        reg [15:0] v;
        integer n;
        begin
            v=prev^word;
            for(n=0;n<16;n=n+1)
                v={v[14:0],1'b0}^(v[15]?16'h1021:16'd0);
            update=v;
        end
    endfunction
    wire [15:0] header_crc=update(16'hffff,payload[31:16]);
    wire [15:0] next_crc=update(regno==1 ? header_crc : crc,payload[15:0]);
    always @* begin
        result=0;bad=0;
        if(wr)begin
            if(lanes!=15)bad=1;
            else case(regno)
                // New BEGIN discards any previous uncommitted stream.
                1:bad=payload[31:28]!=0 || payload[15:13]==3 || payload[15:13]==7 ||
                    payload[12:0]==0 || payload[12:0]>4096 ||
                    {1'b0,payload[27:16]}>=payload[12:0];
                2:bad=!loading || count>=staged[12:0] || payload[31:16]!={3'd0,count};
                3:bad=!loading || !allow || count!=staged[12:0] || payload!={16'hb165,crc};
                4:bad=!allow || payload>2 || (payload==2 && !valid) || (payload==1 && !BUILTIN);
                5:bad=payload!=1 && !(payload==2 && allow);
                default:bad=1;
            endcase
        end else case(regno)
            0:result={16'hbf65,8'd0,halted,extended,request,allow,loading,valid,mode};
            1:result=staged;
            2:result={19'd0,count};
            3:result={16'd0,crc};
            4:result=published;
            5:result=generation;
            6:result={fault,5'd0,cart,3'd0,depth,current_pc};
            7:result={16'd16,16'd4096};    // call levels, instruction words
            8:result=retired;
            9:result=clocks;
            10:result=visits;
            11:result=stalls;
            default:bad=1;
        endcase
    end
    wire accepted=cs && wr && !bad && !reset;
    (* ram_style="block" *) reg [15:0] store[0:8191];
    always @(posedge clk)begin
        if(accepted && regno==2)store[{~active,count[11:0]}]<=payload[15:0];
        instruction<=store[{active,fetch_pc}];
    end
    always @(posedge clk)begin
        if(reset)begin
            active<=0;valid<=0;loading<=0;mode<=BUILTIN?COMPILED:LEGACY;
            count<=0;crc<=16'hffff;staged<=0;published<=0;request<=0;generation<=0;
        end else begin
            if(launch)request<=0;
            if(accepted)case(regno)
                1:begin loading<=1;staged<=payload;count<=0;crc<=next_crc;end
                2:begin count<=count+13'd1;crc<=next_crc;end
                3:begin
                    loading<=0;valid<=1;published<=staged;active<=!active;
                    mode<=LOADED;generation<=generation+32'd1;
                end
                4:mode<=payload[1:0];
                5:if(payload==1)begin
                    loading<=0;count<=0;staged<=0;crc<=16'hffff;
                end else request<=1;
                default:;
            endcase
        end
    end
endmodule
