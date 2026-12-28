// Bitfox 8 / ISA 6.5. One 16-bit word per operation in both execution modes.
// The extension is opt-in per program. Classic cartridges keep their exact
// 8-bit PC, opcodes, bus cycles, flags and undefined-opcode NOP behavior.
module bitfox8(
    input wire clk, reset, ce, wide,
    input wire [11:0] entry, input wire [12:0] length,
    input wire [15:0] insn, input wire [7:0] din,
    output reg [11:0] pc, output reg [11:0] next_pc,
    output reg [7:0] a, x, output reg z, c,
    output wire [7:0] addr, output reg [7:0] dout,
    output wire we, show, halt, mem_read, fast,
    output reg [4:0] depth, output reg [3:0] trap
);
    wire [7:0] op=insn[15:8], k=insn[7:0];
    wire [3:0] group=op[7:4];
    wire small_store=wide && (group==6 || group==7);
    wire indexed=op==8'h04 || op==8'h05 || (wide && (op==8'h50 || op==8'h51));
    wire [8:0] index_sum={1'b0,k}+{1'b0,x};
    assign addr=small_store ? {4'b0,op[3:0]} : indexed ? index_sum[7:0] : k;
    // Only private RAM accepts the new single-cycle operations. F0..FF
    // and wrapping fast indices trap before either bus or memory can fire.
    assign fast=wide && (group==4 || (op>=8'h50 && op<=8'h58) || small_store);
    wire local_write=fast && (small_store || op==8'h41 || op==8'h4e || op==8'h4f ||
        op==8'h51 || op==8'h52 || op==8'h53 || op==8'h54 || op==8'h56 || op==8'h57);
    assign mem_read=op==8'h02 || op==8'h04 || op==8'h11 ||
                    op==8'h13 || op==8'h17 || op==8'h1b;
    assign we   = !reset && (op==8'h03 || op==8'h05 || local_write);
    assign show = !reset && op==8'h30;
    assign halt = !reset && op==8'h31;
    wire call_op=wide && group==4'hd;
    wire ret_op=wide && op==8'h32;
    reg [11:0] return_pc[0:15];
    wire [3:0] tos=depth[3:0]-4'd1;
    wire [11:0] sequential=pc+12'd1;
    wire [7:0] rhs=op==8'h0f ? x : op==8'h1e ? k : din;
    wire [15:0] product=a*rhs;
    wire [2:0] amount=k[2:0];
    wire [15:0] sign_a={{8{a[7]}},a};
    wire [8:0] shift_l={1'b0,a} << amount;
    wire [8:0] shift_r={a,1'b0} >> amount;
    wire [15:0] shift_s=sign_a >> amount;
    reg [7:0] na,nx;
    reg nc,nz,write_z,known,branch;
    // C after subtraction/comparison means no borrow. A/X loads preserve C.
    // Legacy paths are decoded first. The local store data is independent
    // of the read port except for explicitly atomic read-modify-write ops.
    always @* begin
        na=a; nx=x; nc=c; nz=z; write_z=0; known=1; branch=0;
        next_pc=wide ? sequential : {4'd0,sequential[7:0]};
        case(op)
            8'h00: ;
            8'h01: begin na=k; write_z=1; end
            8'h02,8'h04: begin na=din; write_z=1; end
            8'h03,8'h05: ;
            8'h06: begin nx=a; nz=a==0; end
            8'h07: begin na=x; write_z=1; end
            8'h08: begin nx=x+8'd1; nz=nx==0; end
            8'h09: begin nx=x-8'd1; nz=nx==0; end
            8'h10: begin {nc,na}={1'b0,a}+{1'b0,k}; write_z=1; end
            8'h11: begin {nc,na}={1'b0,a}+{1'b0,din}; write_z=1; end
            8'h12: begin na=a-k; nc=a>=k; write_z=1; end
            8'h13: begin na=a-din; nc=a>=din; write_z=1; end
            8'h14: begin na=a&k; write_z=1; end
            8'h15: begin na=a|k; write_z=1; end
            8'h16: begin na=a^k; write_z=1; end
            8'h17: begin na=a^din; write_z=1; end
            8'h18: begin {nc,na}={a,1'b0}; write_z=1; end
            8'h19: begin {na,nc}={1'b0,a}; write_z=1; end
            8'h1a: begin nz=a==k; nc=a>=k; end
            8'h1b: begin nz=a==din; nc=a>=din; end
            8'h20: branch=1;
            8'h21: branch=z;
            8'h22: branch=!z;
            8'h23: branch=c;
            8'h24: branch=!c;
            8'h30: ;
            8'h31: next_pc=pc;
            default: if(wide)begin
                case(op)
                    8'h0a: begin nx=k; nz=k==0; end // LIX
                    8'h0b: begin nx=a; na=x; write_z=1; end
                    8'h0c: begin {nc,na}={1'b0,a}+{1'b0,x}; write_z=1; end
                    8'h0d: begin na=a-x; nc=a>=x; write_z=1; end
                    8'h0e: begin nz=a==x; nc=a>=x; end
                    8'h0f,8'h1e,8'h4a: begin
                        {nx,na}=product; nc=|nx; write_z=1;
                    end
                    8'h1c: begin {nc,na}={1'b0,a}+{1'b0,k}+{8'd0,c}; write_z=1; end
                    8'h1d: begin {nc,na}={1'b0,a}+{1'b0,~k}+{8'd0,c}; write_z=1; end
                    8'h1f: begin na=0-a; nc=a==0; write_z=1; end
                    8'h25: begin na=shift_l[7:0]; if(amount!=0)nc=shift_l[8]; write_z=1; end
                    8'h26: begin na=shift_r[8:1]; if(amount!=0)nc=shift_r[0]; write_z=1; end
                    8'h27: begin na=shift_s[7:0]; if(amount!=0)nc=shift_r[0]; write_z=1; end
                    8'h28: begin na=a<k?a:k; write_z=1; end
                    8'h29: begin na=a>k?a:k; write_z=1; end
                    8'h2a: begin na=~a; write_z=1; end
                    8'h2b: nc=0;
                    8'h2c: nc=1;
                    8'h2d: begin {nc,na}={a,c}; write_z=1; end
                    8'h2e: begin {na,nc}={c,a}; write_z=1; end
                    8'h2f: nz=(a&k)==0;
                    8'h32: next_pc=return_pc[tos];
                    8'h33: ; // explicit TRAP
                    8'h40,8'h50: begin na=din; write_z=1; end
                    8'h41,8'h51,8'h54,8'h56,8'h59: ;
                    8'h42,8'h52: begin {nc,na}={1'b0,a}+{1'b0,din}; write_z=1; end
                    8'h43: begin na=a-din; nc=a>=din; write_z=1; end
                    8'h44: begin nz=a==din; nc=a>=din; end
                    8'h45: begin na=a&din; write_z=1; end
                    8'h46: begin na=a|din; write_z=1; end
                    8'h47: begin na=a^din; write_z=1; end
                    8'h48,8'h57: begin {nc,na}={1'b0,a}+{1'b0,din}+{8'd0,c}; write_z=1; end
                    8'h49: begin {nc,na}={1'b0,a}+{1'b0,~din}+{8'd0,c}; write_z=1; end
                    8'h4b: begin na=a<din?a:din; write_z=1; end
                    8'h4c: begin na=a>din?a:din; write_z=1; end
                    8'h4d,8'h53: begin na=din-a; nc=din>=a; write_z=1; end
                    8'h4e: begin {nc,na}={1'b0,din}+9'd1; write_z=1; end
                    8'h4f: begin na=din-8'd1; nc=din!=0; write_z=1; end
                    8'h55: begin nx=din; nz=din==0; end
                    8'h58: nz=(a&din)==0;
                    default: case(group)
                        4'h6: ; // SET [low nibble], imm8
                        4'h7: begin {nc,na}={1'b0,din}+{1'b0,k}; write_z=1; end
                        4'h8,4'hd: branch=1;
                        4'h9: branch=z;
                        4'ha: branch=!z;
                        4'hb: branch=c;
                        4'hc: branch=!c;
                        4'he: branch=c&&!z;
                        4'hf: branch=!c||z;
                        default: known=0;
                    endcase
                endcase
            end
        endcase
        if(write_z)nz=na==0;
        if(branch)next_pc=op[7]?insn[11:0]:{4'd0,k};
        dout=a;
        if(local_write)begin
            if(group==6)dout=k;
            else if(op==8'h54)dout=0;
            else if(op==8'h56)dout=x;
            else dout=na;
        end
        trap=0;
        if(wide)begin
            if({1'b0,pc}>=length)trap=1;  // truncated image / invalid target
            else if(!known || ((op>=8'h25 && op<=8'h27) && k>7))trap=2;
            else if(fast && (addr>=240 || (indexed && index_sum[8])))trap=3;
            else if(call_op && depth==16)trap=4;
            else if(ret_op && depth==0)trap=5;
            else if((op==8'h59 && a>=k) || op==8'h33)trap=6;
            else if(pc==12'hfff && ((!branch && !ret_op && !halt) || call_op))trap=7;
        end
    end
    always @(posedge clk)begin
        if(reset)begin
            pc<=wide?entry:12'd0; a<=0; x<=0; z<=1; c<=0; depth<=0;
        end else if(ce && trap==0 && !halt)begin
            pc<=next_pc; a<=na; x<=nx; z<=nz; c<=nc;
            if(call_op)begin
                return_pc[depth[3:0]]<=sequential;
                depth<=depth+5'd1;
            end else if(ret_op)depth<=depth-5'd1;
        end
    end
endmodule
