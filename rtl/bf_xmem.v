// B32 data subsystem. M76=0 preserves the V7.5 arbitration, counter
// and port timings. M76=1 splits reads/writes and adds an independent
// NPU path, three peer sockets, a tile socket and a DDR manager.
`include "bf_map.vh"
`include "bf_m76_pins.vh"
module bf_xmem #(parameter integer NPU_LG=4,
    M76=0,ASYNC_DDR=1,CACHE_LEVEL=2,HASH=1,Q8=0,SYSTEM=0)(
    output wire [511:0] scalar_lines,
    output wire rt_notify,rt_hold,rt_poison,output wire [12:0] rt_published,
    `BF_M76_PORTS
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
    wire access=cs && !regs && !illegal;
    wire scalar=access && !returned[0];
    wire scalar_done;
    wire external_page=(addr & 32'hffffff00)==`BF_DDR;
    wire perf_page=(addr & 32'hffffff00)==`BF_M76;
    wire flow_page=(addr & 32'hffffff00)==`BF_FLOW;
    wire [31:0] flow_data;
    wire flow_bad,flow_owner,flow_start,flow_abort,flow_allowed;
    wire flow_busy=m76_busy[3];
    wire copy_page=(addr & 32'hffffff80)==`BF_COPY;
    wire [31:0] ddr_data,perf_data,copy_data;
    wire copy_bad;
    wire ddr_bad,perf_bad;
    reg enabled;
    wire [5:0] index=addr[7:2];
    wire config_wr=cs && regs && addr[11:8]==0 && wr && lanes==15 && index==5 && payload<4;
    wire clear=reset || (config_wr && payload[1]);
    wire [15:0] scalar_be={12'b0,lanes}<<{addr[3:2],2'b00};
    wire [127:0] scalar_data=scalar_op[1] && !Q8 ? 128'd1 : {4{payload}};
    wire [31:0] word_out=addr[3:2]==0 ? values[31:0] : addr[3:2]==1 ? values[63:32] :
                          addr[3:2]==2 ? values[95:64] : values[127:96];
    assign ready=regs || illegal || scalar_done;

    wire [3:0] dma_take;
    wire [1:0] rq,wq,rl,wl,invalid;
    wire [13:0] ra[0:1],wa[0:1];
    wire [15:0] be[0:1];
    wire [127:0] data[0:1];
    wire [31:0] status[0:1];
    wire paired=M76!=0 && addr==`BF_PAIR;
    wire [1:0] prepared;
    wire pair_bad=wr && |lanes && (lanes!=15 || !(&prepared));
    wire pair_push=cs && paired && wr && lanes==15 && (&prepared);
    genvar i;
    generate for(i=0;i<2;i=i+1)begin: channel
        bf_xdma #(.LOCAL_ACCESS(i==0 ? 1 : 0)) dma(
            .pair_push(pair_push),.pair_command(payload[16*i+:16]),.pair_ready(prepared[i]),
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
    wire axi_put,axi_put_grant;
    wire [13:0] axi_put_line;
    bf_axi128 #(.DUPLEX(M76)) bursts(
        .put(axi_put),.put_line(axi_put_line),.put_grant(axi_put_grant),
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
    wire neural=(addr & 32'hffffff00)==`BF_NPU;
    wire rt_page=SYSTEM && regs && addr[11:5]==7'h07;
    wire rt_armed,rt_tracking,rt_bad;
    wire [31:0] rt_result;
    wire n_start=neural && addr[7:2]==3 && (payload==1 || payload==32);
    wire g_start=compute && addr[10:2]==3 && payload==1;
    // Only one producer per arm. The asynchronous DDR flow engine and
    // this on-chip timeline cannot own the same N75 at the same time.
    wire rt_conflict=rt_armed && wr && (flow_page || (host && (compute || neural)) ||
        (n_start && rt_tracking) || (g_start && !rt_tracking));
    wire [1:0] gpu_raw;
    assign gpu_req={gpu_raw[1],gpu_raw[0] && !rt_hold};
    bf_g7 #(.STREAM(SYSTEM)) compute_gpu(
        .clk(clk),.reset(reset),.relaunch(relaunch),.cs(cs && compute && !rt_conflict),
        .stream_fault(rt_poison),
        .wr(wr),.host(host),.regno(addr[10:2]),.payload(payload),.lanes(lanes),
        .result(gpu_result),.bad(gpu_bad),.busy(g7_busy),.irq(g7_irq),
        .request(gpu_raw),.read_op(gpu_op),.word_addr(gpu_addr),.enables(gpu_be),
        .operand(operand),.store_data(gpu_data),.grant({gpu_grant[1],gpu_grant[0] && !rt_hold}),.reply(gpu_reply),
        .line(values[895:768]),.event_bus(g7_events),.wb_data(g7_lanes),
        .packed_bytes(g7_bytes),.vector_we(g7_vwrite),.pack_we(g7_pack),.mac_beat(g7_mac)
    );
    wire n_bad,n_store;
    wire [31:0] n_result;
    wire [3:0] n_req,n_take,stripe_valid;
    wire [7:0] stripe_op;
    wire [11:0] n_row;
    wire [511:0] n_data,stripe_data;
    wire [63:0] stripe_addr,stripe_be;
    wire [3:0] n_put,n_put_grant;
    wire [11:0] n_put_row;
    wire [511:0] n_values;
    wire stream_ok,stream_commit,n_irq;
    wire [3:0] stream_error;
    wire [18:0] input_bytes,output_bytes;
    wire [11:0] output_row,first_panel,weight_row;
    wire automatic_command=flow_start || flow_abort;
    assign npu_irq=n_irq && !flow_busy;
    bf_n75 #(.LG(NPU_LG),.DUPLEX(M76)) compute_npu(
        .stream_ok(stream_ok),.stream_commit(stream_commit),.stream_error(stream_error),
        .input_bytes(input_bytes),.output_bytes(output_bytes),.output_row(output_row),
        .first_panel(first_panel),.weight_row(weight_row),
        .put(n_put),.put_row(n_put_row),.put_grant(n_put_grant),
        .clk(clk),.reset(reset),.relaunch(relaunch),
        .cs(automatic_command || (cs && neural && !flow_busy && !rt_conflict)),.wr(automatic_command || wr),
        .host(flow_busy ? flow_owner : host),.regno(automatic_command ? 6'd3 : addr[7:2]),
        .payload(automatic_command ? (flow_abort ? 32'd4 : 32'd1) : payload),
        .lanes(automatic_command ? 4'hf : lanes),
        .result(n_result),.bad(n_bad),.busy(npu_busy),.irq(n_irq),
        .request(n_req),.store(n_store),.row(n_row),.wdata(n_data),
        .grant(n_take),.values(n_values),.events(npu_events),
        .quant(npu_quant),.hidden(npu_hidden)
    );
    generate if(SYSTEM)begin: rt
        bf_rt81 timeline(
            .clk(clk),.reset(reset),.relaunch(relaunch),.cs(cs && rt_page),
            .wr(wr),.host(host),.index(addr[4:2]),.lanes(lanes),.payload(payload),
            .result(rt_result),.bad(rt_bad),.n_busy(npu_busy),.g_busy(g7_busy),
            .flow_busy(flow_busy),.n_start(cs && wr && n_start && lanes==15 && !rt_conflict && !n_bad),
            .origin(output_row),.wrow(n_put_row),.bytes(output_bytes),
            .publish(stream_commit),.n_error(stream_error),
            .read_req(gpu_raw[0]),.write_accept(gpu_req[1] && gpu_grant[1]),
            .read_block(gpu_addr[15:4]),.write_line(gpu_addr[31:18]),.write_enable(gpu_be[3:0]),
            .armed(rt_armed),.tracking(rt_tracking),.poison(rt_poison),
            .published(rt_published),.hold_read(rt_hold),.notify(rt_notify)
        );
    end else begin: no_rt
        assign {rt_armed,rt_tracking,rt_bad,rt_hold,rt_poison,rt_notify}=0;
        assign rt_published=0;
        assign rt_result=0;
    end endgenerate
    wire [3:0] dma_req={wq[1] && !wl[1],rq[1] && !rl[1],wq[0] && !wl[0],rq[0] && !rl[0]};
    wire [63:0] dma_addr={wa[1],2'd0,ra[1],2'd0,wa[0],2'd0,ra[0],2'd0};
    generate if(M76==0)begin: classic
        assign scalar_lines=0;
        `BF_M76_IDLE
        assign flow_owner=0;
        assign flow_start=0;
        assign flow_abort=0;
        assign flow_allowed=1;
        assign flow_data=0;
        assign flow_bad=1;
        assign copy_bad=1;
        assign copy_data=0;
        assign ddr_bad=1;
        assign ddr_data=0;
        assign perf_bad=1;
        assign perf_data=0;
        assign n_put_grant=0;
        assign n_values=values[639:128];
        assign axi_put_grant=0;
        assign scalar_done=wr ? mem_take[0] : returned[0];
        bf_g7_ports sockets(
            .clk(clk),.reset(reset),.ext_req(acc_valid),.ext_op(acc_op),.ext_addr(acc_word),
            .ext_be(acc_be),.ext_data(acc_din),.ext_grant(acc_ready),.ext_reply(acc_rvalid),
            .gpu_req(gpu_req),.gpu_op(gpu_op),.gpu_addr(gpu_addr),.gpu_be(gpu_be),
            .operand(operand),.gpu_data(gpu_data),.gpu_grant(gpu_grant),.gpu_reply(gpu_reply),
            .valid(shared_req),.op(shared_op),.word_addr(shared_addr),.be(shared_be),
            .data(shared_data),.accepted(mem_take[7:6]),.returned(returned[7:6])
        );
        bf_n75_ports stripes(
            .clk(clk),.reset(reset),
            .dma_req(dma_req),
            .dma_addr(dma_addr),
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
    end else begin: m76
        wire [3:0] ca,cr,cd,h1,h2;
        wire [127:0] cq;
        wire [5:0] rr,rw,rg,wg,rp;
        wire [767:0] q;
        wire [7:0] vb,vc;
        wire [1023:0] vq;
        wire [7:0] reading,writing,locked,merged,rmw;
        wire [7:0] tr,tw,tg,th,xr,xw,xg,xh;
        wire [10:0] xa,xb;
        wire [1023:0] xd;
        wire [127:0] xe;
        wire from_copy,to_copy;
        wire [10:0] ta=from_copy ? xa : tile_ra;
        wire [10:0] tb=to_copy ? xb : tile_wa;
        bf_m76_share share_reads(clk,reset,xr,tile_rd,from_copy,tr,tg,xg,tile_rgrant);
        bf_m76_share share_writes(clk,reset,xw,tile_wr,to_copy,tw,th,xh,tile_wgrant);
        bf_m76_copy bulk(
            .clk(clk),.reset(reset),.relaunch(relaunch),.cs(cs && copy_page),
            .host(host),.wr(wr),.regno(addr[6:2]),.lanes(lanes),.payload(payload),
            .result(copy_data),.bad(copy_bad),.busy(m76_busy[2]),.irq(m76_irq[2]),
            .rd(xr),.wrq(xw),.ra(xa),.wa(xb),.be(xe),.data(xd),.rg(xg),.wg(xh),.value(tile_value)
        );
        wire [3:0] dr,dw;
        wire [3:0] nr=flow_allowed ? n_req : 4'd0;
        wire [1:0] free_dma,completed;
        wire [7:0] dma_errors;
        wire [12:0] published;
        wire poison,configure;
        wire [5:0] slot;
        wire [31:0] arg;
        wire [11:0] dra,dwa;
        wire [511:0] dd;
        wire [63:0] db;
        wire [1:0] ext_store={acc_op[3:2]==1,acc_op[1:0]==1};
        assign rr={acc_valid & ~ext_store,gpu_req[0],axi_req,rq & ~rl};
        assign rw={acc_valid & ext_store,gpu_req[1],axi_put,wq & ~wl};
        // The first two narrow pairs are the existing local / shared
        // DMA channels. Pair 2 serves AXI bursts, pair 3 serves G7 and
        // pairs 4/5 are external. Neither N75 nor the tile uses a pair.
        bf_m76_grid #(.CACHE_LEVEL(CACHE_LEVEL),.HASH(HASH)) memory(
            .clk(clk),.reset(reset),
            .c_valid({peer_valid,access}),.c_op({peer_op,scalar_op}),
            .c_word({peer_word,addr[17:2]}),.c_be({peer_be,lanes}),
            .c_din({peer_din,scalar_data[31:0]}),.c_accept(ca),.c_reply(cr),.c_ready(cd),
            .c_dout(cq),.l1_hit(h1),.l2_hit(h2),.c_lines(scalar_lines),
            .p_rd(rr),.p_wr(rw),.p_op({acc_op,gpu_op,6'd0}),
            .p_word({acc_word,gpu_addr[15:0],axi_line,2'd0,ra[1],2'd0,ra[0],2'd0}),
            .p_line({acc_word[31:18],acc_word[15:2],gpu_addr[31:18],axi_put_line,wa[1],wa[0]}),
            .p_arg({acc_din[159:128],acc_din[31:0],operand,96'd0}),
            .p_be({acc_be,gpu_be,axi_be,be[1],be[0]}),
            .p_data({acc_din,gpu_data,axi_data,data[1],data[0]}),
            .p_rgrant(rg),.p_wgrant(wg),.p_reply(rp),.p_value(q),
            .v_rd({dr,nr}),.v_wr({dw,n_put}),.v_ra({dra,n_row}),.v_wa({dwa,n_put_row}),
            .v_be({db,64'hffffffffffffffff}),.v_data({dd,n_data}),
            .v_rgrant(vb),.v_wgrant(vc),.v_value(vq),
            .t_rd(tr),.t_wr(tw),.t_ra(ta),.t_wa(tb),
            .t_be(to_copy ? xe : tile_be),.t_data(to_copy ? xd : tile_data),
            .t_rgrant(tg),.t_wgrant(th),.t_value(tile_value),
            .reading(reading),.writing(writing),.locked(locked),.merged(merged),.rmw(rmw)
        );
        assign scalar_done=cd[0];
        assign peer_ready=cd[3:1];
        assign peer_dout=cq[127:32];
        assign gpu_grant={wg[3],rg[3]};
        assign gpu_reply=rp[3];
        assign acc_ready=rg[5:4] | wg[5:4];
        assign acc_rvalid=rp[5:4];
        assign acc_dout=q[767:512];
        assign n_take=vb[3:0];
        assign n_put_grant=vc[3:0];
        assign n_values=vq[511:0];
        assign dma_take={wg[1],rg[1],wg[0],rg[0]};
        assign axi_put_grant=wg[2];
        // Keep the original eight debug slots for CPU, two DMAs, AXI
        // read and G7. The M76 register file covers the other planes.
        assign mem_req={gpu_req,axi_req,dma_req,scalar};
        assign mem_take={gpu_grant,rg[2],dma_take,ca[0]};
        assign mem_addr={gpu_addr,axi_line,2'd0,dma_addr,addr[17:2]};
        assign mem_op={2'd1,gpu_op,2'd0,8'h44,scalar_op};
        assign returned={1'b0,rp[3:2],1'b0,rp[1],1'b0,rp[0],cr[0]};
        assign values={128'd0,q[511:256],128'd0,q[255:128],128'd0,q[127:0],{4{cq[31:0]}}};
        wire [7:0] active_banks=reading | writing;
        assign used=active_banks[3:0] | active_banks[7:4];
        assign mem_lock=locked[3:0] | locked[7:4];

        bf_m76_flow stream(
            .clk(clk),.reset(reset),.relaunch(relaunch),.cs(cs && flow_page && !rt_conflict),
            .host(host),.wr(wr),.regno(addr[7:2]),.lanes(lanes),.payload(payload),
            .result(flow_data),.bad(flow_bad),.busy(m76_busy[3]),.irq(m76_irq[3]),
            .owner(flow_owner),.idle(free_dma),.available(completed),.errors(dma_errors),
            .stream_ok(stream_ok),.n_busy(npu_busy),.commit(stream_commit),.n_error(stream_error),
            .input_bytes(input_bytes),.output_bytes(output_bytes),.output_row(output_row),
            .cut(first_panel),.jump(weight_row),
            .wrow(n_put_row),.rrow(n_row),.arrival(dwa),.read_req(n_req),
            .arrival_req(dw),.arrival_grant(vc[7:4]),.issue(npu_busy && npu_events[63]),
            .depart(|vb[7:4]),.allowed(flow_allowed),.poison(poison),.published(published),
            .configure(configure),.start(flow_start),.abort(flow_abort),.slot(slot),.arg(arg)
        );
        bf_m76_dma #(.ASYNC_DDR(ASYNC_DDR)) dma(
            .cut(first_panel),.jump(weight_row),
            .fenced(flow_busy),.poison(poison),.published(published),
            .available(completed),.idle(free_dma),.errors(dma_errors),
            `BF_M76_DDR_LINK
            .clk(clk),.reset(reset),.relaunch(relaunch),
            .cs(configure || (cs && external_page && !flow_busy)),
            .host(flow_busy ? flow_owner : host),.wr(configure || wr),
            .regno(configure ? slot : addr[7:2]),.lanes(configure ? 4'hf : lanes),
            .payload(configure ? arg : payload),
            .result(ddr_data),.bad(ddr_bad),.busy(m76_busy[1:0]),.irq(m76_irq[1:0]),
            .rd(dr),.wrq(dw),.ra(dra),.wa(dwa),.be(db),.data(dd),
            .rg(vb[7:4]),.wg(vc[7:4]),.value(vq[1023:512])
        );
        assign m76_events[31:0]={merged,locked,writing,reading};
        assign m76_events[63:32]={rmw,peer_valid,access,cd,cr,ca,h2,h1};
        assign m76_events[95:64]={2'd0,rp,wg,rg,rw,rr};
        assign m76_events[127:96]={vc,vb,dw,n_put,dr,n_req};
        assign m76_events[159:128]={th,tg,tw,tr};
        assign m76_events[191:160]={8'd0,n_put_row,n_row};
        assign m76_events[223:192]={8'd0,dwa,dra};
        assign m76_events[255:224]={4'd0,to_copy,from_copy,m76_busy,tb,ta};
        bf_m76_perf #(.ASYNC_DDR(ASYNC_DDR),.CACHE_LEVEL(CACHE_LEVEL),.HASH(HASH)) perf(
            .clk(clk),.clear(clear),.enable(enabled),.events(m76_events),
            .regno(addr[7:2]),.data(perf_data),.bad(perf_bad)
        );
    end endgenerate

    // Start, freeze or clear a common measurement interval. These counters
    // see actual accepted lines (an atomic counts once) and lost grants.
    reg [31:0] clocks,active,local_beats,local_stalls;
    wire [31:0] gains[0:3],locks[0:3];
    wire [31:0] hits[0:7],waits[0:7],worst[0:7],writes[0:7];
    always @(posedge clk)begin
        if(reset)enabled<=0;
        else if(config_wr)enabled<=payload[0];
        if(clear)begin clocks<=0;active<=0;local_beats<=0;local_stalls<=0;end
        else if(enabled)begin
            clocks<=clocks+1;
            if(|mem_take || (M76!=0 && |m76_events[23:0]))active<=active+1;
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
        reg [7:0] streak,peak;
        always @(posedge clk)begin
            if(clear)begin count<=0;stalled<=0;streak<=0;peak<=0;stores<=0;end
            else if(enabled)begin
                if(mem_take[i])begin
                    count<=count+1;
                    if(mem_op[2*i+:2]==1)stores<=stores+1;
                end
                if(mem_req[i] && !mem_take[i])begin
                    stalled<=stalled+1;
                    if(streak!=255)begin
                        streak<=streak+1'b1;
                        if(peak<=streak)peak<=streak+1'b1;
                    end
                end else streak<=0;
            end else streak<=0;
        end
        assign hits[i]=count;
        assign waits[i]=stalled;
        assign worst[i]={24'd0,peak};
        assign writes[i]=stores;
    end endgenerate
    reg [31:0] monitor;
    reg error;
    always @* begin
        monitor=0;error=0;
        if(wr)error=|lanes && (lanes!=15 || index!=5 || payload>3);
        else case(index)
            0:monitor=32'h584d454d; // XMEM
            1:monitor=M76!=0 ? `BF_MVERSION : `BF_XVERSION;
            2:monitor=32'd262144;
            3:monitor=M76!=0 ? 32'h08081004 : 32'h08041004; // ports, banks, beat bytes, credits/channel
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
    assign bad=rt_page ? rt_bad : rt_conflict ? 1'b1 :
               paired ? pair_bad : flow_page ? flow_bad : (flow_busy && (neural || external_page)) ? 1'b1 :
               copy_page ? copy_bad : external_page ? ddr_bad : perf_page ? (perf_bad || (wr && |lanes)) :
               neural ? n_bad : compute ? gpu_bad : !regs ? illegal : addr[11:8]==0 ? error :
               addr[11:8]==1 ? invalid[0] : addr[11:8]==2 ? invalid[1] : 1'b1;
    assign result=rt_page ? rt_result : paired ? {30'd0,prepared} : flow_page ? flow_data : copy_page ? copy_data : external_page ? ddr_data : perf_page ? perf_data :
                  neural ? n_result : compute ? gpu_result : !regs ? word_out : addr[11:8]==0 ? monitor :
                  addr[11:8]==1 ? status[0] : status[1];
endmodule
