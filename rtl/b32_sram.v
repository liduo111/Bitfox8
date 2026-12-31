// 16 KiB private store. One 128-bit synchronous port, shared only with
// CPU-authorized channel 0. CPU word reads keep their one-cycle latency.
// A returning read leaves the memory port free for the next DMA beat.
module b32_sram #(parameter integer CLEAR_LINE=0)(
    input wire clk,reset,clear,input wire [11:0] clear_pos,
    input wire req,wr,early_word,input wire [11:0] address,input wire [3:0] lanes,
    input wire [31:0] wdata,output wire ack,output wire [31:0] rdata,
    input wire dma_req,dma_wr,input wire [9:0] dma_row,input wire [15:0] dma_be,
    input wire [127:0] dma_din,output wire dma_grant,output wire [127:0] dma_dout
);
    reg pending,dma_turn;
    wire cpu=req && !pending && !clear && !reset;
    assign dma_grant=dma_req && !clear && !reset && (!cpu || dma_turn);
    wire serve=cpu && !dma_grant;
    wire [11:0] a=clear ? clear_pos : address;
    wire [15:0] mask=(CLEAR_LINE && clear) ? 16'hffff :
                      {12'd0,clear ? 4'hf : lanes}<<{a[1:0],2'b00};
    wire [15:0] writes=dma_grant ? (dma_wr ? dma_be : 16'd0) :
                       (clear || (serve && wr)) ? mask : 16'd0;
    bf_line_ram #(.ABITS(10)) store(
        .clk(clk),.read((serve && !wr) || (dma_grant && !dma_wr)),
        .row(dma_grant ? dma_row : a[11:2]),.be(reset ? 16'd0 : writes),
        .din(dma_grant ? dma_din : clear ? 128'd0 : {4{wdata}}),.dout(dma_dout)
    );
    // Only a Q8 performance core can forward the registered BRAM output
    // into its writeback stage. All other reads wait for the data here.
    assign ack=req && (pending || (serve && (wr || early_word)));
    assign rdata=address[1:0]==0 ? dma_dout[31:0] : address[1:0]==1 ? dma_dout[63:32] :
                 address[1:0]==2 ? dma_dout[95:64] : dma_dout[127:96];
    always @(posedge clk)begin
        pending<=serve && !wr && !early_word;
        if(reset || clear || dma_grant)dma_turn<=0;
        // A DMA request earns priority by actually losing a collision.
        // A previous uncontended CPU access must not delay a later one.
        else dma_turn<=serve && dma_req;
    end
endmodule
