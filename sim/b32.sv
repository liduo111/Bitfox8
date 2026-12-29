// Four-state, independent AXI host. Handshake skew and backpressure,
// one slow peripheral, malformed images and the last address in 64 KiB.
module b32;
    localparam [31:0] P=32'h40005000;
    reg [5:0] keys=0;
    reg clk=0,reset=1,fire=0;
    always #1 clk=~clk;
    reg awvalid=0,wvalid=0,arvalid=0,bready=0,rready=0;
    reg [31:0] awaddr=0,wdata=0,araddr=0;
    reg [3:0] wstrb=0;
    wire awready,wready,arready,bvalid,rvalid;
    wire [1:0] bresp,rresp;
    wire [31:0] rdata;
    wire ready,show,commit,we,dma_busy,dma_irq,tx_valid,tx_write;
    wire [31:0] pc;
    wire [3:0] reason,strb;
    wire [7:0] out_addr,out_data;
    wire halted,running;
    wire [1:0] tx_owner,tx_resp;
    wire [31:0] tx_addr,tx_data;
    wire [4:0] tx_wait;
    reg dev_present=1,dev_ready=0,dev_error=0;
    wire dev_valid,dev_write;
    wire [15:0] dev_addr;
    wire [31:0] dev_wdata;
    wire [2:0] dev_prot;
    // Additional V6.9 data pins. Older B32 benches leave all requests idle.
    reg [3:0] s_mem_awid=0;
    reg [31:0] s_mem_awaddr=0;
    reg [7:0] s_mem_awlen=0;
    reg [2:0] s_mem_awsize=0;
    reg [1:0] s_mem_awburst=0;
    reg s_mem_awlock=0;
    reg s_mem_awvalid=0;
    wire s_mem_awready;
    reg [127:0] s_mem_wdata=0;
    reg [15:0] s_mem_wstrb=0;
    reg s_mem_wlast=0;
    reg s_mem_wvalid=0;
    wire s_mem_wready;
    wire [3:0] s_mem_bid;
    wire [1:0] s_mem_bresp;
    wire s_mem_bvalid;
    reg s_mem_bready=0;
    reg [3:0] s_mem_arid=0;
    reg [31:0] s_mem_araddr=0;
    reg [7:0] s_mem_arlen=0;
    reg [2:0] s_mem_arsize=0;
    reg [1:0] s_mem_arburst=0;
    reg s_mem_arlock=0;
    reg s_mem_arvalid=0;
    wire s_mem_arready;
    wire [3:0] s_mem_rid;
    wire [127:0] s_mem_rdata;
    wire [1:0] s_mem_rresp;
    wire s_mem_rlast;
    wire s_mem_rvalid;
    reg s_mem_rready=0;
    reg [1:0] acc_valid=0;
    reg [3:0] acc_op=0;
    reg [31:0] acc_word=0;
    reg [255:0] acc_din=0;
    reg [31:0] acc_be=0;
    wire [1:0] acc_ready;
    wire [1:0] acc_rvalid;
    wire [255:0] acc_dout;
    bf_b32_soc dut(
        .s_mem_awid(s_mem_awid), .s_mem_awaddr(s_mem_awaddr), .s_mem_awlen(s_mem_awlen),
        .s_mem_awsize(s_mem_awsize), .s_mem_awburst(s_mem_awburst), .s_mem_awlock(s_mem_awlock),
        .s_mem_awvalid(s_mem_awvalid), .s_mem_awready(s_mem_awready), .s_mem_wdata(s_mem_wdata),
        .s_mem_wstrb(s_mem_wstrb), .s_mem_wlast(s_mem_wlast), .s_mem_wvalid(s_mem_wvalid),
        .s_mem_wready(s_mem_wready), .s_mem_bid(s_mem_bid), .s_mem_bresp(s_mem_bresp),
        .s_mem_bvalid(s_mem_bvalid), .s_mem_bready(s_mem_bready), .s_mem_arid(s_mem_arid),
        .s_mem_araddr(s_mem_araddr), .s_mem_arlen(s_mem_arlen), .s_mem_arsize(s_mem_arsize),
        .s_mem_arburst(s_mem_arburst), .s_mem_arlock(s_mem_arlock), .s_mem_arvalid(s_mem_arvalid),
        .s_mem_arready(s_mem_arready), .s_mem_rid(s_mem_rid), .s_mem_rdata(s_mem_rdata),
        .s_mem_rresp(s_mem_rresp), .s_mem_rlast(s_mem_rlast), .s_mem_rvalid(s_mem_rvalid),
        .s_mem_rready(s_mem_rready), .acc_valid(acc_valid), .acc_op(acc_op), .acc_word(acc_word),
        .acc_din(acc_din), .acc_be(acc_be), .acc_ready(acc_ready), .acc_rvalid(acc_rvalid), .acc_dout(acc_dout),
        .clk(clk),.reset(reset),.fire(fire),.buttons(6'd0),.pressed(keys),.pc(pc),
        .ready(ready),.show(show),.commit(commit),.we(we),.fault(reason),
        .scene_addr(out_addr),.dout(out_data),.halted(halted),.running(running),.dev_strb(strb),
        .dma_busy(dma_busy),.dma_irq(dma_irq),.v6_cycles(32'd9876),.v6_writes(32'd323),.video_status(32'h0),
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
    reg [15:0] check;
    task feed(input [31:0] value);
        integer j;
        reg g;
        begin
            for(j=31;j>=0;j=j-1)begin
                g=check[15]^value[j];check=check*2;
                if(g)check=check^16'h1021;
            end
        end
    endtask
    task header(input [31:0] n);begin
        check=16'hffff;feed(n);
        put_aw(P+4);repeat(2)tick;put_w(n,15);get_b(0,2);
    end endtask
    task send(input [31:0] w);begin
        feed(w);wr(P+8,w,15,0);
    end endtask
    task publish(input [1:0] code);begin
        put_w({16'hb166,check},15);tick;put_aw(P+12);get_b(code,1);
    end endtask
    task launch;begin
        wr(P+16,1,15,0);
        if(ready)$fatal(1,"skipped clear");
        while(!ready)tick;
    end endtask
    task next_frame;begin fire=1;tick;fire=0;end endtask
    `include "../sim/b32-cross.svh"
    `include "../sim/fabric.svh"
    `include "../sim/g7.svh"
    integer i,outs=0,transfers=0,presented=0,irqs=0;
    always @(posedge clk)begin
        if(we && !$test$plusargs("cross"))begin
            outs=outs+1;
            if(!commit || out_addr!==7 || out_data!==8'hfe)$fatal(1,"OUT duplicated or corrupt");
        end
        if(dut.irq_take)irqs=irqs+1;
        if(show)presented=presented+1;
        if(tx_valid && tx_owner==0)transfers=transfers+1;
    end
    initial begin
        repeat(3)tick;
        if($test$plusargs("g7"))begin
            test_g7;
            $finish;
        end
        if($test$plusargs("fabric"))begin
            test_fabric;
            $finish;
        end
        if($test$plusargs("cross"))begin
            compare_programs;
            $finish;
        end
        reset=0;
        rd(P+44,32'h32584642,0);
        rd(32'h40002004,32'h00060600,0);
        wr(P+4,0,15,2);wr(P+4,16385,15,2);wr(P+4,32'h00040001,15,2);
        wr(P+4,1,7,2);wr(P+8,0,15,2);wr(P+16,1,15,2);
        header(34);
        send(32'h2a10807f); // 0 LI R1,0X807FFF02
        send(32'h2211ff02); // 4 LI R1,0X807FFF02
        send(32'h2a2001ff); // 8 LI R2,0X01FF8003
        send(32'h22228003); // 12 LI R2,0X01FF8003
        send(32'h2b3ffff9); // 16 MOVI R3,-7
        send(32'h34312000); // 20 DOT8 R3,R1,R2
        send(32'h473dfffc); // 24 SW R3,SP,-4
        send(32'h404dfffc); // 28 LB R4,SP,-4
        send(32'h445dfffc); // 32 LW R5,SP,-4
        send(32'h31612000); // 36 MULH R6,R1,R2
        send(32'h32712000); // 40 MULHU R7,R1,R2
        send(32'h51350010); // 44 BNE R3,R5,FAIL
        send(32'h2a800000); // 48 LI R8,HANDLER
        send(32'h2288007c); // 52 LI R8,HANDLER
        send(32'h0c800006); // 56 CSRW R8,VECTOR
        send(32'h2b900004); // 60 LI R9,4
        send(32'h0c900004); // 64 CSRW R9,TIMER
        send(32'h04000000); // 68 EI
        send(32'h35a12000); // 72 DIV R10,R1,R2
        send(32'h20ba0007); // 76 ADDI R11,R10,7
        send(32'h56f00008); // 80 CALL HELPER
        send(32'h2ac05000); // 84 LI R12,0X50000000
        send(32'h22cc0000); // 88 LI R12,0X50000000
        send(32'h453c0003); // 92 SB R3,R12,3
        send(32'h439c0000); // 96 LHU R9,R12,0
        send(32'h09900007); // 100 OUT R9,7
        send(32'h02000000); // 104 SHOW
        send(32'h01000000); // 108 HLT
        send(32'h03000000); // 112 TRAP
        send(32'h20bb0002); // 116 ADDI R11,R11,2
        send(32'h570f0000); // 120 RET
        send(32'h0b800008); // 124 CSRR R8,CAUSE
        send(32'h20ee0001); // 128 ADDI R14,R14,1
        send(32'h06000000); // 132 IRET
        wr(P+8,0,15,2);
        wr(P+12,{16'hb166,~check},15,2);
        rd(P+20,0,0);publish(0);rd(P+20,1,0);
        launch;
        if(dut.core.regs[13]!==32'h4000 || dut.core.regs[1]!==0)$fatal(1,"register scrub");
        next_frame;
        // Stage a new bank while DIV is in flight. Publication must wait.
        while(!(dut.waiting && pc==72))tick;
        header(1);publish(2);send(32'h01000000);publish(2);
        while(!dev_valid)tick;
        repeat(7)begin
            if(pc!==92||!dev_valid||!dev_write||dev_addr!==0||strb!==8||
               dev_wdata[31:24]!==8'h80||commit)$fatal(1,"unstable peripheral write");
            tick;
        end
        dev_ready=1;tick;dev_ready=0;
        while(!dev_valid)tick;
        if(dev_write || pc!==96)$fatal(1,"peripheral read");
        repeat(3)tick;dev_ready=1;tick;dev_ready=0;
        while(running)tick;
        if(pc!==108||reason!==0||halted||outs!=1||presented!=1||transfers!=3||irqs!=1)
            $fatal(1,"retire, IRQ, MMIO or SHOW");
        if(dut.core.regs[3]!==32'hffffff80 || dut.core.regs[4]!==32'hffffff80 ||
           dut.core.regs[5]!==32'hffffff80 || dut.core.regs[6]!==32'hff013fbc ||
           dut.core.regs[7]!==32'h0100bfbf || dut.core.regs[8]!==1 ||
           dut.core.regs[9]!==32'hcafe || dut.core.regs[10]!==32'hffffffc1 ||
           dut.core.regs[11]!==32'hffffffca || dut.core.regs[14]!==1 ||
           dut.core.regs[15]!==84 || dut.epc!==76)$fatal(1,"architectural state");
        // SHOW pauses but does not hand the active image back to the host.
        publish(2);next_frame;while(running)tick;
        if(!halted || dut.retired!==33)$fatal(1,"final HLT %d",dut.retired);
        publish(0);launch;
        if(local_word(4095)!==0 || dut.core.regs[6]!==0)$fatal(1,"SRAM scrub");
        next_frame;while(running)tick;
        if(!halted||dut.retired!==1)$fatal(1,"replacement");
        $display("PASS B32 hardware AXI, split AW/W, backpressure, wait states, DOT8, MULH/U, DIV, SRAM, timer IRQ, SHOW and publication");
        header(2);send(32'h2b100009);send(32'h44100002);publish(0);launch;next_frame;
        while(running)tick;
        if(reason!==4 || pc!==4 || dut.core.regs[1]!==9 || dut.retired!==1)$fatal(1,"precise alignment");
        header(2);send(32'h2a105000);send(32'h44210000);publish(0);launch;next_frame;
        while(running)tick;
        if(reason!==8 || pc!==4 || dut.core.regs[2]!==0 || dut.retired!==1)$fatal(1,"peripheral timeout");
        header(32'hfffc4000);
        for(i=0;i<16383;i=i+1)send(32'h03000000);
        send(32'h01000000);publish(0);launch;next_frame;
        while(running)tick;
        if(!halted||pc!==65532||dut.retired!==1||reason!==0)$fatal(1,"full bank");
        $display("PASS B32 precise alignment/bus faults and entry at 0xfffc after a 16,384-word AXI upload");
        $finish;
    end
    initial begin
        repeat($test$plusargs("cross")?600000:150000)tick;
        $fatal(1,"B32 timeout pc=%h fault=%d",pc,reason);
    end
endmodule
