// Bitfox 8. Harvard, 256 x 16 program per bank + 8-bit data address.
// Only retire at ce. The wrapper stretches data operations until B/R.
module bitfox8(
    input wire clk, reset, ce,
    input wire [15:0] insn,
    input wire [7:0] din,
    output reg [7:0] pc, a, x,
    output reg z, c,
    output wire [7:0] addr, dout,
    output wire we, show, halt, mem_read
);
    wire [7:0] op = insn[15:8];
    wire [7:0] k  = insn[7:0];
    assign addr = (op==8'h04 || op==8'h05) ? x+k : k;
    assign dout = a;
    assign mem_read=(op==8'h02 || op==8'h04 || op==8'h11 ||
                     op==8'h13 || op==8'h17 || op==8'h1b);
    assign we   = !reset && (op==8'h03 || op==8'h05);
    assign show = !reset && op==8'h30;
    assign halt = !reset && op==8'h31;
    reg [7:0] na, nx, npc;
    reg nc, nz;
    // C=1 after SUB/CMP means no borrow. Loads leave carry intact.
    always @* begin
        na=a; nx=x; nc=c; nz=z; npc=pc+8'd1;
        case (op)
            8'h01: na=k;                         // LDI
            8'h02: na=din;                       // LDA
            8'h03: ;                             // STA
            8'h04: na=din;                       // LDX (A <- [X+k])
            8'h05: ;                             // STX ([X+k] <- A)
            8'h06: nx=a;                         // TAX
            8'h07: na=x;                         // TXA
            8'h08: nx=x+8'd1;                    // INX
            8'h09: nx=x-8'd1;                    // DEX
            8'h10: {nc,na}={1'b0,a}+{1'b0,k};    // ADDI
            8'h11: {nc,na}={1'b0,a}+{1'b0,din};  // ADD
            8'h12: begin na=a-k; nc=(a>=k); end   // SUBI
            8'h13: begin na=a-din; nc=(a>=din); end // SUB
            8'h14: na=a & k;                     // ANDI
            8'h15: na=a | k;                     // ORI
            8'h16: na=a ^ k;                     // XORI
            8'h17: na=a ^ din;                   // XOR
            8'h18: {nc,na}={a,1'b0};             // SHL
            8'h19: {na,nc}={1'b0,a};             // SHR
            8'h1a: begin nz=(a==k); nc=(a>=k); end // CMPI
            8'h1b: begin nz=(a==din); nc=(a>=din); end // CMP
            8'h20: npc=k;                        // JMP
            8'h21: if(z) npc=k;                  // JZ
            8'h22: if(!z) npc=k;                 // JNZ
            8'h23: if(c) npc=k;                  // JC
            8'h24: if(!c) npc=k;                 // JNC
            8'h30: ;                             // SHOW, video strobe
            8'h31: npc=pc;                       // HLT
            default: ;                           // NOP
        endcase
        case(op)
            8'h01,8'h02,8'h04,8'h07,
            8'h10,8'h11,8'h12,8'h13,8'h14,8'h15,8'h16,8'h17,8'h18,8'h19: nz=(na==0);
            8'h06,8'h08,8'h09: nz=(nx==0);
            default: ;
        endcase
    end
    always @(posedge clk) begin
        if (reset) begin
            pc<=0; a<=0; x<=0; z<=1; c<=0;
        end else if (ce) begin
            pc<=npc; a<=na; x<=nx; z<=nz; c<=nc;
        end
    end
endmodule
