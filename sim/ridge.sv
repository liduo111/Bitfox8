// Exercise the assembled games through the CPU bus, without forcing RAM or PC.
// One pulse per logical frame. The top-level test covers display and debounce.
module ridge;
    reg clk=0,reset=1,fire=0;
    reg [5:0] keys=0,buttons=0;
    wire [2:0] cart,cursor;
    wire running,ready,paused,auto_mode,show;
    bf_soc dut(.clk(clk),.reset(reset),.fire(fire),.buttons(buttons),.pressed(keys),
      .cart(cart),.cursor(cursor),.running(running),.ready(ready),.paused(paused),
      .auto_mode(auto_mode),.show(show),
      .s_axi_awvalid(1'b0),.s_axi_wvalid(1'b0),.s_axi_arvalid(1'b0),
      .s_axi_bready(1'b0),.s_axi_rready(1'b0),.s_axi_awaddr(32'd0),.s_axi_araddr(32'd0),
      .s_axi_awprot(3'd0),.s_axi_arprot(3'd0),.s_axi_wdata(32'd0),.s_axi_wstrb(4'd0),
      .dev_present(1'b0),.dev_ready(1'b0),.dev_error(1'b0),.dev_rdata(32'd0),.v6_cycles(32'd0),.v6_writes(32'd0),.video_status(32'd0));
    always #1 clk=~clk;
    integer cycles,shots=0;
    always @(posedge clk) if(show)shots=shots+1;
    task step(input [5:0] edge_key,input [5:0] level);
        begin
            keys=edge_key;buttons=level;fire=1;
            @(negedge clk);fire=0;keys=0;buttons=0;cycles=0;
            while(running || !ready)begin
                @(negedge clk);cycles=cycles+1;
                if(cycles>16384)$fatal(1,"bank %d did not SHOW",cart);
            end
        end
    endtask
    integer n,prev,collisions=0;
    reg [7:0] prev_rank;
    reg [31:0] stimulus[0:474];
    reg [5:0] demand,held;
    task launch;
        begin
            step(4,0);
            if(cart!==6||dut.mem[8'hf7]!==6||dut.mem[13]!==3||dut.mem[14]!==0||!auto_mode)
                $fatal(1,"race did not launch");
        end
    endtask
    initial begin
        repeat(3)@(negedge clk);
        reset=0;
        while(!ready)@(negedge clk);
        step(0,0);step(1,0);step(1,0);
        if(cart!==3||cursor!==5)$fatal(1,"sixth cartridge");
        launch();
        prev=shots;
        step(4,0);step(0,0);
        if(!paused||shots!==prev)$fatal(1,"pause");
        step(4,0);
        prev_rank=0;
        for(n=0;n<1238&&dut.mem[14]==0;n=n+1)begin
            step(0,0);
            if(dut.mem[5]!=prev_rank)begin
                if(dut.mem[5]!=prev_rank+1)$fatal(1,"invalid overtake");
                prev_rank=dut.mem[5];
                $display("pass %0d after %0d updates, player=%0d next=%0d hp=%0d fuel=%0d",prev_rank,n+3,dut.mem[2],dut.mem[4],dut.mem[13],dut.mem[10]);
            end
            if(dut.mem[6]==23)collisions=collisions+1;
            if(dut.mem[2]<74||dut.mem[2]>182||dut.mem[10]>48||dut.mem[7]<3||dut.mem[7]>10)
                $fatal(1,"state bounds");
        end
        if(dut.mem[14]!==1||prev_rank!==8||collisions!=0)$fatal(1,"automatic finish");
        prev=shots;
        step(0,0);step(1,1);
        if(shots!==prev)$fatal(1,"finish freeze");
        launch();
        step(16,16);
        if(auto_mode||dut.mem[11]!=1||dut.mem[7]!=7)$fatal(1,"boost takeover");
        step(32,32);
        if(dut.mem[7]!=6||dut.mem[11]!=0)$fatal(1,"braking");
        for(n=0;n<200&&dut.mem[14]==0;n=n+1)step(1,1);
        if(dut.mem[14]!==2||dut.mem[13]!==0)$fatal(1,"guardrail damage");
        $display("guardrail loss after %0d frames",n);
        launch();
        step(16,16);
        // Boost straight into the center-lane rival before the bend.
        for(n=0;n<17&&dut.mem[13]==3;n=n+1)step(0,16);
        if(dut.mem[13]!==2||dut.mem[6]!=23||dut.mem[3]!=72)$fatal(1,"rival impact");
        step(8,0);
        launch();
        step(32,32);
        for(n=0;n<1200&&dut.mem[14]==0;n=n+1)step(0,32);
        if(dut.mem[14]!==2||dut.mem[15]!=40||dut.mem[13]!=3)$fatal(1,"time limit");
        step(8,0);
        if(cart!==3||cursor!==5||!auto_mode)$fatal(1,"return to game library");
        // Independently replay only the button levels from the host INT8
        // driver. Feed no state back to the game except through the pads.
        $readmemh("../experiments/driver/driver.mem",stimulus);
        step(2,0);step(4,0);step(4,0);step(8,0);step(1,0);step(4,0);
        if(cart!==6||auto_mode!==0)$fatal(1,"manual race setup");
        held=0;
        for(n=0;n<475;n=n+1)begin
            demand=stimulus[n][31:26];
            step(demand&~held,demand);held=demand;
            if(auto_mode!==0||cart!==6||
                {dut.mem[13][1:0],dut.mem[5][3:0],dut.mem[7][3:0],dut.mem[2],dut.mem[3]}!==stimulus[n][25:0])
                $fatal(1,"manual race divergence at decision %0d",n+1);
        end
        if(dut.mem[14]!==1||dut.mem[5]!==8||dut.mem[13]!==3)$fatal(1,"manual race did not finish");
        $display("PASS independent CPU replay, 475 manual decisions, all positions, gaps, speeds, ranks and HP");
        $display("PASS bank 06 automatic race, pause, ranking, nitro, brake, rival impact, wall loss, retry, timeout and return");
        $finish;
    end
endmodule
