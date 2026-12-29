// Bitfox B32. Two stages (synchronous instruction fetch, execute/retire).
// A taken transfer invalidates the speculative fetch. A long instruction
// freezes both stages, including all three register sources, until response.
// No store or destination update is allowed on a faulting instruction.
module bitfox32(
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
    output wire [3:0] irq_status,output wire irq_take,output wire waiting
);
    `include "b32_isa.vh"
    wire [7:0] op=insn[31:24];
    wire [3:0] rd=insn[23:20],ra=insn[19:16],rb=insn[15:12];
    wire [15:0] imm=insn[15:0];
    wire [31:0] simm={{16{imm[15]}},imm};
    wire [31:0] uimm={16'd0,imm};
    wire [31:0] wide={{12{insn[19]}},insn[19:0]};
    wire [31:0] limit={15'd0,words,2'b00};
    wire [31:0] fall=pc+4;
    (* ram_style="distributed" *) reg [31:0] regs[0:15];
    wire [31:0] a=ra==0?0:regs[ra];
    wire [31:0] b=rb==0?0:regs[rb];
    wire [31:0] d=rd==0?0:regs[rd];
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

    wire math=op>=B_MUL && op<=B_REMU;
    wire load=op>=B_LB && op<=B_LW;
    wire store=op>=B_SB && op<=B_SW;
    wire mem=load || store || op==B_SHOW;
    wire word_op=op==B_LW || op==B_SW || op==B_SHOW;
    wire half_op=op==B_LH || op==B_LHU || op==B_SH;
    wire [31:0] ea=a+simm;
    assign address=op==B_SHOW ? 32'h40000020 : ea;
    assign lanes=word_op ? 4'hf : half_op ? (ea[1]?4'hc:4'h3) : (4'h1<<ea[1:0]);
    assign wdata=op==B_SHOW ? 32'd1 : word_op ? d :
                 half_op ? {2{d[15:0]}} : {4{d[7:0]}};
    assign wr=store || op==B_SHOW;
    wire [31:0] shifted=rdata>>{ea[1:0],3'b000};
    assign scene_addr=insn[7:0];
    assign scene_data=d[7:0];
    assign sine_index=a[7:0];

    // The interrupt interface can only redirect between instructions. A
    // running AXI request, SRAM read or divide always completes first.
    reg pending,ie,handler,alarm;
    assign waiting=pending;
    assign irq_status={dma_irq,alarm,handler,ie};
    wire execute=running && valid && !reset;
    assign irq_take=execute && !pending && ie && !handler && (alarm || dma_irq) && pc<limit;
    wire [31:0] product;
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
                    default:exception=7;
                endcase
            end
            B_CSRW:begin
                writeback=0;
                if(insn[19:0]==6)begin
                    if(d[1:0]!=0 || d>=limit)exception=3;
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
                value=product;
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
            default:exception=2;
        endcase
        if(((op>=B_ADD && op<=B_CLZ) || math) && insn[11:0]!=0)exception=2;
        if((op==B_CLZ || op==B_SIN || op==B_SEXTB || op==B_SEXTH) && imm!=0)exception=2;
        if(op>=B_SHLI && op<=B_RORI && imm[15:5]!=0)exception=2;
        if((word_op && address[1:0]!=0) || (half_op && ea[0]))exception=4;
        if(redirect && (target[1:0]!=0 || target>=limit))exception=3;
        if(pc>=limit || pc[1:0]!=0)exception=1;
    end
    wire active=execute && !irq_take && exception==0;
    assign req=active && mem;
    b32_math unit(.clk(clk),.reset(reset),.issue(active && math && !pending),
        .op(op),.a(a),.b(b),.acc(d),.done(math_done),.result(product));
    wire bus_bad=req && ack && error;
    wire fail=execute && !irq_take && (exception!=0 || bus_bad);
    assign commit=active && (!math || math_done) && (!mem || (ack && !error));
    assign reg_we=commit && writeback && rd!=0;
    assign reg_dst=rd;
    assign reg_data=value;
    assign scene_we=commit && op==B_OUT;
    assign show=commit && op==B_SHOW;
    wire stop=commit && op==B_HLT;
    // Only an immediately usable sequential word enters X. Redirects
    // refill next cycle. A fault or stopped dispatch never advances PC.
    assign fetch=running && !reset && (!valid || (commit && !redirect && !show && !stop));
    assign fetch_word=valid ? fall[15:2] : pc[15:2];
    wire [3:0] wa=clear_reg?clear_index:rd;
    wire [31:0] wd=clear_reg?(clear_index==13?32'h4000:32'd0):value;
    always @(posedge clk)if(clear_reg || reg_we)regs[wa]<=wd;

    always @(posedge clk)begin
        if(reset)begin
            running<=0;halted<=0;fault<=0;pc<={16'd0,entry};valid<=0;pending<=0;
            cycles<=0;retired<=0;stalls<=0;redirects<=0;
            ie<=0;handler<=0;alarm<=0;timer<=0;vector_pc<=0;epc<=0;cause<=0;
        end else if(!running)begin
            if(fire && !halted && fault==0)running<=1;
        end else begin
            cycles<=cycles+1'b1;
            if(timer!=0)begin
                timer<=timer-1'b1;
                if(timer==1)alarm<=1;
            end
            pending<=active && !commit && !bus_bad;
            if(!valid)valid<=1;
            else if(irq_take)begin
                epc<=pc;pc<=vector_pc;ie<=0;handler<=1;
                cause<=alarm?2'd1:2'd2;
                if(alarm)alarm<=0;
                valid<=0;redirects<=redirects+1'b1;
            end else if(fail)begin
                fault<=bus_bad?4'd8:exception;running<=0;valid<=0;
            end else if(commit)begin
                retired<=retired+1'b1;
                if(!stop)pc<=redirect?target:fall;
                if(redirect)redirects<=redirects+1'b1;
                if(redirect || stop || show)valid<=0;
                if(show || stop)running<=0;
                if(stop)halted<=1;
                if(op==B_EI)ie<=1;
                if(op==B_DI)ie<=0;
                if(op==B_IRET)begin ie<=1;handler<=0;end
                if(op==B_CSRW)begin
                    if(imm==4)begin timer<=d;alarm<=0;end
                    if(imm==6)vector_pc<=d;
                end
            end else stalls<=stalls+1'b1;
        end
    end
endmodule
