// Four independently retiring B32 processors. Only the boot image, team
// control and M76 are shared. Local SRAM, registers, interrupt state,
// arithmetic and vector resources are replicated once per processor.
`include "bf_map.vh"
`include "bf_q8_pins.vh"
// HARTS controls physical instantiation (1..4). The loader can still
// start any nonempty prefix of the processors present in this build.
module bf_q8_cluster #(parameter integer BIG_MASK=15,HAS_CTRL=0,HARTS=4,SYSTEM=0)(
    `BF_Q8_PINS
    input wire wake_team,
    input wire [3:0] ready,input wire [127:0] response,input wire [511:0] lines,
    input wire device_idle,device_irq,device_bad,device_ready,input wire [31:0] device_result,
    output wire device_cs,device_wr,output wire [31:0] device_addr,device_data,
    output wire [3:0] device_mask,output wire relaunch,
    input wire local_req,local_wr,input wire [9:0] local_row,input wire [15:0] local_be,
    input wire [127:0] local_din,output wire local_grant,output wire [127:0] local_dout
);
    localparam IDLE=0,CLEAR=1,START=2,RUN=3,FINISH=4;
    reg [2:0] state,count,status;
    reg [9:0] cursor;
    reg [31:0] wall;
    wire [3:0] fetch,consume;
    wire [55:0] fetch_word;
    wire [63:0] tags;
    wire [15:0] sends,entry;
    wire [14:0] words;
    wire start,abort,broken,satisfied,load_error;
    wire clear=state==CLEAR;
    wire running=state==RUN;
    assign team=count==4 ? 4'hf : count==3 ? 4'h7 : count==2 ? 4'h3 : count==1 ? 4'h1 : 4'h0;
    assign busy=state!=IDLE && state!=FINISH;
    assign done=state==FINISH;
    assign elapsed=wall;
    assign error=status;
    assign relaunch=start || abort;
    bf_q8_program #(.HARTS(HARTS)) loader(
        .clk(clk),.reset(reset),.idle(!busy),
        .cfg_valid(cfg_valid && !(cfg_op==4 && !device_idle)),
        .cfg_op(cfg_op),.cfg_data(cfg_data),.cfg_error(load_error),.start(start),.abort(abort),
        .published(published),.uploading(uploading),.received(received),.checksum(checksum),
        .entry(entry),.words(words),.fetch(fetch),.fetch_word(fetch_word),.insn(insn)
    );
    assign cfg_error=load_error || (cfg_valid && cfg_op==4 && !device_idle);
    wire core_reset=reset || clear || start;
    bf_q8_sync sync(
        .clk(clk),.reset(core_reset),.team(team),.arrived(barrier),.stopped(halted),
        .consume(consume),.tags(tags),.send(sends | {12'd0,{4{SYSTEM && wake_team}}}),.pending(pending),
        .release_bar(satisfied),.broken(broken)
    );
    wire complete=(halted & team)==team;
    wire failed=|fault;
    wire enable=running && !failed && !abort;
    always @(posedge clk)begin
        if(reset)begin
            state<=IDLE;cursor<=0;count<=0;status<=0;wall<=0;
        end else if(start)begin
            state<=CLEAR;cursor<=0;count<=cfg_data[2:0];status<=0;wall<=0;
        end else if(abort)begin state<=FINISH;status<=3;end
        else case(state)
            CLEAR:begin
                cursor<=cursor+1'b1;
                if(&cursor)state<=START;
            end
            START:state<=RUN;
            RUN:begin
                if(failed || broken || complete)begin
                    state<=FINISH;
                    status<=failed ? 1 : broken ? 2 : 0;
                end
                if(!failed && !complete)wall<=wall+1'b1;
            end
            default:;
        endcase
    end
    localparam [3:0] WIDTHS=BIG_MASK & ((1<<HARTS)-1);
    genvar i;
    generate for(i=0;i<HARTS;i=i+1)begin: hart
        wire [31:0] addr,din,data,sram;
        wire [3:0] be;
        wire req,wr,sram_ack,ack,err,early_word;
        wire [127:0] local_line;
        wire [7:0] sin_addr;
        reg [7:0] sine[0:255];
        initial $readmemh("sin.mem",sine);
        wire priv=addr<32'h4000;
        wire add=(addr & `BF_XMASK)==`BF_XADD;
        wire swap=(addr & `BF_XMASK)==`BF_XSWAP;
        wire xram=(addr & `BF_XMASK)==`BF_XRAM;
        wire shared=xram || ((add || swap) && !wr && be==15);
        wire device=i==0 && (addr & 32'hfffff000)==`BF_XCTRL && be==15;
        // The original Fox fabric library probes the read-only capability
        // word before dispatch. Advertise only the installed compute bits.
        wire caps=HAS_CTRL && i==0 && addr==32'h40002008 && !wr && be==15;
        assign access[i]=req && shared;
        assign action[2*i+:2]=add ? 2'd2 : swap ? 2'd3 : {1'b0,wr};
        assign word_addr[16*i+:16]=addr[17:2];
        assign mask[4*i+:4]=be;
        assign payload[32*i+:32]=din;
        assign ack=priv ? sram_ack : shared ? ready[i] : device ? device_ready : 1'b1;
        assign err=!(priv || shared || device || caps) || (device && device_bad);
        assign data=priv ? sram : shared ? response[32*i+:32] : caps ? 32'hc0 : device_result;
        wire grant;
        if(i==0)begin: control
            assign device_cs=req && device;
            assign device_wr=wr;
            assign device_addr=addr;
            assign device_data=din;
            assign device_mask=be;
            assign local_grant=grant;
            assign local_dout=local_line;
        end
        b32_sram #(.CLEAR_LINE(1)) ram(
            .early_word(early_word),
            .clk(clk),.reset(reset),.clear(clear),.clear_pos({cursor,2'd0}),
            .req(req && priv),.wr(wr),.address(addr[13:2]),.lanes(be),.wdata(din),
            .ack(sram_ack),.rdata(sram),.dma_req(i==0 && local_req),
            .dma_wr(local_wr),.dma_row(local_row),.dma_be(local_be),.dma_din(local_din),
            .dma_grant(grant),.dma_dout(local_line)
        );
        wire [31:0] instruction=insn[32*i+:32];
        assign tags[16*i+:16]=instruction[15:0];
        bitfox32 #(.Q8(1),.BIG((BIG_MASK>>i)&1),.SYSTEM(SYSTEM)) cpu(
            .early_word(early_word),.local_line(local_line),
            .clk(clk),.reset(core_reset),.fire(state==START && team[i] && !abort),
            .clear_reg(clear && cursor<16),.clear_index(cursor[3:0]),
            .hart(i[1:0]),.threads(count),.widths(WIDTHS),
            .line(priv ? local_line : lines[128*i+:128]),
            .clear_vec(clear && cursor<512),.clear_slot(cursor[8:0]),
            .enabled(enable),.release_bar(satisfied),.ipi(pending[i]),
            .barrier(barrier[i]),.consume(consume[i]),.send(sends[4*i+:4]),
            .dot_issue(dot_issue[i]),.vec_load(vec_load[i]),.vec_busy(vec_busy[i]),
            .entry(entry),.words(words),.fetch(fetch[i]),.fetch_word(fetch_word[14*i+:14]),
            .insn(instruction),.pc(pc[32*i+:32]),.valid(valid[i]),.running(),
            .halted(halted[i]),.fault(fault[4*i+:4]),
            .req(req),.wr(wr),.address(addr),.wdata(din),.lanes(be),
            .ack(ack),.error(err),.rdata(data),
            .dma_irq(external_irq[i] || (i==0 && device_irq)),
            .input_data(keys),.sine(sine[sin_addr]),.sine_index(sin_addr),
            .scene_addr(scene_addr[8*i+:8]),.scene_data(scene_data[8*i+:8]),.scene_we(scene_we[i]),
            .commit(commit[i]),.show(show[i]),.reg_we(reg_we[i]),.reg_dst(reg_dst[4*i+:4]),
            .reg_data(reg_data[32*i+:32]),.cycles(cycles[32*i+:32]),.retired(retired[32*i+:32]),
            .stalls(stalls[32*i+:32]),.redirects(redirects[32*i+:32]),.timer(),.vector_pc(),
            .epc(),.cause(),.irq_status(),.irq_take(irq_take[i]),.waiting()
        );
    end
    // Keep the public pin layout invariant. Absent processors never drive
    // memory, synchronization or debug events.
    for(i=HARTS;i<4;i=i+1)begin: unused
        assign {access[i],fetch[i],consume[i],barrier[i],dot_issue[i],vec_load[i],vec_busy[i],
                valid[i],halted[i],commit[i],reg_we[i],irq_take[i],show[i],scene_we[i]}=14'd0;
        assign {action[2*i+:2],word_addr[16*i+:16],mask[4*i+:4],payload[32*i+:32]}=54'd0;
        assign {fetch_word[14*i+:14],tags[16*i+:16],sends[4*i+:4]}=34'd0;
        assign {fault[4*i+:4],reg_dst[4*i+:4],scene_addr[8*i+:8]}=16'd0;
        assign {pc[32*i+:32],cycles[32*i+:32],retired[32*i+:32],stalls[32*i+:32],
                redirects[32*i+:32],reg_data[32*i+:32],scene_data[8*i+:8]}=200'd0;
    end endgenerate
endmodule
