// N75: signed INT8 GEMM, dense and fused two-layer inference.
// One command owner at a time. The cache is private and explicitly
// managed. REUSE requires a successful load of the same weight layout.
module bf_n75 #(parameter integer LG=4,DUPLEX=0)(
    input wire clk,reset,relaunch,cs,wr,host,
    input wire [5:0] regno,input wire [31:0] payload,input wire [3:0] lanes,
    output reg [31:0] result,output reg bad,output reg busy,output wire irq,
    output wire [3:0] request,output wire store,output wire [11:0] row,
    // DUPLEX=1 reserves the original pins for reads and sends writes
    // here. Each direction can accept a different subset on this edge.
    output wire stream_ok,stream_commit,output wire [3:0] stream_error,
    output wire [18:0] input_bytes,output_bytes,output wire [11:0] output_row,first_panel,weight_row,
    output wire [3:0] put,output wire [11:0] put_row,input wire [3:0] put_grant,
    output wire [511:0] wdata,input wire [3:0] grant,input wire [511:0] values,
    output wire [127:0] events,output wire quant,output wire [255:0] hidden
);
    localparam [31:0] START=1,ACK=2,ABORT=4,CLAIM=8,RELEASE=16,REUSE=32;
    // Valid elaborations select 4, 8, 16 or 32 rows.
    generate if(LG<2 || LG>5)begin: bad_rows
        invalid_NPU_LG_use_2_through_5 invalid_size();
    end endgenerate
    localparam [7:0] R=1<<LG;
    reg owned,owner,done,resident,reused;
    reg [3:0] fault;
    reg [12:0] flags;
    reg [12:0] m;
    reg [8:0] k;
    reg [7:0] n;
    reg [6:0] h;
    reg [11:0] abase,wbase,bbase,ybase;
    reg [23:0] budget;
    reg [31:0] clocks,issues,tiles,reads,writes,waits,overlap,loads,starvation,
               throttle,second_steps,quantized,bus_reads,bus_writes;
    reg [4:0] high_water;
    wire digit=flags[0],bias=flags[1],relu=flags[2];
    wire [4:0] shift=flags[12:8];
    wire [8:0] km=k-9'd1;
    wire [7:0] nm=n-8'd1;
    wire [6:0] hp=h+7'd7;
    wire [3:0] gh=hp[6:3];
    wire [4:0] gn={1'b0,nm[6:3]}+5'd1;
    wire [3:0] pitch={1'b0,nm[6:4]}+4'd1;
    wire [2:0] chunks={1'b0,km[7:6]}+3'd1;
    wire [7:0] padded_h={1'b0,gh,3'd0};
    wire [7:0] cols=padded_h+n;
    // Use widened exclusive endpoints. An end at 4096 is legal. Never
    // allow truncated addresses to make a wrapping output appear safe.
    function [15:0] span(input [12:0] count,input [3:0] stride);
        begin
            span=(stride[0] ? {3'd0,count} : 16'd0)+(stride[1] ? {2'd0,count,1'b0} : 16'd0)+
                 (stride[2] ? {1'd0,count,2'd0} : 16'd0)+(stride[3] ? {count,3'd0} : 16'd0);
        end
    endfunction
    function intersects(input [11:0] a,input [15:0] z,input [11:0] b,input [15:0] y);
        begin intersects={4'd0,a}<y && {4'd0,b}<z;end
    endfunction
    wire [15:0] a_end={4'd0,abase}+span(m,{1'b0,chunks});
    wire [15:0] w_end={4'd0,wbase}+span({5'd0,h==0 ? n : padded_h},{1'b0,chunks})+
                       (h==0 ? 16'd0 : {8'd0,n});
    wire [15:0] b_end={4'd0,bbase}+(({8'd0,cols}+16'd15)>>4);
    wire [15:0] y_end={4'd0,ybase}+span(m,pitch);
    wire invalid_layout=a_end>4096 || w_end>4096 || y_end>4096 ||
        intersects(abase,a_end,wbase,w_end) || intersects(wbase,w_end,ybase,y_end) ||
        intersects(abase,a_end,ybase,y_end) || (bias && (b_end>4096 ||
        intersects(bbase,b_end,abase,a_end) || intersects(bbase,b_end,wbase,w_end) ||
        intersects(bbase,b_end,ybase,y_end)));
    wire wrong_digit=!bias || relu || shift!=9 || k!=64 || n!=10 || h!=24 || m>2000 ||
                      abase!=32 || wbase!=0 || bbase!=28 || ybase!=2048;
    wire invalid=m==0 || k==0 || n==0 || (h==0 && shift!=0) ||
                 {1'b0,gh}+gn>16 || (digit ? wrong_digit : invalid_layout);
    assign irq=done && flags[3];
    always @* begin
        result=0;bad=0;
        if(wr)begin
            if(|lanes)begin
                if(lanes!=15 || (owned && owner!=host))bad=1;
                else if(regno==3)begin
                    case(payload)
                        CLAIM:bad=busy;
                        START,REUSE:bad=!owned || busy || done || invalid ||
                                        (payload==REUSE && !resident);
                        ACK:bad=!owned || !done;
                        ABORT:bad=!busy;
                        RELEASE:bad=!owned || busy;
                        default:bad=1;
                    endcase
                end else if(!owned || busy || done)bad=1;
                else case(regno)
                    6:bad=|(payload & 32'hffffe0f0) || payload[12:8]>30;
                    7:bad=payload[31:16]>256 || payload[15:0]>4096;
                    8:bad=payload[31:16]>64 || payload[15:0]>128;
                    9,10,11,12:bad=|payload[31:18] || |payload[5:0];
                    13:bad=|payload[31:24] || payload==0;
                    default:bad=1;
                endcase
            end
        end else case(regno)
            0:result=32'h4e373501; // N75 ABI 1
            1:result=32'h00070500;
            2:result={R,8'd8,8'd8,8'd16}; // rows, columns, K width, FIFO depth
            4:result={20'd0,fault,1'b0,reused,resident,owned,owner,irq,done,busy};
            5:result={18'd0,R,6'd0};
            6:result={19'd0,flags};
            7:result={7'd0,k,3'd0,m};
            8:result={9'd0,h,8'd0,n};
            9:result={14'd0,abase,6'd0};
            10:result={14'd0,wbase,6'd0};
            11:result={14'd0,bbase,6'd0};
            12:result={14'd0,ybase,6'd0};
            13:result={8'd0,budget};
            16:result=clocks;
            17:result=issues;
            18:result=tiles;
            19:result=reads;
            20:result=writes;
            21:result=waits;
            22:result=overlap;
            23:result=loads;
            24:result=starvation;
            25:result=throttle;
            26:result=second_steps;
            27:result=quantized;
            28:result={27'd0,high_water};
            29:result=bus_reads;
            30:result=bus_writes;
            default:bad=1;
        endcase
    end
    wire action=!reset && cs && wr && (|lanes) && !bad;
    wire control=action && regno==3;
    wire launch=control && (payload==START || payload==REUSE);
    wire cancel=control && payload==ABORT;
    wire clear=reset || (relaunch && owned && !owner) ||
               (control && (payload==CLAIM || payload==RELEASE));
    wire expired=clocks>={8'd0,budget};
    wire live=busy && !reset && !cancel && !expired;
    wire finished,issue,tile,second,rfire,wfire,stall,preload,starved,blocked;
    wire [1:0] error;
    wire [2:0] lines;
    wire [4:0] credits;
    wire [3:0] cause=cancel ? 4'd9 : expired ? 4'd8 : {2'd0,error};
    wire warm=launch ? payload==REUSE : reused;
    wire publish;
    // Streaming requires a packed input prefix and output suffix. The
    // general N75 command path still accepts arbitrary disjoint regions.
    wire prefix=a_end<={4'd0,ybase} && w_end<={4'd0,ybase} && (!bias || b_end<={4'd0,ybase});
    assign stream_ok=DUPLEX!=0 && owned && owner==host && !busy && !done && !invalid && (digit || prefix);
    assign input_bytes=DUPLEX==0 ? 0 : digit ? {m,6'd0}+19'd2048 : {1'd0,ybase,6'd0};
    assign output_bytes=DUPLEX==0 ? 0 : digit ? {1'd0,m,5'd0}+{2'd0,m,4'd0} :
                        {y_end[12:0],6'd0}-{1'd0,ybase,6'd0};
    assign output_row=DUPLEX==0 ? 0 : ybase;
    assign stream_error=DUPLEX!=0 && done ? fault : 0;
    // Canonical GEMM consumes the first R input rows, then every
    // weight, then the rest of A. Export two cuts without changing the
    // external image. Other layouts retain their natural linear order.
    wire panel_order=DUPLEX!=0 && !digit && h==0 && !bias && abase==0 &&
                     m>{5'd0,R} && a_end=={4'd0,wbase} && w_end=={4'd0,ybase};
    assign first_panel=panel_order ? {9'd0,chunks}<<LG : 12'd0;
    assign weight_row=panel_order ? wbase : 12'd0;
    assign stream_commit=DUPLEX!=0 && publish && wfire;
    wire [2:0] written={2'd0,put_grant[0]}+{2'd0,put_grant[1]}+
                       {2'd0,put_grant[2]}+{2'd0,put_grant[3]};
    bf_n75_core #(.LG(LG),.DUPLEX(DUPLEX)) engine(
        .publish(publish),.put(put),.put_row(put_row),.put_grant(put_grant),
        .clk(clk),.live(live),.digit(digit),.warm(warm),.bias(bias),.relu(relu),
        .shift(shift),.m(m),.k(k),.n(n),.h(h),.gh(gh),.pitch(pitch),.chunks(chunks),
        .abase(abase),.wbase(wbase),.bbase(bbase),.ybase(ybase),.clocks(clocks),
        .finished(finished),.error(error),.req(request),.store(store),.row(row),
        .wdata(wdata),.take(grant),.values(values),
        .issue(issue),.tile(tile),.second(second),.rfire(rfire),.wfire(wfire),
        .stall(stall),.preload(preload),.starved(starved),.blocked(blocked),.lines(lines),
        .credits(credits),.events(events),.quant(quant),.hidden(hidden)
    );
    always @(posedge clk)begin
        if(clear)begin
            owned<=!reset && control && payload==CLAIM;owner<=host && !reset && control && payload==CLAIM;
            busy<=0;done<=0;fault<=0;resident<=0;reused<=0;
            m<=0;n<=0;k<=0;h<=0;flags<=0;
            abase<=0;wbase<=0;bbase<=0;ybase<=0;budget<=24'hffffff;
        end else if(launch)begin
            busy<=1;reused<=payload==REUSE;resident<=0;
        end else if(busy)begin
            if(cause!=0 || finished)begin
                busy<=0;done<=1;fault<=cause;resident<=cause==0 && finished;
            end
        end else if(action)begin
            case(regno)
                3:begin done<=0;fault<=0;end
                6:begin flags<=payload[12:0];if(payload[1:0]!=flags[1:0])resident<=0;end
                7:begin m<=payload[12:0];k<=payload[24:16];if(k!=payload[24:16])resident<=0;end
                8:begin
                    n<=payload[7:0];h<=payload[22:16];
                    if(n!=payload[7:0] || h!=payload[22:16])resident<=0;
                end
                9:abase<=payload[17:6];
                10:begin wbase<=payload[17:6];if(wbase!=payload[17:6])resident<=0;end
                11:begin bbase<=payload[17:6];if(bbase!=payload[17:6])resident<=0;end
                12:ybase<=payload[17:6];
                13:budget<=payload[23:0];
                default:;
            endcase
        end
        if(clear || launch)begin
            clocks<=0;issues<=0;tiles<=0;reads<=0;writes<=0;waits<=0;overlap<=0;
            loads<=0;starvation<=0;throttle<=0;second_steps<=0;quantized<=0;
            high_water<=0;bus_reads<=0;bus_writes<=0;
        end else if(live)begin
            clocks<=clocks+32'd1;
            if(issue)issues<=issues+32'd1;
            if(tile)tiles<=tiles+32'd1;
            if(DUPLEX!=0)begin
                writes<=writes+{29'd0,written};
                reads<=reads+{29'd0,lines};
            end else if(store)writes<=writes+{29'd0,lines};
            else reads<=reads+{29'd0,lines};
            if(stall)waits<=waits+32'd1;
            if(issue && (|grant || (DUPLEX!=0 && |put_grant)))overlap<=overlap+32'd1;
            if(preload)loads<=loads+32'd1;
            if(starved)starvation<=starvation+32'd1;
            if(blocked)throttle<=throttle+32'd1;
            if(second && issue)second_steps<=second_steps+32'd1;
            if(quant)quantized<=quantized+32'd1;
            if(credits>high_water)high_water<=credits;
            if(rfire)bus_reads<=bus_reads+32'd1;
            if(wfire)bus_writes<=bus_writes+32'd1;
        end
    end
endmodule
