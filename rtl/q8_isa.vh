// Q8 extension. B32 opcodes and BFX2 instruction words retain their layout.
// Thread, synchronization and checked XRAM byte-offset operations.
localparam [7:0] Q_BAR=8'h58, Q_SEND=8'h59, Q_WAIT=8'h5a, Q_FENCE=8'h5b;
localparam [7:0] Q_ADD=8'h5c, Q_SWAP=8'h5d, Q_LW=8'h5e, Q_SW=8'h5f;
// 128-bit input files X/Y, 64 signed 32-bit accumulators.
localparam [7:0] Q_LX=8'h60, Q_LY=8'h61, Q_LX8=8'h62, Q_LY8=8'h63;
localparam [7:0] Q_DOT=8'h64, Q_FIRST=8'h65, Q_SEED=8'h66, Q_READ=8'h67;
localparam [7:0] Q_REDUCE=8'h68, Q_CLIP=8'h69, Q_PACK=8'h6a;
localparam [7:0] Q_ST=8'h6b, Q_BIAS=8'h6c, Q_BASE=8'h6d, Q_QUAD=8'h6e;
// Optional system profile. An SVC uses the low 8 bits as a service ID.
localparam [7:0] Q_SVC=8'h6f, Q_WFI=8'h70;
