// Exercise the assembled games through the CPU bus, without forcing RAM or PC.
// One pulse per logical frame. The top-level test covers display and debounce.
module gameplay;
    reg clk=0,reset=1,fire=0;
    reg [3:0] keys=0,buttons=0;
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
    task step(input [3:0] edge_key,input [3:0] level);
        begin
            keys=edge_key;buttons=level;fire=1;
            @(negedge clk);fire=0;keys=0;buttons=0;cycles=0;
            while(running || !ready)begin
                @(negedge clk);cycles=cycles+1;
                if(cycles>16384)$fatal(1,"bank %d did not SHOW",cart);
            end
        end
    endtask
    integer i,n,prev,bank;
    initial begin
        repeat(3)@(negedge clk);
        reset=0;
        while(!ready)@(negedge clk);
        step(0,0);
        step(1,0);
        if(cursor!==5)$fatal(1,"menu reverse wrap");
        step(2,0);
        for(i=0;i<5;i=i+1)begin
            bank=i>=3?i+1:i;
            if(cursor!==i||cart!==3)$fatal(1,"menu cursor");
            step(4,0);
            if(cart!==bank||!auto_mode)$fatal(1,"bank launch");
            prev=shots;
            step(4,0);step(0,0);
            if(!paused||shots!=prev)$fatal(1,"pause");
            step(4,0);
            for(n=0;n<2200&&dut.mem[14]==0;n=n+1)step(0,0);
            $display("bank %0d demo (+%0d steps) result %0d",bank,n,dut.mem[14]);
            if(dut.mem[14]!==1)$fatal(1,"demo should win");
            case(bank)
                1:if(dut.mem[6]!==3)$fatal(1,"rally score");
                2:if(dut.mem[12]!==5)$fatal(1,"lock count");
                default:if(dut.mem[5]!==12)$fatal(1,"goal score");
            endcase
            prev=shots;
            step(0,0);step(2,2);
            if(shots!=prev)$fatal(1,"result not held");
            step(4,0);
            if(cart!==bank||dut.mem[14]!==0||paused||!auto_mode)$fatal(1,"retry");
            step(1,1);
            if(auto_mode)$fatal(1,"manual takeover");
            for(n=0;n<1800&&dut.mem[14]==0;n=n+1)step(0,1);
            $display("bank %0d held key %0d frames result %0d",bank,n,dut.mem[14]);
            if(dut.mem[14]!==2)$fatal(1,"held key should lose");
            if(bank==1 ? (dut.mem[7]!==3) : (dut.mem[13]!==0))$fatal(1,"loss condition");
            step(8,0);
            if(cursor!==i||cart!==3)$fatal(1,"return from results");
            step(2,0);
        end
        $display("PASS five CPU games, wins, freeze, retry, manual losses, pause and B return");
        $finish;
    end
endmodule
