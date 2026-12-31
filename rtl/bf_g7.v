// V7 compute processor. The command port is reached by either the B32
// scalar path or the host. One owner at a time, append-only code loading,
// explicit START, sticky DONE and a level interrupt. All timing is sampled
// from the same clock as P6/P7. The graphics processor is independent.
`include "g7_isa.vh"
module bf_g7 #(parameter integer STREAM=0)(
    input wire clk,reset,relaunch,cs,wr,host,stream_fault,
    input wire [8:0] regno,input wire [31:0] payload,input wire [3:0] lanes,
    output reg [31:0] result,output reg bad,
    output reg busy,output wire irq,
    output wire [1:0] request,read_op,output wire [31:0] word_addr,
    output wire [15:0] enables,output wire [31:0] operand,output wire [127:0] store_data,
    input wire [1:0] grant,input wire reply,input wire [127:0] line,
    output wire [127:0] event_bus,output wire [2047:0] wb_data,
    output wire [511:0] packed_bytes,output wire vector_we,pack_we,mac_beat
);
    localparam [31:0] START=1, ACK=2, ABORT=4, BEGIN_LOAD=8, RELEASE=16;
    reg owned,owner,done,irq_enabled;
    reg [2:0] waves;
    reg [8:0] length;
    reg [31:0] program_store[0:255],arguments[0:7];
    reg [7:0] args_valid;
    reg [23:0] budget;
    reg [31:0] clocks,ops,vectors,beats,reads,writes,misses,overlap,barriers,dots,stalls,prefetch;
    wire [31:0] wave_ops[0:3];
    reg [3:0] fault;
    reg [7:0] cause_pc;
    reg [1:0] cause_wave;
    wire [7:0] fetch,issue_op;
    wire fp_feed,fp_wb,mixed_beat;
    reg [31:0] fp_beats,fp_writes,fp_fmas,mixed_beats,mixed_ops,mixed_reads;
    wire [2:0] arg_addr;
    wire [31:0] arg_data=|(args_valid & (8'd1<<arg_addr)) ? arguments[arg_addr] : 32'd0;
    wire finished,issued,vector_op,store_active,bar_release;
    wire [1:0] wave;
    wire [3:0] exception,eligible;
    wire [31:0] pc_set;
    wire flush=reset || (relaunch && owned && !owner);
    // Program relaunch has a distinct address and is accepted only when
    // !busy. Keep it entirely on the synchronous state-clear path so the
    // control fabric's grant cannot feed back into a bank request.
    wire action=cs && wr && |lanes && !bad && !reset;
    wire control=action && regno==3;
    wire launch=control && payload==START;
    wire cancel=control && payload==ABORT;
    wire begin_load=control && payload==BEGIN_LOAD;
    wire release_code=control && payload==RELEASE;
    wire expired=clocks>={8'd0,budget};
    wire poisoned=STREAM && stream_fault;
    wire live=busy && !reset && !cancel && !expired && !poisoned;
    wire [3:0] cause=poisoned ? 4'd10 : cancel ? 4'd9 : expired ? 4'd8 : exception;
    assign irq=done && irq_enabled;
    always @* begin
        result=0;bad=0;
        if(wr)begin
            if(|lanes)begin
                if(lanes!=15 || (owned && owner!=host))bad=1;
                else if(regno==3)begin
                    case(payload)
                        BEGIN_LOAD:bad=busy;
                        START:bad=!owned || busy || done || length==0;
                        ACK:bad=!owned || !done;
                        ABORT:bad=!busy;
                        RELEASE:bad=!owned || busy;
                        default:bad=1;
                    endcase
                end else if(!owned || busy || done)bad=1;
                else if(regno>=32 && regno<40)bad=0;
                else case(regno)
                    6:bad=length==256;
                    7:bad=(payload & 32'hfffffef8)!=0 || payload[2:0]==0 || payload[2:0]>4;
                    8:bad=payload==0 || |payload[31:24];
                    default:bad=1;
                endcase
            end
        end else if(regno[8])begin
            if({1'd0,regno[7:0]}>=length)bad=1;
            else result=program_store[regno[7:0]];
        end else if(regno>=32 && regno<40)begin
            if(|(args_valid & (8'd1<<regno[2:0])))result=arguments[regno[2:0]];
        end else case(regno)
            0:result=32'h47373031; // G701
            1:result=32'h00070000;
            2:result=32'h04401010; // wave slots, lanes, scalar and vector registers
            4:result={6'd0,cause_wave,cause_pc,4'd0,fault,3'd0,owned,owner,irq,done,busy};
            5:result={23'd0,length};
            7:result={23'd0,irq_enabled,5'd0,waves};
            8:result={8'd0,budget};
            9:result=32'd32768; // private operand space
            10:result=32'd256; // program words
            11:result=32'd256; // peak signed INT8 products per beat
            12:result=clocks;
            13:result=ops;
            14:result=vectors;
            15:result=beats;
            16:result=reads;
            17:result=writes;
            18:result=misses;
            19:result=overlap;
            20:result=barriers;
            21:result=dots;
            22:result=stalls;
            23:result=busy || done ? pc_set : 32'd0;
            24:result=wave_ops[0];25:result=wave_ops[1];
            26:result=wave_ops[2];27:result=wave_ops[3];
            28:result=busy ? {28'd0,eligible} : 32'd0;
            29:result=prefetch;
            48:result=32'h00070410; // binary32, binary16, bfloat16, 4 pipeline stages, 16 lanes
            49:result=fp_beats;
            50:result=fp_writes;
            51:result=fp_fmas;
            52:result=mixed_beats;
            53:result=mixed_ops;
            54:result=mixed_reads;
            default:bad=1;
        endcase
    end

    always @(posedge clk)begin
        if(flush || release_code || begin_load)begin
            owned<=begin_load;owner<=begin_load && host;
            length<=0;args_valid<=0;waves<=1;irq_enabled<=0;budget<=24'hffffff;
            done<=0;busy<=0;fault<=0;cause_pc<=0;cause_wave<=0;
        end else begin
            if(action && regno>=32 && regno<40)begin
                arguments[regno[2:0]]<=payload;
                args_valid<=args_valid | (8'd1<<regno[2:0]);
            end
            if(action && regno==6)begin
                program_store[length[7:0]]<=payload;length<=length+1'b1;
            end
            if(action && regno==7)begin waves<=payload[2:0];irq_enabled<=payload[8];end
            if(action && regno==8)budget<=payload[23:0];
            if(launch || (control && payload==ACK))begin
                busy<=launch;done<=0;fault<=0;cause_pc<=0;cause_wave<=0;
            end else if(busy && (finished || cause!=0))begin
                busy<=0;done<=1;fault<=cause;
                if(cause!=0)begin cause_pc<=fetch;cause_wave<=wave;end
            end
        end
    end
    wire [1:0] wait_bits=request & ~grant;
    always @(posedge clk)begin
        if(launch || flush || begin_load || release_code)begin
            mixed_beats<=0;mixed_ops<=0;mixed_reads<=0;
            fp_beats<=0;fp_writes<=0;fp_fmas<=0;
            clocks<=0;ops<=0;vectors<=0;beats<=0;reads<=0;writes<=0;
            misses<=0;overlap<=0;barriers<=0;dots<=0;stalls<=0;prefetch<=0;
        end else if(live)begin
            clocks<=clocks+1;
            if(issued)ops<=ops+1;
            else stalls<=stalls+1;
            if(vector_op)vectors<=vectors+1;
            if(mixed_beat)mixed_beats<=mixed_beats+1;
            if(mixed_beat && grant[0])mixed_reads<=mixed_reads+1;
            if(issued && issue_op>=`G7_HMM && issue_op<=`G7_BMMA)mixed_ops<=mixed_ops+1;
            if(fp_feed)fp_beats<=fp_beats+1;
            if(fp_wb)fp_writes<=fp_writes+1;
            if(issued && issue_op==`G7_VFMA)fp_fmas<=fp_fmas+1;
            if(mac_beat)beats<=beats+1;
            if(grant[0])reads<=reads+1;
            if(grant[1])writes<=writes+1;
            if(mac_beat && grant[1])overlap<=overlap+1;
            if(mac_beat && grant[0])prefetch<=prefetch+1;
            if(bar_release)barriers<=barriers+1;
            if(issued && (issue_op==`G7_VDOT || issue_op==`G7_MM || issue_op==`G7_MMA))dots<=dots+1;
            misses<=misses+{31'd0,wait_bits[0]}+{31'd0,wait_bits[1]};
        end
    end
    genvar w;
    generate for(w=0;w<4;w=w+1)begin: performance
        reg [31:0] count;
        always @(posedge clk)begin
            if(launch || flush || begin_load || release_code)count<=0;
            else if(issued && wave==w)count<=count+1;
        end
        assign wave_ops[w]=count;
    end endgenerate
    bf_g7_core processor(
        .clk(clk),.launch(launch),.live(live),.waves(waves),.length(length),.clocks(clocks),
        .fetch(fetch),.code(program_store[fetch]),.arg_addr(arg_addr),.arg_data(arg_data),
        .request(request),.read_op(read_op),.word_addr(word_addr),.enables(enables),
        .operand(operand),.store_data(store_data),.grant(grant),.reply(reply),.line(line),
        .finished(finished),.exception(exception),.wave(wave),.event_bus(event_bus),
        .wb_data(wb_data),.packed_bytes(packed_bytes),.vector_we(vector_we),.pack_we(pack_we),
        .pc_set(pc_set),.eligible(eligible),.issued(issued),.mac_beat(mac_beat),
        .fp_feed(fp_feed),.fp_wb(fp_wb),.mixed_beat(mixed_beat),
        .vector_op(vector_op),.store_active(store_active),.bar_release(bar_release),.issue_op(issue_op)
    );
endmodule
