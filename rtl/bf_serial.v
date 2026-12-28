// Optional, board-neutral SDR reference gearbox for phase-locked clocks.
// A board wrapper must present load=1 for exactly one bitclk edge per symbol,
// at a phase where the encoder outputs meet setup/hold. Bit 0 is sent first.
// lanes[0] is blue. The physical differential buffers are board-specific.
module bf_serial(
    input wire bitclk, reset, load,
    input wire [9:0] r,g,b, output reg [3:0] lanes
);
    reg [8:0] sr,sg,sb,sc;
    always @(posedge bitclk)begin
        if(reset)begin sr<=0;sg<=0;sb<=0;sc<=0;lanes<=0;end
        else if(load)begin
            lanes<={1'b1,r[0],g[0],b[0]};
            sr<=r[9:1];sg<=g[9:1];sb<=b[9:1];sc<=9'b000001111;
        end else begin
            lanes<={sc[0],sr[0],sg[0],sb[0]};
            sr<={1'b0,sr[8:1]};sg<={1'b0,sg[8:1]};
            sb<={1'b0,sb[8:1]};sc<={1'b0,sc[8:1]};
        end
    end
endmodule
