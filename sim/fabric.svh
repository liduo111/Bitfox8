// B32 pin tests, selected with +fabric. Use the same public AXI-Lite
// manager, CPU loader and independent wide manager in a single DUT.
localparam [31:0] X=32'h20000000, A=32'h21000000, S=32'h22000000;
localparam [31:0] V=32'h40006000, D=V+256, E=V+512;
function [127:0] vector(input [31:0] j);
    vector={32'hfc030000+j,32'h87654321-j,32'h12345678+j,32'h55000000+j};
endfunction

task automatic wide_write(input [31:0] base,input integer n,skew,input [1:0] code,
                          input [15:0] mask,input integer malformed);
    integer j;
    begin
        fork
            begin
                repeat(skew)tick;
                s_mem_awid=13;s_mem_awaddr=base;s_mem_awlen=n-1;s_mem_awvalid=1;
                do @(posedge clk);while(!s_mem_awready);
                tick;s_mem_awvalid=0;s_mem_awid=0;s_mem_awaddr=0;s_mem_awlen=0;
            end
            begin
                for(j=0;j<n;j=j+1)begin
                    if(j%17==13)repeat(3)tick;
                    s_mem_wdata=vector(j);s_mem_wstrb=mask;
                    s_mem_wlast=(j==n-1)^(j==malformed);s_mem_wvalid=1;
                    do @(posedge clk);while(!s_mem_wready);
                    tick;s_mem_wvalid=0;s_mem_wdata=0;s_mem_wlast=0;
                end
            end
        join
        while(!s_mem_bvalid)tick;
        repeat(8)begin
            if(!s_mem_bvalid || s_mem_bresp!==code || s_mem_bid!==13 || s_mem_awready)
                $fatal(1,"wide B response %d wanted %d, base %h",s_mem_bresp,code,base);
            tick;
        end
        s_mem_bready=1;tick;s_mem_bready=0;
        if(s_mem_bvalid)$fatal(1,"duplicate B beat");
    end
endtask
task automatic wide_read(input [31:0] base,input integer n,input [1:0] code);
    integer j,k;
    reg [127:0] expected;
    begin
        s_mem_arid=5;s_mem_araddr=base;s_mem_arlen=n-1;s_mem_arvalid=1;
        do @(posedge clk);while(!s_mem_arready);
        tick;s_mem_arvalid=0;s_mem_araddr=0;s_mem_arlen=0;s_mem_arid=0;
        for(j=0;j<n;j=j+1)begin
            expected=code==0 ? vector(j) : 0;
            while(!s_mem_rvalid)tick;
            for(k=0;k<=(j%13==0 ? 11 : 0);k=k+1)begin
                if(!s_mem_rvalid || s_mem_rid!==5 || s_mem_rdata!==expected ||
                   s_mem_rresp!==code || s_mem_rlast!==(j==n-1) || s_mem_arready)
                    $fatal(1,"wide R %h beat %d got %h response %d",base,j,s_mem_rdata,s_mem_rresp);
                if(j%13==0 && k<11)tick;
            end
            s_mem_rready=1;tick;s_mem_rready=0;
        end
        if(s_mem_rvalid)$fatal(1,"duplicate R beat");
    end
endtask

task submit(input [31:0] ch,from,to,bytes,rows,rpitch,wpitch,fill,flags);begin
    wr(ch,from,15,0);wr(ch+4,to,15,0);wr(ch+8,bytes,15,0);wr(ch+12,rows,15,0);
    wr(ch+16,rpitch,15,0);wr(ch+20,wpitch,15,0);wr(ch+24,fill,15,0);
    wr(ch+28,flags,15,0);
end endtask
task completed(input [31:0] ch,flags,moved);begin
    rd(ch+36,flags,0);rd(ch+40,moved,0);wr(ch+56,1,15,0);
end endtask
integer seen_all=0,shared_clocks=0,quad=0,losses=0;
always @(posedge clk)if(!reset && $test$plusargs("fabric"))begin
    if(dut.mem_req==8'hff)seen_all=seen_all+1;
    if(|dut.mem_req)shared_clocks=shared_clocks+1;
    if($countones(dut.mem_take)==4)quad=quad+1;
    if(|(dut.mem_req & ~dut.mem_take))losses=losses+1;
end

task automatic compete(input integer p);
    integer j;
    begin
        // 128 consecutive 32-bit fetch-adds from each native socket.
        acc_op[2*p+:2]=2;
        acc_word[16*p+:16]=16'h1003;
        acc_din[128*p+:32]=1;
        acc_valid[p]=1;
        for(j=0;j<128;j=j+1)begin
            do @(posedge clk);while(!acc_ready[p]);
            tick;
            if(!acc_rvalid[p] || acc_dout[128*p+96+:32]>=256)$fatal(1,"native reply");
        end
        acc_valid[p]=0;
    end
endtask

task test_fabric;
    integer j;
    begin
        reset=0;
        rd(32'h40002008,32'h7f,0);rd(V,32'h584d454d,0);rd(V+4,32'h60900,0);
        rd(V+8,262144,0);rd(V+12,32'h08041004,0);rd(V+16,0,0);
        rd(X+262144,0,3);wr(X+1,0,15,2);
        wr(X+262140,32'hffffffff,15,0);rd(A+262140,32'hffffffff,0);
        rd(S+262140,0,0);rd(X+262140,1,0);
        wr(A,123,15,2);wr(S,7,15,2);
        wr(X+8,7,15,0);rd(A+8,7,0);rd(A+8,8,0);rd(S+8,9,0);rd(X+8,1,0);
        s_mem_awsize=4;s_mem_arsize=4;s_mem_awburst=1;s_mem_arburst=1;
        wide_write(X,256,12,0,16'hffff,-1);
        fork
            wide_read(X,256,0);
            wide_write(X+4096,256,1,0,16'hffff,-1);
        join
        wide_read(X+4096,256,0);
        wide_write(X+262128,1,1,0,16'hffff,-1);wide_read(X+262128,1,0);
        wr(X+8192,32'hcafebabe,15,0);
        wide_write(X+8192,1,3,0,16'h0005,-1);rd(X+8192,32'hca00ba00,0);
        wide_write(X+4080,2,2,2,16'hffff,-1);wide_read(X+4080,2,2);
        wide_write(X+4,4,7,2,16'hffff,-1);wide_read(X+4,4,2);
        s_mem_awsize=3;s_mem_arburst=0;
        wide_write(X+8192,8,1,2,16'hffff,-1);wide_read(X,32,2);
        s_mem_awsize=4;s_mem_arburst=1;
        wide_write(X+8192,2,0,2,16'hffff,0);rd(X+8192,32'hca00ba00,0);
        wide_write(0,9,0,3,16'hffff,-1);wide_read(V,16,3);
        wide_read(X,256,0);
        $display("PASS AXI4 128-bit, W before AW, concurrent 256-beat bursts, IDs, LAST, backpressure, strobe, aperture and 4 KiB boundary");

        // A full completion queue blocks more submissions, including
        // invalid descriptors. No illegal request is sent to a bank.
        wr(X+8192,32'hdeadc0de,15,0);
        submit(D,0,X+8192,16,1,0,0,0,32'h00010002);
        wr(D, X,15,0);wr(D+8,0,15,0);wr(D+28,32'h00020000,15,0);
        wr(D+8,256,15,0);wr(D+4,X+16,15,0);wr(D+28,32'h00030002,15,0);
        wr(D+4,X+262128,15,0);wr(D+28,32'h00040000,15,0);
        wr(D+28,0,15,2);wr(D,123,1,2);
        if(!dma_irq || dma_busy)$fatal(1,"full queue status");
        completed(D,32'h00010022,0);if(dma_irq)$fatal(1,"unrequested IRQ");
        completed(D,32'h00020010,0);if(!dma_irq)$fatal(1,"missing head IRQ");
        completed(D,32'h00030052,0);completed(D,32'h00040040,0);
        rd(D+32,0,0);wr(D+56,1,15,2);
        rd(X+8192,32'hdeadc0de,0);
        submit(E,X,X+8192,16,4096,32'hfffffff0,16,0,0);
        completed(E,32'h30,0);
        $display("PASS rejected private access, size, overlap, extent, stride, queue credits, ordered tagged completions, IRQ and POP");

        // Two independent channels plus AXI, both native clients and
        // regular host traffic. Use disjoint output/synchronization lines.
        wr(X+16396,0,15,0);
        wr(V+20,3,15,0);
        submit(D,X,X+32768,4096,1,0,0,0,32'h00100002);
        submit(E,X,X+49152,4096,1,0,0,0,32'h00110002);
        if(dut.xbusy!==3)$fatal(1,"channels did not overlap");
        fork
            compete(0);
            compete(1);
            wide_read(X,256,0);
            begin for(j=0;j<160;j=j+1)rd(X+4,32'h12345678,0);end
        join
        while(dma_busy)tick;
        wr(V+20,0,15,0);
        if(!seen_all || !losses || !quad)$fatal(1,"missing contention %0d %0d %0d",seen_all,losses,quad);
        if(dut.xirq!==3)$fatal(1,"dual completion");
        completed(D,32'h00100002,4096);completed(E,32'h00110002,4096);
        rd(X+16396,256,0);
        rd(V+64+16,256,0);rd(V+64+32,256,0);
        rd(V+64+48,256,0);rd(V+64+64,256,0);
        rd(V+64+80,256,0);rd(V+64+96,128,0);rd(V+64+112,128,0);
        wide_read(X+32768,256,0);wide_read(X+49152,256,0);
        $display("PASS 8-way contention, %0d clocks with all ports requesting, %0d four-bank grants, 256 concurrent atomics, both copies verified",seen_all,quad);
        // Reset in flight with an incomplete write, a stalled read
        // response, and two active DMA queues.
        submit(D,X,X+32768,4096,1,0,0,0,2);
        submit(E,X,X+49152,4096,1,0,0,0,2);
        s_mem_araddr=X;s_mem_arvalid=1;s_mem_awvalid=1;tick;
        s_mem_arvalid=0;s_mem_awvalid=0;repeat(5)tick;
        if(!s_mem_rvalid || !dma_busy)$fatal(1,"reset setup");
        reset=1;repeat(3)tick;reset=0;repeat(4)tick;
        if(dma_busy || dma_irq || s_mem_rvalid || s_mem_bvalid || |dut.mem_req || !s_mem_awready)
            $fatal(1,"reset failed");
        rd(V+24,0,0);rd(D+32,0,0);rd(E+32,0,0);rd(X+16396,256,0);
        $display("PASS reset under backpressure, no stale response, completed writes retained");
    end
endtask
