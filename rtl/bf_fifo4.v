// Short distributed FIFO. Reserve a slot before push. No empty bypass.
// Popping the last entry while pushing keeps one valid.
module bf_fifo4 #(parameter integer WIDTH=128)(
    input wire clk,reset,push,pop,
    input wire [WIDTH-1:0] din,output wire [WIDTH-1:0] front,
    output reg [2:0] level
);
    (* ram_style="distributed" *) reg [WIDTH-1:0] entries[0:3];
    reg [1:0] head,tail;
    assign front=entries[head];
    always @(posedge clk)begin
        if(reset)begin head<=0;tail<=0;level<=0;end
        else begin
            if(push)begin
                entries[tail]<=din;
                tail<=tail+2'd1;
            end
            if(pop)head<=head+2'd1;
            if(push!=pop)level<=push ? level+3'd1 : level-3'd1;
        end
    end
endmodule
