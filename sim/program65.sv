// A real AXI host uploads two independent images, including a full 8 KiB
// image. Test only transaction results and architectural state. No force,
// memory backdoor, ROM replacement or preloading of the downloadable slots.
`include "ridge65.vh"
module program65;
    localparam [31:0] P=32'h40004000;
    reg [5:0] keys=0;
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
        .clk(clk),.reset(reset),.fire(fire),.buttons(6'd0),.pressed(keys),.pc(pc),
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

    integer i,t,retire_count=0;
    always @(posedge clk) if(commit && dut.extended)retire_count=retire_count+1;
    task boot;
        begin
            reset=1;repeat(3)tick;reset=0;
            while(!ready)tick;
        end
    endtask
    task step(input [5:0] key);
        begin
            keys=key;fire=1;tick;fire=0;keys=0;t=0;
            while(dut.running || !ready)begin tick;t=t+1;if(t>1500)$fatal(1,"timeout %h",pc);end
        end
    endtask
    reg [15:0] check;
    // Bit-serial reference, independently ordered from the parallel network.
    task feed(input [15:0] v);
        integer n;
        reg gate;
        begin
            for(n=15;n>=0;n=n-1)begin
                gate=check[15]^v[n];check=check*2;
                if(gate)check=check^16'h1021;
            end
        end
    endtask
    task header(input [31:0] h);
        begin
            check=16'hffff;feed(h[31:16]);feed(h[15:0]);
            wr(P+4,h,15,0);
        end
    endtask
    task send(input [15:0] pos,word);
        begin wr(P+8,{pos,word},15,0);feed(word);end
    endtask
    task publish(input [1:0] resp);
        begin wr(P+12,{16'hb165,check},15,resp);end
    endtask
    task start;
        begin wr(P+20,2,15,0);step(0);end
    endtask
    task second_image(input [15:0] instruction);
        begin header(32'h0000c001);send(0,instruction);publish(0);start();end
    endtask
    // Snapshot only the documented game state. The two compilers are
    // free to allocate different private scratch variables beyond $12.
    reg [7:0] reference[0:475][0:18];
    reg [15:0] cartridge[0:(1<<`BF_RIDGE_BITS)-1];
    task race(input integer mode);
        integer j,k,ins,cycles,waits;
        begin
            wr(P+20,2,15,0);
            ins=0;cycles=0;waits=0;
            for(j=0;j<476;j=j+1)begin
                step(0);
                if(cpu_fault!==0 || dut.cart!==6 || dut.program_mode!==mode[1:0] ||
                   dut.extended!==(mode!=0) || dut.mem[14]!=={7'd0,j==475})
                    $fatal(1,"race mode %0d update %0d pc %h",mode,j+1,pc);
                for(k=0;k<19;k=k+1)begin
                    if(mode==0)reference[j][k]=dut.mem[k];
                    else if(dut.mem[k]!==reference[j][k])
                        $fatal(1,"game state frame %0d slot %0d %h vs %h",j+1,k,dut.mem[k],reference[j][k]);
                end
                ins=ins+dut.retired;
                cycles=cycles+dut.exec_clocks;
                waits=waits+dut.wait_clocks;
            end
            if(dut.mem[5]!==8 || dut.mem[13]!==3 || cycles!=ins+waits ||
                (mode==0 && (ins!=46802 || cycles!=86830)) ||
                (mode!=0 && (ins>=46802 || cycles>=50000)))
                $fatal(1,"unexpected result or CPU regression %d %d %d",ins,cycles,waits);
            $display("PASS race mode=%0d updates=476 instructions=%0d clocks=%0d waits=%0d",mode,ins,cycles,waits);
        end
    endtask
    reg [15:0] word;
    initial begin
        boot();
        rd(P+28,32'h00101000,0);
        rd(P+16,0,0);
        wr(P+16,2,15,2);
        wr(P+4,0,15,2);wr(P+4,4097,15,2);wr(P+4,32'h6003,15,2);
        wr(P+4,32'he001,15,2);wr(P+4,32'h10001,15,2);wr(P+4,32'h10000001,15,2);
        wr(P+4,2,7,2);wr(P+8,32'h100,15,2);wr(P+32,0,15,2);
        rd(P+48,0,2);rd(P+1,0,2);
        header(32'hc006);
        send(0,16'h620a);
        wr(P+8,32'h00020105,15,2);wr(P+8,32'h00010105,3,2);
        rd(P+8,1,0);rd(P+12,{16'd0,check},0);publish(2);
        send(1,16'h0105);send(2,16'h5202);send(3,16'h3000);
        send(4,16'h0103);send(5,16'h03f3);
        wr(P+8,32'h60000,15,2);
        wr(P+12,{16'hb165,check}^1,15,2);
        rd(P+20,0,0);
        // Skew clocks and hold BREADY low for a successful commit.
        put_w({16'hb165,check},15);repeat(3)tick;put_aw(P+12);get_b(0,5);
        rd(P+20,1,0);rd(P+16,32'hc006,0);
        wr(P+20,2,15,0);wr(P+16,0,15,2);step(0);
        if(cpu_fault || dut.cart!=6 || !dut.extended || dut.mem[2]!==15 || pc!=4)
            $fatal(1,"first run, ram=%d pc=%h",dut.mem[2],pc);
        rd(P+32,4,0);rd(P+36,6,0);rd(P+40,2,0);rd(P+44,2,0);
        if(retire_count!=4)$fatal(1,"double retirement");
        wr(P+16,0,15,2);header(32'hc001);send(0,16'h3100);publish(2);
        step(8);if(dut.cart!=3)$fatal(1,"return from program");
        wr(P+20,1,15,0);publish(2);
        header(32'hc003);send(0,16'hfffe);publish(2);
        wr(P+4,32'hd001,15,2);
        rd(P+20,1,0);rd(P+16,32'hc006,0);
        start();
        if(dut.mem[2]!==15 || cpu_fault)$fatal(1,"failed stream broke active image");
        step(8);
        $display("PASS atomic load, protected slots, bad length, entry, target, order, strobe, CRC, early commit, replay");
        // Enter at 0xfe and branch to 0xffe. A subroutine straddles
        // 0x0ff..0x100. It executes ordered writes and a read during stalls.
        header(32'h00fed000);
        for(i=0;i<4096;i=i+1)begin
            case(i)
                254:word=16'h8ffe;
                255:word=16'h01ab;
                256:word=16'h0321;
                257:word=16'h0221;
                258:word=16'h1aab;
                259:word=16'ha106;
                260:word=16'h4122;
                261:word=16'h3200;
                262:word=16'h3300;
                4094:word=16'hd0ff;
                4095:word=16'h3100;
                default:word=16'h3300;
            endcase
            send(i[15:0],word);
        end
        rd(P+8,4096,0);rd(P+12,{16'd0,check},0);publish(0);
        rd(P+16,32'h00fed000,0);rd(P+20,2,0);
        wr(P+16,0,15,0);wr(P+16,2,15,0);start();
        if(cpu_fault || !dut.halted || pc!=4095 || dut.stack_depth!=0 ||
           dut.mem[33]!==171 || dut.mem[34]!==171 || dut.retired!=9 || dut.wait_clocks!=4)
            $fatal(1,"4K load, HLT/stall/call %h %d %d",pc,dut.retired,dut.wait_clocks);
        step(8);if(dut.cart!=3)$fatal(1,"B at halt");
        $display("PASS 4096 words, nonzero entry, cross-page CALL/RET, ordered bus stalls, final-word HLT and B return");
        second_image(16'h3200);
        if(!cpu_fault || dut.fault_code!=5 || pc!=0 || dut.retired!=0)$fatal(1,"RET trap");
        rd(P+24,32'h50600000,0);
        boot();rd(P+20,0,0);wr(P+16,2,15,2);
        second_image(16'h8003);
        if(!cpu_fault || dut.fault_code!=1 || pc!=3 || dut.retired!=1)$fatal(1,"invalid PC");
        boot();second_image(16'h41f3);
        if(!cpu_fault || dut.fault_code!=3 || dut.cart!=6 || dut.retired!=0)$fatal(1,"fast alias");
        boot();header(32'hc003);send(0,16'h0140);send(1,16'h03fb);send(2,16'h02fc);publish(0);
        // 40000000 is private and cannot be read via DATA0.
        start();if(!cpu_fault || dut.fault_code!=8 || pc!=2)$fatal(1,"indirect protection");
        boot();header(32'hc005);send(0,16'h0140);send(1,16'h03fb);send(2,16'h03f9);
        send(3,16'h02fc);send(4,16'h3100);publish(0);start();
        if(!cpu_fault || dut.fault_code!=8 || pc!=3)$fatal(1,"CPU reached HOST-only loader");
        rd(P+20,1,0);
        $display("PASS instruction and bus traps, precise PC, reset invalidation, HOST-only authorization");
        boot();
        if(dut.program_mode!==1)$fatal(1,"compiled program must be the reset default");
        wr(P+16,0,15,0);race(0);
        boot();race(1);
        // Transfer the complete compiled payload with the previous game
        // still selected. Only COMMIT waits for a return to the menu.
        $readmemh("ridge65.mem",cartridge);
        header(32'h0000c000 | {19'd0,`BF_RIDGE_WORDS});
        for(i=0;i<`BF_RIDGE_WORDS;i=i+1)send(i[15:0],cartridge[i]);
        publish(2);step(8);
        if(dut.cart!==3)$fatal(1,"cannot return from built-in Fox");
        publish(0);race(2);
        $display("PASS 27132 observed state bytes across classic, compiled boot ROM and AXI-loaded Fox");
        $finish;
    end
endmodule
