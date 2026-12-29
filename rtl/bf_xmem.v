// V7.5 data subsystem, B32 build. The control-plane requester makes only
// one ordered scalar access at a time. DMA and N75 share P1..4. P5
// terminates AXI4 bursts. G7 shares P6/P7 with the native sockets.
`include "bf_map.vh"
module bf_xmem #(parameter integer NPU_LG=4)(
    output wire npu_busy,npu_irq,npu_quant,
    output wire [127:0] npu_events,output wire [255:0] npu_hidden,
    output wire g7_busy,g7_irq,g7_mac,g7_vwrite,g7_pack,
    output wire [127:0] g7_events,output wire [2047:0] g7_lanes,
    output wire [511:0] g7_bytes,
    input wire clk,reset,relaunch,cs,wr,host,whole,input wire [31:0] addr,payload,
    input wire [3:0] lanes,output wire ready,output wire [31:0] result,output wire bad,
    input wire [3:0] s_mem_awid, input wire [31:0] s_mem_awaddr, input wire [7:0] s_mem_awlen,
    input wire [2:0] s_mem_awsize, input wire [1:0] s_mem_awburst, input wire s_mem_awlock,
    input wire s_mem_awvalid, output wire s_mem_awready, input wire [127:0] s_mem_wdata,
    input wire [15:0] s_mem_wstrb, input wire s_mem_wlast, input wire s_mem_wvalid, output wire s_mem_wready,
    output wire [3:0] s_mem_bid, output wire [1:0] s_mem_bresp, output wire s_mem_bvalid,
    input wire s_mem_bready, input wire [3:0] s_mem_arid, input wire [31:0] s_mem_araddr,
    input wire [7:0] s_mem_arlen, input wire [2:0] s_mem_arsize, input wire [1:0] s_mem_arburst,
    input wire s_mem_arlock, input wire s_mem_arvalid, output wire s_mem_arready,
    output wire [3:0] s_mem_rid, output wire [127:0] s_mem_rdata, output wire [1:0] s_mem_rresp,
    output wire s_mem_rlast, output wire s_mem_rvalid, input wire s_mem_rready, input wire [1:0] acc_valid,
    input wire [3:0] acc_op, input wire [31:0] acc_word, input wire [255:0] acc_din,
    input wire [31:0] acc_be, output wire [1:0] acc_ready, output wire [1:0] acc_rvalid,
    output wire [255:0] acc_dout,
    output wire [7:0] mem_req, output wire [7:0] mem_take, output wire [15:0] mem_op,
    output wire [127:0] mem_addr, output wire [3:0] mem_lock, output wire [1:0] xbusy,
    output wire [1:0] xirq, output wire local_take, output wire local_wr,
    output wire local_req,output wire [9:0] local_row,output wire [15:0] local_be,
    output wire [127:0] local_din,input wire local_grant,input wire [127:0] local_dout
);
    wire regs=(addr & 32'hfffff000)==`BF_XCTRL;
    wire [1:0] scalar_op=(addr & `BF_XMASK)==`BF_XADD ? 2'd2 :
                         (addr & `BF_XMASK)==`BF_XSWAP ? 2'd3 : {1'b0,wr};
    wire illegal=scalar_op[1] && (wr || !whole);
    wire [7:0] returned;
    wire [1023:0] values;
    wire [3:0] used;
    wire scalar=cs && !regs && !illegal && !returned[0];
    wire [15:0] scalar_be={12'b0,lanes}<<{addr[3:2],2'b00};
    wire [127:0] scalar_data=scalar_op[1] ? 128'd1 : {4{payload}};
    wire [31:0] word_out=addr[3:2]==0 ? values[31:0] : addr[3:2]==1 ? values[63:32] :
                          addr[3:2]==2 ? values[95:64] : values[127:96];
    assign ready=regs || illegal || (wr ? mem_take[0] : returned[0]);

    wire [3:0] dma_take;
    wire [1:0] rq,wq,rl,wl,invalid;
    wire [13:0] ra[0:1],wa[0:1];
    wire [15:0] be[0:1];
    wire [127:0] data[0:1];
    wire [31:0] status[0:1];
    genvar i;
    generate for(i=0;i<2;i=i+1)begin: channel
        bf_xdma #(.LOCAL_ACCESS(i==0 ? 1 : 0)) dma(
            .clk(clk),.reset(reset),.relaunch(relaunch),.cs(cs && regs && addr[11:8]==i+1),
            .wr(wr),.host(host),.regno(addr[7:2]),.payload(payload),.lanes(lanes),
            .result(status[i]),.bad(invalid[i]),.busy(xbusy[i]),.irq(xirq[i]),
            .read_req(rq[i]),.write_req(wq[i]),.read_line(ra[i]),.write_line(wa[i]),
            .read_local(rl[i]),.write_local(wl[i]),.write_be(be[i]),
            .read_grant(rl[i] ? local_grant : dma_take[i*2]),
            .write_grant(wl[i] ? local_grant : dma_take[1+i*2]),
            .read_data(rl[i] ? local_dout : values[(1+i*2)*128+:128]),
            .write_data(data[i])
        );
    end endgenerate
    // Neither DMA channel can copy private-to-private. Only channel 0
    // accepts a private endpoint and only on CPU-originated submissions.
    assign local_wr=wq[0] && wl[0];
    assign local_req=(rq[0] && rl[0]) || local_wr;
    assign local_row=local_wr ? wa[0][9:0] : ra[0][9:0];
    assign local_be=be[0];
    assign local_din=data[0];
    assign local_take=local_grant;

    wire axi_req,axi_wr;
    wire [13:0] axi_line;
    wire [127:0] axi_data;
    wire [15:0] axi_be;
    bf_axi128 bursts(
        .clk(clk),.reset(reset),
        .awid(s_mem_awid), .awaddr(s_mem_awaddr), .awlen(s_mem_awlen), .awsize(s_mem_awsize),
        .awburst(s_mem_awburst), .awlock(s_mem_awlock), .awvalid(s_mem_awvalid), .awready(s_mem_awready),
        .wdata(s_mem_wdata), .wstrb(s_mem_wstrb), .wlast(s_mem_wlast), .wvalid(s_mem_wvalid),
        .wready(s_mem_wready), .bid(s_mem_bid), .bresp(s_mem_bresp), .bvalid(s_mem_bvalid),
        .bready(s_mem_bready), .arid(s_mem_arid), .araddr(s_mem_araddr), .arlen(s_mem_arlen),
        .arsize(s_mem_arsize), .arburst(s_mem_arburst), .arlock(s_mem_arlock), .arvalid(s_mem_arvalid),
        .arready(s_mem_arready), .rid(s_mem_rid), .rdata(s_mem_rdata), .rresp(s_mem_rresp), .rlast(s_mem_rlast),
        .rvalid(s_mem_rvalid), .rready(s_mem_rready),
        .req(axi_req),.wr(axi_wr),.line(axi_line),.din(axi_data),.be(axi_be),
        .grant(mem_take[5]),.dout(values[5*128+:128])
    );
    wire [1:0] gpu_req,gpu_op,gpu_grant,shared_req;
    wire gpu_reply,gpu_bad;
    wire [31:0] gpu_addr,operand,shared_addr,shared_be,gpu_result;
    wire [15:0] gpu_be;
    wire [127:0] gpu_data;
    wire [3:0] shared_op;
    wire [255:0] shared_data;
    wire compute=(addr & 32'hfffff800)==`BF_COMPUTE;
    bf_g7 compute_gpu(
        .clk(clk),.reset(reset),.relaunch(relaunch),.cs(cs && compute),
        .wr(wr),.host(host),.regno(addr[10:2]),.payload(payload),.lanes(lanes),
        .result(gpu_result),.bad(gpu_bad),.busy(g7_busy),.irq(g7_irq),
        .request(gpu_req),.read_op(gpu_op),.word_addr(gpu_addr),.enables(gpu_be),
        .operand(operand),.store_data(gpu_data),.grant(gpu_grant),.reply(gpu_reply),
        .line(values[895:768]),.event_bus(g7_events),.wb_data(g7_lanes),
        .packed_bytes(g7_bytes),.vector_we(g7_vwrite),.pack_we(g7_pack),.mac_beat(g7_mac)
    );
    bf_g7_ports sockets(
        .clk(clk),.reset(reset),.ext_req(acc_valid),.ext_op(acc_op),.ext_addr(acc_word),
        .ext_be(acc_be),.ext_data(acc_din),.ext_grant(acc_ready),.ext_reply(acc_rvalid),
        .gpu_req(gpu_req),.gpu_op(gpu_op),.gpu_addr(gpu_addr),.gpu_be(gpu_be),
        .operand(operand),.gpu_data(gpu_data),.gpu_grant(gpu_grant),.gpu_reply(gpu_reply),
        .valid(shared_req),.op(shared_op),.word_addr(shared_addr),.be(shared_be),
        .data(shared_data),.accepted(mem_take[7:6]),.returned(returned[7:6])
    );
    wire neural=(addr & 32'hffffff00)==`BF_NPU;
    wire n_bad,n_store;
    wire [31:0] n_result;
    wire [3:0] n_req,n_take,stripe_valid;
    wire [7:0] stripe_op;
    wire [11:0] n_row;
    wire [511:0] n_data,stripe_data;
    wire [63:0] stripe_addr,stripe_be;
    bf_n75 #(.LG(NPU_LG)) compute_npu(
        .clk(clk),.reset(reset),.relaunch(relaunch),.cs(cs && neural),.wr(wr),
        .host(host),.regno(addr[7:2]),.payload(payload),.lanes(lanes),
        .result(n_result),.bad(n_bad),.busy(npu_busy),.irq(npu_irq),
        .request(n_req),.store(n_store),.row(n_row),.wdata(n_data),
        .grant(n_take),.values(values[639:128]),.events(npu_events),
        .quant(npu_quant),.hidden(npu_hidden)
    );
    bf_n75_ports stripes(
        .clk(clk),.reset(reset),
        .dma_req({wq[1] && !wl[1],rq[1] && !rl[1],wq[0] && !wl[0],rq[0] && !rl[0]}),
        .dma_addr({wa[1],2'd0,ra[1],2'd0,wa[0],2'd0,ra[0],2'd0}),
        .dma_be({be[1],be[0]}),.dma_data({data[1],data[0]}),.dma_take(dma_take),
        .req(n_req),.store(n_store),.row(n_row),.wdata(n_data),.take(n_take),
        .valid(stripe_valid),.op(stripe_op),.addr(stripe_addr),.be(stripe_be),
        .data(stripe_data),.accepted(mem_take[4:1])
    );
    assign mem_req={shared_req,axi_req,stripe_valid,scalar};
    assign mem_op={shared_op,1'b0,axi_wr,stripe_op,scalar_op};
    assign mem_addr={shared_addr,axi_line,2'd0,stripe_addr,addr[17:2]};
    bf_banks memory(
        .clk(clk),.reset(reset),.valid(mem_req),.op(mem_op),.word_addr(mem_addr),
        .be({shared_be,axi_be,stripe_be,scalar_be}),
        .din({shared_data,axi_data,stripe_data,scalar_data}),
        .grant(mem_take),.reply(returned),.dout(values),.used(used),.locked(mem_lock)
    );
    assign acc_dout=values[1023:768];

    // Start, freeze or clear a common measurement interval. These counters
    // see actual accepted lines (an atomic counts once) and lost grants.
    reg enabled;
    wire [5:0] index=addr[7:2];
    wire config_wr=cs && regs && addr[11:8]==0 && wr && lanes==15 && index==5 && payload<4;
    wire clear=reset || (config_wr && payload[1]);
    reg [31:0] clocks,active,local_beats,local_stalls;
    wire [31:0] gains[0:3],locks[0:3];
    wire [31:0] hits[0:7],waits[0:7],worst[0:7],writes[0:7];
    always @(posedge clk)begin
        if(reset)enabled<=0;
        else if(config_wr)enabled<=payload[0];
        if(clear)begin clocks<=0;active<=0;local_beats<=0;local_stalls<=0;end
        else if(enabled)begin
            clocks<=clocks+1;
            if(|mem_take)active<=active+1;
            if(local_grant)local_beats<=local_beats+1;
            if(local_req && !local_grant)local_stalls<=local_stalls+1;
        end
    end
    generate for(i=0;i<4;i=i+1)begin: bank_counts
        reg [31:0] accepts,extra;
        always @(posedge clk)begin
            if(clear)begin accepts<=0;extra<=0;end
            else if(enabled)begin
                if(used[i])accepts<=accepts+1;
                if(mem_lock[i])extra<=extra+1;
            end
        end
        assign gains[i]=accepts;
        assign locks[i]=extra;
    end endgenerate
    generate for(i=0;i<8;i=i+1)begin: port_counts
        reg [31:0] count,stalled,stores;
        reg [4:0] streak,peak;
        always @(posedge clk)begin
            if(clear)begin count<=0;stalled<=0;streak<=0;peak<=0;stores<=0;end
            else if(enabled)begin
                if(mem_take[i])begin
                    count<=count+1;
                    if(mem_op[2*i+:2]==1)stores<=stores+1;
                end
                if(mem_req[i] && !mem_take[i])begin
                    stalled<=stalled+1;streak<=streak+1'b1;
                    if(peak<=streak)peak<=streak+1'b1;
                end else streak<=0;
            end else streak<=0;
        end
        assign hits[i]=count;
        assign waits[i]=stalled;
        assign worst[i]={27'd0,peak};
        assign writes[i]=stores;
    end endgenerate
    reg [31:0] monitor;
    reg error;
    always @* begin
        monitor=0;error=0;
        if(wr)error=|lanes && (lanes!=15 || index!=5 || payload>3);
        else case(index)
            0:monitor=32'h584d454d; // XMEM
            1:monitor=`BF_XVERSION;
            2:monitor=32'd262144;
            3:monitor=32'h08041004; // ports, banks, beat bytes, credits/channel
            4:monitor={28'd0,xirq,xbusy};
            5:monitor={31'd0,enabled};
            6:monitor=clocks;
            7:monitor=active;
            8:monitor=gains[0]; 12:monitor=locks[0];
            9:monitor=gains[1]; 13:monitor=locks[1];
            10:monitor=gains[2]; 14:monitor=locks[2];
            11:monitor=gains[3]; 15:monitor=locks[3];
            16:monitor=hits[0]; 17:monitor=waits[0]; 18:monitor=worst[0]; 19:monitor=writes[0];
            20:monitor=hits[1]; 21:monitor=waits[1]; 22:monitor=worst[1]; 23:monitor=writes[1];
            24:monitor=hits[2]; 25:monitor=waits[2]; 26:monitor=worst[2]; 27:monitor=writes[2];
            28:monitor=hits[3]; 29:monitor=waits[3]; 30:monitor=worst[3]; 31:monitor=writes[3];
            32:monitor=hits[4]; 33:monitor=waits[4]; 34:monitor=worst[4]; 35:monitor=writes[4];
            36:monitor=hits[5]; 37:monitor=waits[5]; 38:monitor=worst[5]; 39:monitor=writes[5];
            40:monitor=hits[6]; 41:monitor=waits[6]; 42:monitor=worst[6]; 43:monitor=writes[6];
            44:monitor=hits[7]; 45:monitor=waits[7]; 46:monitor=worst[7]; 47:monitor=writes[7];
            48:monitor=local_beats;
            49:monitor=local_stalls;
            default:error=1;
        endcase
    end
    assign bad=neural ? n_bad : compute ? gpu_bad : !regs ? illegal : addr[11:8]==0 ? error :
               addr[11:8]==1 ? invalid[0] : addr[11:8]==2 ? invalid[1] : 1'b1;
    assign result=neural ? n_result : compute ? gpu_result : !regs ? word_out : addr[11:8]==0 ? monitor :
                  addr[11:8]==1 ? status[0] : status[1];
endmodule
