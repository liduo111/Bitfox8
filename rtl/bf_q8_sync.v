// All selected cores must reach an identically tagged barrier. A stopped
// peer or a mismatched tag is a team error. IPIs are sticky doorbells,
// separate from timer and device interrupts. Delivery wins over consumption.
module bf_q8_sync(
    input wire clk,reset,input wire [3:0] team,arrived,stopped,consume,
    input wire [63:0] tags,input wire [15:0] send,
    output reg [3:0] pending,output wire release_bar,broken
);
    wire [3:0] posts=send[3:0]|send[7:4]|send[11:8]|send[15:12];
    always @(posedge clk)
        if(reset)pending<=0;
        else pending<=((pending & ~consume) | posts) & team;
    // Contiguous team always includes hart zero.
    wire same=(!team[1] || tags[31:16]==tags[15:0]) &&
              (!team[2] || tags[47:32]==tags[15:0]) &&
              (!team[3] || tags[63:48]==tags[15:0]);
    wire all=team!=0 && (arrived & team)==team;
    assign broken=(|(arrived & team) && |(stopped & team)) || (all && !same);
    assign release_bar=all && same && !broken;
endmodule
