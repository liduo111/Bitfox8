// Bitfox 8 V7 interconnect. Byte addresses. Keep legacy ABI discovery.
`ifndef BF_MAP_VH
`define BF_MAP_VH
`define BF_PRIVATE_END  32'h000003bc
`define BF_SHARED       32'h10000000
`define BF_SHARED_LIMIT 32'h10001000
`define BF_XRAM         32'h20000000
`define BF_XADD         32'h21000000
`define BF_XSWAP        32'h22000000
`define BF_XMASK        32'hfffc0000
`define BF_CONTROL      32'h40000000
`define BF_SHOW         32'h40000020
`define BF_PTR          32'h40000024
`define BF_DMA          32'h40001000
`define BF_MONITOR      32'h40002000
`define BF_SHADER       32'h40003000
`define BF_PROGRAM      32'h40004000
`define BF_B32_PROGRAM  32'h40005000
`define BF_XCTRL        32'h40006000
`define BF_DDR          32'h40006300
`define BF_M76          32'h40006500
`define BF_PAIR         32'h40006524
`define BF_COPY         32'h40006600
`define BF_FLOW         32'h40006700
`define BF_MVERSION     32'h00070600
`define BF_NPU          32'h40006400
`define BF_COMPUTE      32'h40006800
`define BF_XVERSION     32'h00060900
`define BF_B32_VERSION  32'h00060600
`define BF_DEVICE       32'h50000000
`define BF_VERSION      32'h00060500
`endif
