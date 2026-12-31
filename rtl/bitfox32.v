// Bitfox B32. Synchronous fetch, execute and optional forwarded writeback.
// A blocking request freezes the instruction and all three logical sources.
// No store or destination update is allowed on a faulting instruction.
module bitfox32 #(parameter integer Q8=0,BIG=1,SYSTEM=0)(
    input wire clk,reset,fire,clear_reg,
    input wire [3:0] clear_index,
    input wire [15:0] entry,input wire [14:0] words,
    output wire fetch,output wire [13:0] fetch_word,input wire [31:0] insn,
    output reg [31:0] pc,output reg valid,running,halted,
    output reg [3:0] fault,
    output wire req,wr,output wire [31:0] address,wdata,
    output wire [3:0] lanes,input wire ack,error,input wire [31:0] rdata,
    input wire dma_irq,input wire [31:0] input_data,input wire [7:0] sine,
    output wire [7:0] sine_index,scene_addr,scene_data,output wire scene_we,
    output wire commit,show,reg_we,output wire [3:0] reg_dst,
    output wire [31:0] reg_data,
    output reg [31:0] cycles,retired,stalls,redirects,
    output reg [31:0] timer,vector_pc,epc,output reg [1:0] cause,
    output wire [3:0] irq_status,output wire irq_take,output wire waiting,
    // Optional Q8 team port. Classic B32 never samples these signals.
    input wire [1:0] hart,input wire [2:0] threads,input wire [3:0] widths,
    input wire [127:0] line,local_line,output wire early_word,
    input wire clear_vec,input wire [8:0] clear_slot,
    input wire enabled,release_bar,ipi,output wire barrier,consume,output wire [3:0] send,
    output wire dot_issue,vec_load,vec_busy
);
    `include "b32_isa.vh"
    `include "q8_isa.vh"
    wire [7:0] op=insn[31:24];
    wire [3:0] rd=insn[23:20],ra=insn[19:16],rb=insn[15:12];
    wire [15:0] imm=insn[15:0];
    wire [31:0] simm={{16{imm[15]}},imm};
    wire [31:0] uimm={16'd0,imm};
    wire [31:0] wide={{12{insn[19]}},insn[19:0]};
    wire [31:0] limit={15'd0,words,2'b00};
    wire [31:0] fall=pc+4;
    (* ram_style="distributed" *) reg [31:0] regs[0:15];
    localparam integer PIPE=Q8 && BIG ? 1 : 0;
    wire [31:0] a,b,d;
    // Keep the combinational retire path entirely out of the E core's
    // operand muxes, even before constant folding in the synthesis tool.
    generate if(PIPE)begin: bypass_wb
        assign a=ra==0 ? 0 : reg_we && ra==reg_dst ? reg_data : regs[ra];
        assign b=rb==0 ? 0 : reg_we && rb==reg_dst ? reg_data : regs[rb];
        assign d=rd==0 ? 0 : reg_we && rd==reg_dst ? reg_data : regs[rd];
    end else begin: direct_read
        assign a=ra==0 ? 0 : regs[ra];
        assign b=rb==0 ? 0 : regs[rb];
        assign d=rd==0 ? 0 : regs[rd];
    end endgenerate
    wire [4:0] shift=op[5]?imm[4:0]:b[4:0];
    wire [4:0] complement=5'd0-shift;
    wire lt=(a^32'h80000000)<(b^32'h80000000);
    function [31:0] count_zero;
        input [31:0] val;
        reg [31:0] t;
        reg [4:0] n;
        begin
            t=val;
            n[4]=!(|t[31:16]);if(n[4])t=t<<16;
            n[3]=!(|t[31:24]);if(n[3])t=t<<8;
            n[2]=!(|t[31:28]);if(n[2])t=t<<4;
            n[1]=!(|t[31:30]);if(n[1])t=t<<2;
            n[0]=!t[31];
            count_zero=val==0 ? 32'd32 : {27'd0,n};
        end
    endfunction

    wire scalar_dot=Q8 && op==B_DOT8;
    wire math=op>=B_MUL && op<=B_REMU && !scalar_dot;
    wire [31:0] accumulator,summary,packed_bytes,scalar_result;
    wire scalar_done;
    wire vload=Q8 && op>=Q_LX && op<=Q_LY8;
    wire vdot=Q8 && (op==Q_DOT || op==Q_FIRST || op==Q_BASE);
    wire vstore=Q8 && op==Q_ST;
    wire atomic=Q8 && (op==Q_ADD || op==Q_SWAP);
    wire shared=Q8 && (op==Q_LW || op==Q_SW || op==Q_ST);
    wire load=op>=B_LB && op<=B_LW;
    wire store=op>=B_SB && op<=B_SW;
    wire mem=load || store || (!Q8 && op==B_SHOW) || vload || shared || atomic;
    wire word_op=op==B_LW || op==B_SW || op==B_SHOW || vload || shared || atomic;
    wire half_op=op==B_LH || op==B_LHU || op==B_SH;
    wire [31:0] displacement=vload ? {{18{imm[10]}},imm[10:0],3'b000} :
                             vstore ? {{16{imm[13]}},imm[13:0],2'b00} : simm;
    wire [31:0] ea=a+displacement;
    assign address=op==B_SHOW ? 32'h40000020 :
        atomic ? {(op==Q_ADD ? 14'h840 : 14'h880),a[17:0]} :
        shared ? {14'h800,ea[17:0]} : ea;
    assign lanes=word_op ? 4'hf : half_op ? (ea[1]?4'hc:4'h3) : (4'h1<<ea[1:0]);
    assign wdata=op==B_SHOW ? 32'd1 : atomic ? b : vstore ? accumulator :
                 Q8 && load ? 32'd1 : word_op ? d :
                 half_op ? {2{d[15:0]}} : {4{d[7:0]}};
    assign wr=store || op==B_SHOW || (Q8 && op==Q_SW) || vstore;
    wire [31:0] shifted=rdata>>{ea[1:0],3'b000};
    assign scene_addr=insn[7:0];
    assign scene_data=d[7:0];
    assign sine_index=a[7:0];

    // The interrupt interface can only redirect between instructions. A
    // running AXI request, SRAM read or divide always completes first.
    reg pending,ie,handler,alarm;
    localparam integer KERNEL=Q8 && SYSTEM ? 1 : 0;
    reg [7:0] service;
    reg vector_access;
    wire idle_wait=KERNEL && op==Q_WFI && insn[23:0]==0 && fall<limit;
    wire vector_op=(op>=Q_LX && op<=Q_REDUCE) || (op>=Q_ST && op<=Q_QUAD);
    assign waiting=pending;
    assign irq_status={dma_irq,alarm,handler,ie};
    wire clocked=!Q8 || enabled;
    wire execute=running && valid && !reset && clocked;
    wire message=Q8 && ipi;
    assign irq_take=execute && !pending && ie && !handler && (alarm || message || dma_irq) && pc<limit;
    wire vready,hazard;
    wire [31:0] rounded=a+b+32'd256;
    wire [31:0] clipped=rounded[31] ? 0 : |rounded[30:16] ? 32'd127 : {25'd0,rounded[15:9]};
    wire [31:0] product,low_product;
    wire piped_mul=PIPE && (op==B_MUL || op==B_MAC);
    assign early_word=PIPE && op==B_LW && address<16384;
    wire math_done;
    reg [31:0] value;
    reg [3:0] exception;
    reg redirect,writeback;
    reg [31:0] target;
    always @* begin
        value=0;exception=0;redirect=0;writeback=1;
        target=fall+(simm<<2);
        case(op)
            B_NOP,B_HLT,B_SHOW,B_EI,B_DI,B_IRET,B_TRAP:begin
                writeback=0;
                if(insn[23:0]!=0)exception=2;
                else if(op==B_TRAP)exception=6;
                else if(op==B_IRET)begin
                    target=epc;redirect=1;
                    if(!handler)exception=7;
                end
            end
            B_IN:begin value=input_data;if(insn[19:0]>3)exception=2;end
            B_OUT:begin writeback=0;if(insn[19:8]!=0)exception=2;end
            B_SIN:value={24'd0,sine};
            B_CSRR:begin
                case(insn[19:0])
                    0:value=cycles;
                    1:value=retired;
                    2:value=stalls;
                    3:value=redirects;
                    4:value=timer;
                    5:value={28'd0,irq_status};
                    6:value=vector_pc;
                    7:value=epc;
                    8:value={30'd0,cause};
                    9:value=limit;
                    10:if(Q8)value={30'd0,hart};else exception=7;
                    11:if(Q8)value={29'd0,threads};else exception=7;
                    12:if(Q8)value={28'd0,widths};else exception=7;
                    13:if(Q8)value={31'd0,ipi};else exception=7;
                    14:if(KERNEL)value={24'd0,service};else exception=7;
                    15:if(KERNEL)value={31'd0,vector_access};else exception=7;
                    default:exception=7;
                endcase
            end
            B_CSRW:begin
                writeback=0;
                if(insn[19:0]==6 || (KERNEL && handler && insn[19:0]==7))begin
                    if(d[1:0]!=0 || d>=limit)exception=3;
                end else if(KERNEL && handler && insn[19:0]==15)begin
                    if(|d[31:1])exception=7;
                end else if(insn[19:0]!=4)exception=7;
            end
            B_ADD:value=a+b;
            B_SUB:value=a-b;
            B_AND:value=a&b;
            B_OR:value=a|b;
            B_XOR:value=a^b;
            B_SHL,B_SHLI:value=a<<shift;
            B_SHR,B_SHRI:value=a>>shift;
            B_SAR,B_SARI:value=$signed(a)>>>shift;
            B_ROR,B_RORI:value=(a>>shift)|(a<<complement);
            B_SLT:value={31'd0,lt};
            B_SLTU:value={31'd0,a<b};
            B_MIN:value=lt?a:b;
            B_MAX:value=lt?b:a;
            B_MINU:value=a<b?a:b;
            B_MAXU:value=a<b?b:a;
            B_CLZ:value=count_zero(a);
            B_ADDI:value=a+simm;
            B_ANDI:value=a&uimm;
            B_ORI:value=a|uimm;
            B_XORI:value=a^uimm;
            B_SLTI:value={31'd0,(a^32'h80000000)<(simm^32'h80000000)};
            B_SLTIU:value={31'd0,a<simm};
            B_LUI:begin value={imm,16'd0};if(ra!=0)exception=2;end
            B_MOVI:value=wide;
            B_SEXTB:value={{24{a[7]}},a[7:0]};
            B_SEXTH:value={{16{a[15]}},a[15:0]};
            B_MUL,B_MULH,B_MULHU,B_MAC,B_DOT8,B_DIV,B_DIVU,B_REM,B_REMU:begin
                value=scalar_dot ? scalar_result : product;
                if(op>=B_DIV && b==0)exception=5;
            end
            B_LB:value={{24{shifted[7]}},shifted[7:0]};
            B_LBU:value={24'd0,shifted[7:0]};
            B_LH:value={{16{shifted[15]}},shifted[15:0]};
            B_LHU:value={16'd0,shifted[15:0]};
            B_LW:value=rdata;
            B_SB,B_SH,B_SW:writeback=0;
            B_BEQ,B_BNE,B_BLT,B_BGE,B_BLTU,B_BGEU:begin
                writeback=0;
                case(op)
                    B_BEQ:redirect=d==a;
                    B_BNE:redirect=d!=a;
                    B_BLT:redirect=(d^32'h80000000)<(a^32'h80000000);
                    B_BGE:redirect=(d^32'h80000000)>=(a^32'h80000000);
                    B_BLTU:redirect=d<a;
                    default:redirect=d>=a;
                endcase
            end
            B_JAL:begin value=fall;target=fall+(wide<<2);redirect=1;end
            B_JALR:begin value=fall;target=ea;redirect=1;end
            Q_BAR:begin writeback=0;if(insn[23:16]!=0)exception=2;end
            Q_WAIT,Q_FENCE:begin
                writeback=0;
                if(insn[23:0]!=0)exception=2;
                else if(op==Q_WAIT && (ie || handler))exception=7;
            end
            Q_SEND:begin writeback=0;if(insn[19:0]!=0)exception=2;end
            Q_SVC,Q_WFI:begin
                writeback=0;
                if(!KERNEL || |insn[23:8] || (op==Q_WFI && |insn[7:0]))exception=2;
                else if(!ie || handler)exception=7;
                else if(fall>=limit)exception=3;
                else if(op==Q_SVC)begin target=vector_pc;redirect=1;end
            end
            Q_ADD,Q_SWAP:begin
                value=rdata;
                if(insn[11:0]!=0)exception=2;
                else if(|a[31:18])exception=8;
            end
            Q_LW,Q_SW,Q_ST:begin
                value=rdata;writeback=op==Q_LW;
                if(|ea[31:18])exception=8;
            end
            Q_LX,Q_LY,Q_LX8,Q_LY8:begin
                writeback=0;
                if((|ea[2:0]) || (!op[1] && ea[3]))exception=4;
                else if(ea>=16384 && ea[31:18]!=14'h800)exception=8;
            end
            Q_DOT,Q_FIRST,Q_BASE:writeback=0;
            Q_SEED,Q_READ,Q_BIAS,Q_QUAD:begin
                writeback=op==Q_READ || op==Q_QUAD;
                value=op==Q_QUAD ? packed_bytes : accumulator;
                if(op==Q_QUAD && KERNEL)begin
                    if(|insn[19:8] || imm[7:6]==3 || |imm[1:0])exception=2;
                end else if(insn[19:6]!=0 || (op==Q_QUAD && imm[1:0]!=0))exception=2;
            end
            Q_REDUCE:begin value=summary;if(insn[19:0]!=0)exception=2;end
            Q_CLIP,Q_PACK:begin
                value=op==Q_CLIP ? clipped : {b[7:0],a[31:8]};
                if(insn[11:0]!=0)exception=2;
            end
            default:exception=2;
        endcase
        if(!Q8 && op>=Q_BAR)exception=2;
        if(KERNEL && !vector_access && vector_op)exception=7;
        if(((op>=B_ADD && op<=B_CLZ) || math || scalar_dot) && insn[11:0]!=0)exception=2;
        if((op==B_CLZ || op==B_SIN || op==B_SEXTB || op==B_SEXTH) && imm!=0)exception=2;
        if(op>=B_SHLI && op<=B_RORI && imm[15:5]!=0)exception=2;
        if((word_op && address[1:0]!=0) || (half_op && ea[0]))exception=4;
        if(redirect && (target[1:0]!=0 || target>=limit))exception=3;
        if(pc>=limit || pc[1:0]!=0)exception=1;
    end
    wire active=execute && !irq_take && exception==0;
    assign req=active && mem && !(vstore && hazard);
    b32_math #(.FAST(Q8 && BIG ? 1 : 0),.SCALAR_DOT(Q8 ? 0 : 1)) unit(
        .clk(clk),.reset(reset),.issue(active && math && !pending),
        .op(op),.a(a),.b(b),.acc(d),.done(math_done),.result(product),.low_product(low_product));
    wire bus_bad=req && ack && error;
    wire fail=execute && !irq_take && (exception!=0 || bus_bad);
    assign barrier=Q8 && active && op==Q_BAR && !vec_busy;
    assign send=Q8 && commit && op==Q_SEND ? d[3:0] : 4'd0;
    assign consume=Q8 && ((commit && op==Q_WAIT) || (irq_take && !alarm && message));
    wire hold=Q8 && (idle_wait || (op==Q_BAR && !(barrier && release_bar)) || (op==Q_WAIT && !message) ||
        (vdot && !vready) || (scalar_dot && !scalar_done) ||
        ((op==Q_READ || op==Q_QUAD || vstore) && hazard) ||
        ((op==Q_SEED || op==Q_BIAS || op==Q_FENCE || op==B_HLT || op==B_SHOW) && vec_busy));
    assign commit=active && !hold && (!math || piped_mul || math_done) && (!mem || (ack && !error));
    assign dot_issue=vdot && commit;
    assign vec_load=vload && commit;
    generate if(Q8)begin: simd
        wire [63:0] half_line=ea[3] ? line[127:64] : line[63:0];
        bf_q8_vector #(.BIG(BIG)) vector(
            .clk(clk),.reset(reset),.clear(clear_vec),.index(clear_slot),
            .load(vec_load),.bank(op[0]),.slot({rd,imm[15:11]}),
            .line(op[1] ? {64'd0,half_line} : line),
            .issue(dot_issue),.first(op==Q_FIRST),.seed(commit && op==Q_SEED),
            .with_base(op==Q_BASE),.set_base(commit && op==Q_BIAS),
            .scalar_req(active && scalar_dot),.a(a),.b(b),
            .scalar_done(scalar_done),.scalar_result(scalar_result),
            .dst(insn[23:18]),.left(insn[17:9]),.right(insn[8:0]),.scalar(d),
            .sel(vstore ? {rd,imm[15:14]} : imm[5:0]),.quad(op==Q_QUAD),
            .scale(KERNEL ? imm[7:6] : 2'd0),
            .value(accumulator),.summary(summary),.packed_bytes(packed_bytes),
            .ready(vready),.busy(vec_busy),.hazard(hazard)
        );
    end else begin: scalar_only
        assign vready=0;assign vec_busy=0;assign hazard=0;
        assign accumulator=0;assign summary=0;assign packed_bytes=0;
        assign scalar_done=0;assign scalar_result=0;
    end endgenerate
    wire install=commit && writeback && rd!=0;
    // Single, in-order architectural write port. A committed multiply or
    // local LW cannot subsequently fault. Its result is available at the
    // following edge, including for a dependent store, branch or MAC.
    generate if(PIPE)begin: writeback_stage
        reg enable,multiply,from_ram;
        reg [1:0] lane;
        reg [3:0] dest;
        reg [31:0] operand;
        always @(posedge clk)begin
            enable<=install;
            if(install)begin
                multiply<=piped_mul;from_ram<=early_word;
                dest<=rd;lane<=address[3:2];
                operand<=piped_mul ? (op==B_MAC ? d : 32'd0) : value;
            end
        end
        wire [31:0] loaded=lane==0 ? local_line[31:0] : lane==1 ? local_line[63:32] :
                           lane==2 ? local_line[95:64] : local_line[127:96];
        assign reg_we=enable && !reset;
        assign reg_dst=dest;
        assign reg_data=from_ram ? loaded : multiply ? low_product+operand : operand;
    end else begin: direct_writeback
        assign reg_we=install;
        assign reg_dst=rd;
        assign reg_data=value;
    end endgenerate
    assign scene_we=commit && op==B_OUT;
    assign show=commit && op==B_SHOW;
    wire stop=commit && op==B_HLT;
    // Wide cores direct the synchronous fetch to a resolved branch target
    // on the retirement edge. No prediction or wrong-path side effects.
    wire bypass=Q8 && BIG;
    wire pause=show && !Q8;
    assign fetch=running && clocked && !reset && (!valid || (commit && (!redirect || bypass) && !pause && !stop));
    assign fetch_word=!valid ? pc[15:2] : bypass && redirect ? target[15:2] : fall[15:2];
    wire [3:0] wa=clear_reg?clear_index:reg_dst;
    wire [31:0] wd=clear_reg?(clear_index==13?32'h4000:32'd0):reg_data;
    always @(posedge clk)if(clear_reg || reg_we)regs[wa]<=wd;

    always @(posedge clk)begin
        if(reset)begin
            running<=0;halted<=0;fault<=0;pc<={16'd0,entry};valid<=0;pending<=0;
            cycles<=0;retired<=0;stalls<=0;redirects<=0;
            ie<=0;handler<=0;alarm<=0;timer<=0;vector_pc<=0;epc<=0;cause<=0;
            service<=0;vector_access<=1;
        end else if(!running)begin
            if(fire && !halted && fault==0)running<=1;
        end else if(clocked)begin
            cycles<=cycles+1'b1;
            if(timer!=0)begin
                timer<=timer-1'b1;
                if(timer==1)alarm<=1;
            end
            // A sleeping thread has no pending transaction. An interrupt
            // arriving before or during WFI returns past that instruction.
            pending<=active && !commit && !bus_bad && !idle_wait;
            if(!valid)valid<=1;
            else if(irq_take)begin
                epc<=idle_wait ? fall : pc;pc<=vector_pc;ie<=0;handler<=1;
                cause<=alarm ? 2'd1 : message ? 2'd3 : 2'd2;
                if(alarm)alarm<=0;
                valid<=0;redirects<=redirects+1'b1;
            end else if(fail)begin
                fault<=bus_bad?4'd8:exception;running<=0;valid<=0;
            end else if(commit)begin
                retired<=retired+1'b1;
                if(!stop)pc<=redirect?target:fall;
                if(redirect)redirects<=redirects+1'b1;
                if((redirect && !bypass) || stop || pause)valid<=0;
                if(pause || stop)running<=0;
                if(stop)halted<=1;
                if(op==B_EI)ie<=1;
                if(op==B_DI)ie<=0;
                if(op==B_IRET)begin ie<=1;handler<=0;end
                if(KERNEL && op==Q_SVC)begin
                    service<=imm[7:0];epc<=fall;ie<=0;handler<=1;cause<=0;
                end
                if(op==B_CSRW)begin
                    if(imm==4)begin timer<=d;alarm<=0;end
                    if(imm==6)vector_pc<=d;
                    if(KERNEL && imm==7)epc<=d;
                    if(KERNEL && imm==15)vector_access<=d[0];
                end
            end else stalls<=stalls+1'b1;
        end
    end
endmodule
