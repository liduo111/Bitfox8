// Bitfox 8 control plane. 32-bit byte addresses, aligned words, little endian.
// Ports 0,1,2 are the CPU, copy engine and external AXI4-Lite manager.
`include "bf_map.vh"
module bf_fabric #(
    parameter [31:0] PROGRAM_BASE=`BF_PROGRAM,
    parameter [31:0] ABI=`BF_VERSION,
    parameter integer XMEM=0
)(
    input wire clk,reset,
    input wire cpu_req,cpu_write,cpu_indirect,
    input wire [31:0] cpu_addr,cpu_data, input wire [3:0] cpu_strb,
    output wire cpu_done, output wire [31:0] cpu_result, output wire [1:0] cpu_status,
    input wire [31:0] local_rd, video_status,
    output wire x_cs,output wire [31:0] x_data,
    input wire x_ready,x_bad,input wire [31:0] x_rd,
    output wire program_cs,output wire [31:0] program_data,
    input wire [31:0] program_rd,input wire program_bad,
    output wire mesh_we,output wire [9:0] mesh_addr,
    output wire [31:0] mesh_data,mesh_control,
    input wire [31:0] v6_cycles,v6_writes,
    output wire [3:0] shader_length, output wire [31:0] code0,code1,code2,code3,code4,code5,code6,code7,
    input wire [31:0] s_axi_awaddr, input wire [2:0] s_axi_awprot, input wire s_axi_awvalid,
    input wire [31:0] s_axi_wdata, input wire [3:0] s_axi_wstrb, input wire s_axi_wvalid,
    input wire s_axi_bready, input wire [31:0] s_axi_araddr, input wire [2:0] s_axi_arprot,
    input wire s_axi_arvalid, input wire s_axi_rready, output wire s_axi_awready,
    output wire s_axi_wready, output wire s_axi_bvalid, output wire [1:0] s_axi_bresp,
    output wire s_axi_arready, output wire s_axi_rvalid, output wire [31:0] s_axi_rdata,
    output wire [1:0] s_axi_rresp,
    // External synchronous peripheral window, 0x5000_0000 .. 0x5000_FFFF.
    input wire dev_present, dev_ready, dev_error, input wire [31:0] dev_rdata,
    output wire dev_valid, dev_write, output wire [15:0] dev_addr,
    output wire [31:0] dev_wdata, output wire [3:0] dev_strb, output wire [2:0] dev_prot,
    output wire dma_busy, dma_irq,
    output wire tx_valid, tx_write, output wire [1:0] tx_owner, tx_resp,
    output wire [31:0] tx_addr, tx_data, output wire [3:0] tx_strb,
    output wire [4:0] tx_wait
);
    wire [2:0] pending, writing;
    wire [31:0] a0,a1,a2,d0,d1,d2;
    wire [3:0] s0,s1,s2;
    wire [2:0] p0,p1,p2;
    wire valid;
    wire [1:0] owner;
    wire dma_req,dma_write,dma_done,dma_bad;
    wire [31:0] dma_addr,dma_data,dma_result,dma_rd;
    wire [1:0] dma_status;
    reg [31:0] result;
    reg [1:0] status;
    bf_rr3 arb(clk,reset,pending,tx_valid,valid,owner);
    assign tx_owner=owner;
    assign tx_write=owner==0?writing[0]:owner==1?writing[1]:writing[2];
    assign tx_addr=owner==0?a0:owner==1?a1:a2;
    assign tx_strb=owner==0?s0:owner==1?s1:s2;
    wire [31:0] payload=owner==0?d0:owner==1?d1:d2;
    wire [2:0] prot=owner==0?p0:owner==1?p1:p2;
    assign tx_data=tx_write ? payload : result;
    assign tx_resp=status;

    wire [31:0] cpu_awaddr; wire [2:0] cpu_awprot; wire cpu_awvalid;
    wire [31:0] cpu_wdata; wire [3:0] cpu_wstrb; wire cpu_wvalid;
    wire cpu_bready; wire [31:0] cpu_araddr; wire [2:0] cpu_arprot;
    wire cpu_arvalid; wire cpu_rready; wire cpu_awready;
    wire cpu_wready; wire cpu_bvalid; wire [1:0] cpu_bresp;
    wire cpu_arready; wire cpu_rvalid; wire [31:0] cpu_rdata;
    wire [1:0] cpu_rresp;
    bf_axil_master cpu_adapter(
        .clk(clk), .reset(reset), .req(cpu_req), .wr(cpu_write),
        .address(cpu_addr), .payload(cpu_data), .lanes(cpu_strb),
        .done(cpu_done), .result(cpu_result), .status(cpu_status),
        .awaddr(cpu_awaddr), .awprot(cpu_awprot), .awvalid(cpu_awvalid),
        .wdata(cpu_wdata), .wstrb(cpu_wstrb), .wvalid(cpu_wvalid),
        .bready(cpu_bready), .araddr(cpu_araddr), .arprot(cpu_arprot),
        .arvalid(cpu_arvalid), .rready(cpu_rready), .awready(cpu_awready),
        .wready(cpu_wready), .bvalid(cpu_bvalid), .bresp(cpu_bresp),
        .arready(cpu_arready), .rvalid(cpu_rvalid), .rdata(cpu_rdata),
        .rresp(cpu_rresp)
    );
    bf_axil_port cpu_slot(
        .clk(clk), .reset(reset),
        .awaddr(cpu_awaddr), .awprot(cpu_awprot), .awvalid(cpu_awvalid),
        .wdata(cpu_wdata), .wstrb(cpu_wstrb), .wvalid(cpu_wvalid),
        .bready(cpu_bready), .araddr(cpu_araddr), .arprot(cpu_arprot),
        .arvalid(cpu_arvalid), .rready(cpu_rready), .awready(cpu_awready),
        .wready(cpu_wready), .bvalid(cpu_bvalid), .bresp(cpu_bresp),
        .arready(cpu_arready), .rvalid(cpu_rvalid), .rdata(cpu_rdata),
        .rresp(cpu_rresp),
        .pending(pending[0]), .write(writing[0]), .address(a0), .payload(d0),
        .lanes(s0), .prot(p0), .take(tx_valid && owner==0), .result(result), .status(status)
    );

    wire [31:0] dma_awaddr; wire [2:0] dma_awprot; wire dma_awvalid;
    wire [31:0] dma_wdata; wire [3:0] dma_wstrb; wire dma_wvalid;
    wire dma_bready; wire [31:0] dma_araddr; wire [2:0] dma_arprot;
    wire dma_arvalid; wire dma_rready; wire dma_awready;
    wire dma_wready; wire dma_bvalid; wire [1:0] dma_bresp;
    wire dma_arready; wire dma_rvalid; wire [31:0] dma_rdata;
    wire [1:0] dma_rresp;
    bf_axil_master dma_adapter(
        .clk(clk), .reset(reset), .req(dma_req), .wr(dma_write),
        .address(dma_addr), .payload(dma_data), .lanes(4'hf),
        .done(dma_done), .result(dma_result), .status(dma_status),
        .awaddr(dma_awaddr), .awprot(dma_awprot), .awvalid(dma_awvalid),
        .wdata(dma_wdata), .wstrb(dma_wstrb), .wvalid(dma_wvalid),
        .bready(dma_bready), .araddr(dma_araddr), .arprot(dma_arprot),
        .arvalid(dma_arvalid), .rready(dma_rready), .awready(dma_awready),
        .wready(dma_wready), .bvalid(dma_bvalid), .bresp(dma_bresp),
        .arready(dma_arready), .rvalid(dma_rvalid), .rdata(dma_rdata),
        .rresp(dma_rresp)
    );
    bf_axil_port dma_slot(
        .clk(clk), .reset(reset),
        .awaddr(dma_awaddr), .awprot(dma_awprot), .awvalid(dma_awvalid),
        .wdata(dma_wdata), .wstrb(dma_wstrb), .wvalid(dma_wvalid),
        .bready(dma_bready), .araddr(dma_araddr), .arprot(dma_arprot),
        .arvalid(dma_arvalid), .rready(dma_rready), .awready(dma_awready),
        .wready(dma_wready), .bvalid(dma_bvalid), .bresp(dma_bresp),
        .arready(dma_arready), .rvalid(dma_rvalid), .rdata(dma_rdata),
        .rresp(dma_rresp),
        .pending(pending[1]), .write(writing[1]), .address(a1), .payload(d1),
        .lanes(s1), .prot(p1), .take(tx_valid && owner==1), .result(result), .status(status)
    );

    bf_axil_port s_axi_slot(
        .clk(clk), .reset(reset),
        .awaddr(s_axi_awaddr), .awprot(s_axi_awprot), .awvalid(s_axi_awvalid),
        .wdata(s_axi_wdata), .wstrb(s_axi_wstrb), .wvalid(s_axi_wvalid),
        .bready(s_axi_bready), .araddr(s_axi_araddr), .arprot(s_axi_arprot),
        .arvalid(s_axi_arvalid), .rready(s_axi_rready), .awready(s_axi_awready),
        .wready(s_axi_wready), .bvalid(s_axi_bvalid), .bresp(s_axi_bresp),
        .arready(s_axi_arready), .rvalid(s_axi_rvalid), .rdata(s_axi_rdata),
        .rresp(s_axi_rresp),
        .pending(pending[2]), .write(writing[2]), .address(a2), .payload(d2),
        .lanes(s2), .prot(p2), .take(tx_valid && owner==2), .result(result), .status(status)
    );

    // A target must only change state on valid && ready. The final cycle
    // still succeeds if ready arrives; otherwise the request is withdrawn.
    reg [4:0] age;
    wire aligned=tx_addr[1:0]==0;
    wire ext=(tx_addr & 32'hffff0000)==`BF_DEVICE;
    assign dev_valid=valid && ext && aligned && dev_present;
    assign dev_write=tx_write;
    assign dev_addr=tx_addr[15:0];
    assign dev_wdata=tx_write ? payload : 0;
    assign dev_strb=tx_strb;
    assign dev_prot=prot;
    assign tx_wait=age;
    // Internal bounded-latency window. Unlike the external peripheral it
    // cannot time out between a granted atomic and the returning data.
    wire [31:0] region=tx_addr & `BF_XMASK;
    wire x_select=XMEM!=0 && ((tx_addr & 32'hfffff000)==`BF_XCTRL ||
                  region==`BF_XRAM || region==`BF_XADD || region==`BF_XSWAP);
    assign x_cs=valid && aligned && x_select;
    assign x_data=payload;
    assign tx_valid=valid && (!dev_valid || dev_ready || age==31) && (!x_cs || x_ready);
    reg [31:0] transactions,errors,waits,last_bad;
    always @(posedge clk)begin
        if(reset)begin
            age<=0; transactions<=0; errors<=0; waits<=0; last_bad<=0;
        end else if(tx_valid)begin
            age<=0; transactions<=transactions+1'b1;
            if(status!=0)begin errors<=errors+1'b1; last_bad<=tx_addr; end
        end else if(valid)begin
            // Shared memory can wait beyond the peripheral timeout.
            // Keep the narrow trace field saturated, never wrap to zero.
            if(age!=31)age<=age+1'b1;
            waits<=waits+1'b1;
        end
    end

    wire scratch=(tx_addr & 32'hfffff000)==`BF_SHARED;
    wire dma_select=(tx_addr & 32'hfffff000)==`BF_DMA;
    wire program_window=(tx_addr & 32'hfffff000)==PROGRAM_BASE;
    assign program_cs=tx_valid && aligned && program_window && owner==2;
    assign program_data=payload;
    wire monitor=(tx_addr & 32'hfffff000)==`BF_MONITOR;
    wire legacy=tx_addr<=`BF_PRIVATE_END || (tx_addr>=`BF_CONTROL && tx_addr<=`BF_PTR);
    wire [9:0] index=tx_addr[11:2];
    reg [7:0] bank0[0:1023],bank1[0:1023],bank2[0:1023],bank3[0:1023];
    always @(posedge clk)if(tx_valid && scratch && aligned && tx_write)begin
        if(tx_strb[0])bank0[index]<=payload[7:0];
        if(tx_strb[1])bank1[index]<=payload[15:8];
        if(tx_strb[2])bank2[index]<=payload[23:16];
        if(tx_strb[3])bank3[index]<=payload[31:24];
    end
    bf_dma dma(
        .clk(clk),.reset(reset),.cs(tx_valid && dma_select && aligned),
        .wr(tx_write),.regno(index),.payload(payload),.lanes(tx_strb),
        .result(dma_rd),.bad(dma_bad),.busy(dma_busy),.irq(dma_irq),
        .req(dma_req),.write(dma_write),.address(dma_addr),.word(dma_data),
        .complete(dma_done),.data(dma_result),.status(dma_status)
    );
    wire shader_select=(tx_addr & 32'hfffff000)==`BF_SHADER;
    wire [31:0] shader_rd;
    wire shader_bad;
    bf_shader_regs program_bank(
        clk,reset,tx_valid && shader_select && aligned,tx_write,index,payload,tx_strb,
        v6_cycles,v6_writes,video_status[8],mesh_we,mesh_addr,mesh_data,mesh_control,
        shader_length,code0,code1,code2,code3,code4,code5,code6,code7,shader_rd,shader_bad);
    localparam [1:0] OKAY=0, SLVERR=2, DECERR=3;
    always @* begin
        result=0; status=OKAY;
        if(!aligned)status=SLVERR;
        else if(legacy)begin
            if(owner!=0 || cpu_indirect)status=SLVERR;
            else if(tx_write && tx_addr>=`BF_CONTROL &&
                    !(index==3 || index==4 || index==7 || index==8 || index==9))status=SLVERR;
            else if(!tx_write && tx_addr==`BF_SHOW)status=SLVERR;
            else result=local_rd;
        end else if(scratch)begin
            result={bank3[index],bank2[index],bank1[index],bank0[index]};
        end else if(dma_select)begin
            if(dma_bad)status=SLVERR; else result=dma_rd;
        end else if(shader_select)begin
            if(shader_bad)status=SLVERR; else result=shader_rd;
        end else if(program_window)begin
            if(owner!=2 || program_bad)status=SLVERR;
            else result=program_rd;
        end else if(monitor)begin
            if(tx_write && |tx_strb)status=SLVERR;
            else case(index)
                0:result=32'h42463835; // BF85
                1:result=ABI;
                2:result={24'b0,XMEM!=0,XMEM!=0,2'b11,dev_present,1'b1,1'b1,1'b1};
                3:result=transactions;
                4:result=errors;
                5:result=waits;
                6:result=last_bad;
                7:result=video_status;
                default:status=SLVERR;
            endcase
        end else if(x_select)begin
            if(x_bad)status=SLVERR;else result=x_rd;
        end else if(ext && dev_present)begin
            if(!dev_ready || dev_error)status=SLVERR;
            else result=dev_rdata;
        end else status=DECERR;
    end
endmodule
