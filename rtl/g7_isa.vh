// G7 instruction format [op:8, D:4, A:4, B:4, immediate:12].
// The assembler and the opcode tests consume the same published encodings.
`ifndef G7_ISA_VH
`define G7_ISA_VH
`define G7_END     8'h00  // N
`define G7_BAR     8'h01  // N
`define G7_FENCE   8'h02  // N
`define G7_TRAP    8'h03  // N
`define G7_JMP     8'h04  // J
`define G7_BZ      8'h05  // Z
`define G7_BNZ     8'h06  // Z
`define G7_BLT     8'h07  // B
`define G7_BGE     8'h08  // B
`define G7_NOP     8'h09  // N
`define G7_LI      8'h10  // I
`define G7_ADDI    8'h11  // H
`define G7_ADD     8'h12  // S
`define G7_SUB     8'h13  // S
`define G7_MUL     8'h14  // S
`define G7_AND     8'h15  // S
`define G7_OR      8'h16  // S
`define G7_XOR     8'h17  // S
`define G7_SHL     8'h18  // H
`define G7_SHR     8'h19  // H
`define G7_SAR     8'h1a  // H
`define G7_ARG     8'h1b  // Q
`define G7_WID     8'h1c  // D
`define G7_NWAVE   8'h1d  // D
`define G7_CLOCK   8'h1e  // D
`define G7_ANY     8'h1f  // D
`define G7_VID     8'h20  // V
`define G7_SPLAT   8'h21  // U
`define G7_VADDI   8'h22  // H2
`define G7_VADD    8'h23  // V3
`define G7_VSUB    8'h24  // V3
`define G7_VMUL    8'h25  // V3
`define G7_VMAX    8'h26  // V3
`define G7_VMIN    8'h27  // V3
`define G7_VAND    8'h28  // V3
`define G7_VOR     8'h29  // V3
`define G7_VXOR    8'h2a  // V3
`define G7_VSHL    8'h2b  // H2
`define G7_VSHR    8'h2c  // H2
`define G7_VSAR    8'h2d  // H2
`define G7_VSHX    8'h2e  // H2
`define G7_VSEL    8'h2f  // V3
`define G7_PEQ     8'h30  // P
`define G7_PLT     8'h31  // P
`define G7_PNE     8'h32  // P
`define G7_PLE     8'h33  // P
`define G7_VANDI   8'h34  // H2
`define G7_VXORI   8'h35  // H2
`define G7_VDOT    8'h36  // V3
`define G7_VRELU   8'h37  // R
`define G7_LD      8'h40  // R1
`define G7_ST      8'h41  // R2
`define G7_ATADD   8'h42  // S
`define G7_SWAP    8'h43  // S
`define G7_VLD     8'h44  // M1
`define G7_VLD8    8'h45  // M1
`define G7_STV     8'h46  // M2
`define G7_STP     8'h47  // M2
`define G7_LDA     8'h48  // L
`define G7_LDB     8'h49  // L
`define G7_RDA     8'h4a  // T
`define G7_RDB     8'h4b  // T
`define G7_PACKA   8'h4c  // T
`define G7_PACKB   8'h4d  // T
`define G7_MM      8'h4e  // W
`define G7_MMA     8'h4f  // W
`define G7_VFADD    8'h50  // binary32
`define G7_VFSUB    8'h51  // binary32
`define G7_VFMUL    8'h52  // binary32
`define G7_VFMA     8'h53  // binary32
`define G7_VFMIN    8'h54  // binary32
`define G7_VFMAX    8'h55  // binary32
`define G7_VFEQ     8'h56  // binary32
`define G7_VFLT     8'h57  // binary32
`define G7_VFLE     8'h58  // binary32
`define G7_VITOF    8'h59  // binary32
`define G7_VFTOI    8'h5a  // binary32
`define G7_VPKH     8'h60  // mixed precision
`define G7_VPKB     8'h61  // mixed precision
`define G7_VLOH     8'h62  // mixed precision
`define G7_VHIH     8'h63  // mixed precision
`define G7_VLOB     8'h64  // mixed precision
`define G7_VHIB     8'h65  // mixed precision
`define G7_HMM      8'h68  // mixed precision
`define G7_HMMA     8'h69  // mixed precision
`define G7_BMM      8'h6a  // mixed precision
`define G7_BMMA     8'h6b  // mixed precision
`define G7_ROA      8'h38  // row byte OR, tile A
`define G7_ROB      8'h39  // row byte OR, tile B
`endif
