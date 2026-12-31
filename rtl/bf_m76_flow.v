// One-shot, bounded DDR -> XRAM -> N75 -> XRAM -> DDR stream.
// The sequencer uses normal, checked DMA and N75 commands. No new data
// path. The input frontier advances in order and cannot jump a bad beat.
// Output exposes a contiguous prefix, even for panel-major GEMM stores.
`include "bf_map.vh"
module bf_m76_flow(
    input wire clk,reset,relaunch,cs,host,wr,input wire [5:0] regno,
    input wire [3:0] lanes,input wire [31:0] payload,
    output reg [31:0] result,output reg bad,busy,owner,output wire irq,
    input wire [1:0] idle,available,input wire [7:0] errors,
    input wire stream_ok,n_busy,commit,input wire [3:0] n_error,
    input wire [18:0] input_bytes,output_bytes,input wire [11:0] output_row,
    input wire [11:0] wrow,rrow,arrival,cut,jump,input wire [3:0] read_req,arrival_req,arrival_grant,
    input wire issue,depart,
    output wire allowed,poison,output reg [12:0] published,
    output wire configure,start,abort,output wire [5:0] slot,output reg [31:0] arg
);
    localparam [3:0] START=8,WORK=9,POP_IN=10,POP_OUT=11;
    reg [3:0] phase;
    reg [31:0] source,dest,clocks,blocked,overlap,first_result,issued;
    reg [1:0] staged;
    reg done,interrupt;
    reg [11:0] fault;
    reg [12:0] loaded,weights;
    wire [12:0] frontier=|cut && loaded=={1'b0,jump} ? weights : loaded;
    wire owned=|staged;
    wire [32:0] in_end={1'b0,source}+{14'd0,input_bytes};
    wire [32:0] out_end={1'b0,dest}+{14'd0,output_bytes};
    wire disjoint=in_end<={1'b0,dest} || out_end<={1'b0,source};
    wire legal=staged==3 && stream_ok && (&idle) && disjoint &&
               in_end<=33'h100000000 && out_end<=33'h100000000;
    wire clear=reset || (relaunch && owned && !owner && !busy);
    wire action=cs && wr && |lanes && !bad && !clear;
    wire launch=action && regno==2 && payload[0];
    wire release_owner=action && regno==2 && payload==2;
    assign irq=done && interrupt;
    always @* begin
        result=0;bad=0;
        if(wr)begin
            if(|lanes)begin
                if(lanes!=15 || busy || (owned && owner!=host))bad=1;
                else case(regno)
                    0,1:bad=done || |payload[5:0];
                    2:bad=payload==2 ? !owned : (payload!=1 && payload!=5) || done || !legal;
                    default:bad=1;
                endcase
            end
        end else case(regno)
            0:result=source;
            1:result=dest;
            2:result=32'h46373601;
            3:result={12'd0,fault,3'd0,owner,owned,irq,done,busy};
            4:result=clocks;
            5:result=blocked;
            6:result=overlap;
            7:result=first_result;
            8:result={19'd0,frontier};
            9:result={19'd0,published};
            10:result=issued;
            11:result={13'd0,input_bytes};
            12:result={13'd0,output_bytes};
            default:bad=1;
        endcase
    end

    // Both DMA banks are free when reserved, with the default height
    // of one. Load address, XRAM endpoint, length, then ring the doorbell.
    wire popping=phase==POP_IN || phase==POP_OUT;
    assign configure=busy && (phase<START || popping);
    assign slot={popping ? phase==POP_OUT : phase[2],
                 popping ? 5'd14 : phase[1:0]==3 ? 5'd7 : {3'd0,phase[1:0]}};
    always @* begin
        case(phase)
            0:arg=source;
            1:arg=`BF_XRAM;
            2:arg={13'd0,input_bytes};
            3,7:arg=0;
            4:arg=dest;
            5:arg=`BF_XRAM+{14'd0,output_row,6'd0};
            6:arg={13'd0,output_bytes};
            default:arg=1;
        endcase
    end
    assign start=busy && phase==START;
    assign abort=busy && phase==WORK && (|errors[3:0]) && n_busy;
    assign poison=busy && (|errors[3:0] || |n_error || |fault);
    wire weight_ready=|cut && rrow>=jump && {1'b0,rrow}<weights;
    assign allowed=!busy || (!poison && ({1'b0,rrow}<loaded || weight_ready));
    wire incoming=|arrival_req && !(|(arrival_req & ~arrival_grant));
    always @(posedge clk)begin
        if(clear || release_owner)begin
            staged<=0;owner<=0;busy<=0;done<=0;interrupt<=0;fault<=0;phase<=0;
            source<=0;dest<=0;clocks<=0;blocked<=0;overlap<=0;first_result<=0;issued<=0;
            loaded<=0;weights<=0;published<=0;
        end else if(launch)begin
            busy<=1;phase<=0;interrupt<=payload[2];
            loaded<=0;weights<={1'b0,jump};published<={1'b0,output_row};
            clocks<=0;blocked<=0;overlap<=0;first_result<=0;issued<=0;fault<=0;
        end else if(busy)begin
            clocks<=clocks+1;
            if(phase!=WORK)phase<=phase+1'b1;
            if(phase==WORK && !n_busy && (&available))begin
                phase<=POP_IN;fault<={n_error,errors};
            end
            if(phase==POP_OUT)begin busy<=0;done<=1;end
            if(incoming)begin
                if(|cut && arrival>=jump)begin
                    if({1'b0,arrival}==weights)weights<=weights+1'b1;
                end else if({1'b0,arrival}==loaded)loaded<=loaded+1'b1;
            end
            if(commit)begin
                published<={1'b0,wrow}+13'd1;
                if(first_result==0)first_result<=clocks+1;
            end
            if(|read_req && !allowed)blocked<=blocked+1;
            if(issue)issued<=issued+1;
            if(issue && (|arrival_grant || depart))overlap<=overlap+1;
        end else if(action)begin
            owner<=host;
            if(regno==0)begin source<=payload;staged[0]<=1;end
            if(regno==1)begin dest<=payload;staged[1]<=1;end
        end
    end
endmodule
