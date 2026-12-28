// Adversarial external AXI manager plus a ROM exercising the CPU byte window.
// Drive at the falling edge, sample transfers on the rising edge.
module bus;
    localparam [31:0] RAM=32'h10000000, DMA=32'h40001000, SYS=32'h40002000, DEV=32'h50000000;
    reg clk=0,reset=1,fire=0;
    always #1 clk=~clk;
    reg awvalid=0,wvalid=0,arvalid=0,bready=0,rready=0;
    reg [31:0] awaddr=0,wdata=0,araddr=0;
    reg [3:0] wstrb=0;
    wire awready,wready,arready,bvalid,rvalid;
    wire [1:0] bresp,rresp;
    wire [31:0] rdata;
    wire ready,show,commit,we,cpu_fault,dma_busy,dma_irq,tx_valid,tx_write;
    wire [11:0] pc;
    wire [1:0] tx_owner,tx_resp;
    wire [31:0] tx_addr,tx_data;
    wire [4:0] tx_wait;
    reg dev_present=1,dev_ready=0,dev_error=0;
    wire dev_valid,dev_write;
    wire [15:0] dev_addr;
    wire [31:0] dev_wdata;
    wire [2:0] dev_prot;
    bf_soc dut(
        .clk(clk),.reset(reset),.fire(fire),.buttons(6'd0),.pressed(6'd0),.pc(pc),
        .ready(ready),.show(show),.commit(commit),.we(we),.cpu_fault(cpu_fault),
        .dma_busy(dma_busy),.dma_irq(dma_irq),.v6_cycles(32'd9876),.v6_writes(32'd323),.video_status(32'h55),
        .s_axi_awprot(3'd6),.s_axi_arprot(3'd2),
        .s_axi_awaddr(awaddr), .s_axi_awvalid(awvalid),
        .s_axi_wdata(wdata), .s_axi_wstrb(wstrb), .s_axi_wvalid(wvalid),
        .s_axi_bready(bready), .s_axi_araddr(araddr),
        .s_axi_arvalid(arvalid), .s_axi_rready(rready), .s_axi_awready(awready),
        .s_axi_wready(wready), .s_axi_bvalid(bvalid), .s_axi_bresp(bresp),
        .s_axi_arready(arready), .s_axi_rvalid(rvalid), .s_axi_rdata(rdata),
        .s_axi_rresp(rresp),
        .dev_present(dev_present),.dev_ready(dev_ready),.dev_error(dev_error),.dev_rdata(32'hcafe),
        .dev_valid(dev_valid),.dev_write(dev_write),.dev_addr(dev_addr),.dev_wdata(dev_wdata),
        .dev_prot(dev_prot),.tx_valid(tx_valid),.tx_owner(tx_owner),.tx_resp(tx_resp),
        .tx_write(tx_write),.tx_addr(tx_addr),.tx_data(tx_data),.tx_wait(tx_wait)
    );
    task tick; begin @(negedge clk); end endtask
    task put_aw(input [31:0] a);begin
        awaddr=a;awvalid=1;
        do @(posedge clk);while(!awready);
        tick;awvalid=0;awaddr=~a;
    end endtask
    task put_w(input [31:0] d,input [3:0] s);begin
        wdata=d;wstrb=s;wvalid=1;
        do @(posedge clk);while(!wready);
        tick;wvalid=0;wdata=~d;wstrb=0;
    end endtask
    task put_ar(input [31:0] a);begin
        araddr=a;arvalid=1;
        do @(posedge clk);while(!arready);
        tick;arvalid=0;araddr=~a;
    end endtask
    task get_b(input [1:0] code,input integer gap);begin
        while(!bvalid)tick;
        repeat(gap)begin
            if(!bvalid || bresp!==code || awready || wready)$fatal(1,"B unstable");
            tick;
        end
        if(bresp!==code)$fatal(1,"BRESP %d expected %d",bresp,code);
        bready=1;tick;bready=0;
        if(bvalid)$fatal(1,"duplicate B");
    end endtask
    task get_r(input [31:0] value,input [1:0] code,input integer gap);begin
        while(!rvalid)tick;
        repeat(gap)begin
            if(!rvalid || rresp!==code || rdata!==value || arready)$fatal(1,"R unstable");
            tick;
        end
        if(rdata!==value || rresp!==code)$fatal(1,"RDATA=%h RRESP=%d expected %h %d",rdata,rresp,value,code);
        rready=1;tick;rready=0;
        if(rvalid)$fatal(1,"duplicate R");
    end endtask
    task wr(input [31:0] a,d,input [3:0] s,input [1:0] code);begin
        fork put_aw(a); put_w(d,s); join
        get_b(code,0);
    end endtask
    task rd(input [31:0] a,value,input [1:0] code);begin
        put_ar(a);get_r(value,code,0);
    end endtask
    integer ticks=0,dr=0,dw=0,host=0,cpu=0,scene=0,door=0,max_wait=0;
    integer denied[0:2];
    integer j;
    always @(posedge clk)begin
        ticks=ticks+1;
        if(ticks>40000)$fatal(1,"timeout");
        if(we)scene=scene+1;
        if(show)door=door+1;
        if(tx_valid)begin
            if(tx_wait>max_wait)max_wait=tx_wait;
            if(tx_owner==1)begin
                if(tx_resp!=0 || tx_addr[31:12]!=20'h10000)$fatal(1,"DMA escaped");
                if(tx_write)dw=dw+1;else dr=dr+1;
            end
            if(tx_owner==2 && dma_busy)host=host+1;
            if(tx_owner==0 && dma_busy)cpu=cpu+1;
        end
        for(j=0;j<3;j=j+1)begin
            if(reset || !dut.fabric.pending[j] || (tx_valid && tx_owner==j))denied[j]=0;
            else if(tx_valid)denied[j]=denied[j]+1;
            if(denied[j]>2)$fatal(1,"starvation port %d",j);
        end
    end
    integer i;
    reg [31:0] refword,pattern,msk;
    initial begin
        repeat(3)tick;reset=0;
        rd(SYS,32'h42463835,0);rd(SYS+4,32'h60500,0);rd(SYS+28,32'h55,0);
        put_w(32'h11223344,15);repeat(5)tick;
        if(bvalid)$fatal(1,"premature B");
        put_aw(RAM);get_b(0,6);
        put_aw(RAM);repeat(4)tick;put_w(32'haabbccdd,5);
        // Read proceeds while BREADY is low.
        fork get_b(0,14);rd(RAM,32'h11bb33dd,0);join
        // And vice versa, even when the same word changes underneath RDATA.
        put_ar(RAM);while(!rvalid)tick;
        fork get_r(32'h11bb33dd,0,12);wr(RAM,0,15,0);join
        refword=0;
        for(i=0;i<16;i=i+1)begin
            pattern=$urandom;
            msk={{8{i[3]}},{8{i[2]}},{8{i[1]}},{8{i[0]}}};
            refword=(pattern&msk)|(refword&~msk);
            fork
                begin repeat(i%4)tick;put_aw(RAM);end
                begin repeat(i%3)tick;put_w(pattern,i[3:0]);end
                begin put_ar(SYS+4);get_r(32'h60500,0,i%4);end
            join
            get_b(0,i%5);rd(RAM,refword,0);
        end
        wr(RAM+1,0,15,2);rd(RAM,refword,0);rd(0,0,2);
        wr(SYS,0,15,2);rd(32'h80000000,0,3);wr(32'hfff00000,1,15,3);
        rd(SYS+16,5,0);rd(SYS+24,32'hfff00000,0);
        $display("PASS AW/W skew, 16 WSTRB masks, simultaneous reads and writes, response stalls, SLVERR/DECERR");

        wr(32'h40003000,32'habcdef01,15,0);wr(32'h40003000,32'h23130059,5,0);
        rd(32'h40003000,32'hab13ef59,0);
        if(dut.code0!==0)$fatal(1,"leaked staging write");
        wr(32'h40003020,1,1,0);
        if(dut.code0!==32'hab13ef59 || dut.shader_length!==1)$fatal(1,"COMMIT");
        wr(32'h40003000,0,15,0);wr(32'h40003020,9,1,2);wr(32'h40003020,0,14,0);
        if(dut.code0!==32'hab13ef59 || dut.shader_length!==1)$fatal(1,"bad length or masked commit");
        rd(32'h40003024,9876,0);rd(32'h40003028,323,0);rd(32'h4000302c,32'h06080408,0);
        wr(32'h40003024,0,15,2);rd(32'h4000303c,0,2);
        wr(32'h40003038,32'h80000000,15,2);
        wr(32'h40003030,32'h8abb1995,15,0);
        wr(32'h40003034,1,1,0);wr(32'h40003038,32'h80000000,15,2);
        repeat(3)wr(32'h40003034,1,1,0);
        rd(32'h40003034,4,0);wr(32'h40003038,32'h80000000,15,0);
        wr(32'h40003034,1,1,2);wr(32'h40003034,2,1,2);
        wr(32'h40003038,0,15,0);wr(32'h40003034,2,1,0);rd(32'h40003034,0,0);
        $display("PASS mesh upload protection, partial triangle rejection and buffer rewind");
        $display("PASS V6 byte strobes, shadow program, atomic commit and performance CSRs");
        // Target held through a competing AR, then normal, failed and timed out reads.
        fork put_aw(DEV+4);put_w(32'h1234,3);join
        put_ar(SYS+4);
        repeat(7)begin
            if(!dev_valid || !dev_write || dev_addr!==4 || dev_prot!==6 || dev_wdata!==32'h1234)$fatal(1,"lost grant");
            tick;
        end
        dev_ready=1;tick;get_b(0,0);get_r(32'h60500,0,0);
        rd(DEV,32'hcafe,0);dev_error=1;rd(DEV,0,2);dev_ready=0;dev_error=0;
        rd(DEV,0,2);
        if(max_wait!=31)$fatal(1,"timeout did not fire");
        dev_present=0;rd(DEV,0,3);rd(SYS+4,32'h60500,0);
        $display("PASS target holds, timeout at cycle 32, peripheral fault, absent device and recovery");

        // CPU loads pointer 0x10000000, writes its third lane, reads it back,
        // mirrors one scene byte, then loops over RAM and SHOW.
        while(!ready)tick;
        dut.rom[768]=16'h0110;dut.rom[769]=16'h03fb;
        dut.rom[770]=16'h01ab;dut.rom[771]=16'h03fe;
        dut.rom[772]=16'h02fe;dut.rom[773]=16'h0302;
        dut.rom[774]=16'h0202;dut.rom[775]=16'h3000;dut.rom[776]=16'h2006;
        wr(RAM,0,15,0);fire=1;tick;fire=0;while(!show)tick;tick;
        if(dut.mem[2]!==8'hab || scene!=1 || door!=1)$fatal(1,"retirement");
        rd(RAM,32'h00ab0000,0);
        // Misaligned, out of range, wrap, zero length, overlap.
        wr(DMA,RAM,15,0);wr(DMA+4,RAM+128,15,0);wr(DMA+12,1,1,0);
        rd(DMA+12,4,0);wr(DMA+8,32,15,0);
        for(i=0;i<4;i=i+1)begin
            case(i)
                0:wr(DMA,RAM+1,15,0);
                1:wr(DMA,RAM+4092,15,0);
                2:wr(DMA,32'hfffffffc,15,0);
                3:wr(DMA,RAM+4,15,0);
            endcase
            wr(DMA+12,1,1,0);rd(DMA+12,4,0);
        end
        if(!dma_irq || dr!=0 || dw!=0)$fatal(1,"bad DMA moved data");
        wr(DMA+12,4,1,0);if(dma_irq)$fatal(1,"error W1C");
        for(i=0;i<32;i=i+1)wr(RAM+4*i,32'habc00000+i,15,0);
        wr(DMA,RAM,15,0);wr(DMA+12,1,1,0);
        fork
            begin
                repeat(32)begin fire=1;tick;fire=0;while(!show)tick;tick;end
            end
            begin
                wr(DMA+4,0,15,2);
                while(dma_busy)rd(SYS+4,32'h60500,0);
            end
        join
        if(!dma_irq || dr!=32 || dw!=32 || host==0 || cpu==0 || scene!=1 || door!=33)$fatal(1,"contention");
        rd(DMA+12,2,0);rd(DMA+16,32,0);
        for(i=0;i<32;i=i+1)rd(RAM+128+4*i,32'habc00000+i,0);
        wr(DMA+12,2,1,0);if(dma_irq)$fatal(1,"done W1C");
        $display("PASS CPU window, single retirement, DMA bounds, W1C, 32 words, concurrent completions CPU=%0d DMA=%0d HOST=%0d",cpu,dr+dw,host);

        // Reset aborts an incomplete write and a pending read response.
        put_aw(RAM);put_ar(SYS);while(!rvalid)tick;
        reset=1;tick;reset=0;tick;
        if(bvalid || rvalid || !awready || !wready || !arready)$fatal(1,"reset");
        put_w(42,15);repeat(2)tick;if(bvalid)$fatal(1,"stale AW");
        put_aw(RAM+4);get_b(0,0);rd(RAM+4,42,0);
        while(!ready)tick;
        dut.rom[768]=16'h0180;dut.rom[769]=16'h03fb;dut.rom[770]=16'h02fc;
        fire=1;tick;fire=0;repeat(20)tick;
        if(!cpu_fault || dut.running || pc!=2 || commit)$fatal(1,"CPU error retirement");
        rd(SYS+24,32'h80000000,0);
        $display("PASS reset flushed channels, CPU precise fault, external diagnostic read survived");
        reset=1;tick;reset=0;
        $readmemh("../generated/dma_test.mem",dut.rom,768,1023);
        while(!ready)tick;
        fire=1;tick;fire=0;
        while(!show && !cpu_fault)tick;
        if(cpu_fault || dma_irq || dma_busy || dut.mem[2]!==1 || dr!=33 || dw!=33)
            $fatal(1,"CPU boot DMA test");
        tick;rd(RAM+64,32'h42463835,0);
        $display("PASS assembled CPU firmware configured DMA, polled, acknowledged and verified 4 lanes");
        reset=1;tick;reset=0;
        $readmemh("../generated/pixel_test.mem",dut.rom,768,1023);
        while(!ready)tick;
        fire=1;tick;fire=0;
        while(!show && !cpu_fault)tick;
        if(cpu_fault || dut.mem[2]!==1 || dut.code0!==32'h118007e0 || dut.shader_length!==1)
            $fatal(1,"CPU byte lane program upload");
        tick;rd(32'h40003000,32'h118007e0,0);rd(32'h40003020,1,0);
        $display("PASS 8-bit CPU staged MOV A green in four byte stores, committed one slot and read it back");
        $finish;
    end
endmodule
