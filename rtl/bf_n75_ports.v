// Physical P1..P4 retain their DMA roles. Each also carries one fixed
// stripe of an N75 transfer. Keep the winner while blocked and prefer
// the other requester after a grant, independently for every stripe.
// Each client captures its own read grant to qualify the next reply.
module bf_n75_ports(
    input wire clk,reset,
    input wire [3:0] dma_req,input wire [63:0] dma_addr,
    input wire [31:0] dma_be,input wire [255:0] dma_data,output wire [3:0] dma_take,
    input wire [3:0] req,input wire store,input wire [11:0] row,
    input wire [511:0] wdata,output wire [3:0] take,
    output wire [3:0] valid,output wire [7:0] op,output wire [63:0] addr,be,
    output wire [511:0] data,input wire [3:0] accepted
);
    wire [3:0] selected;
    wire [63:0] mask={dma_be[31:16],16'd0,dma_be[15:0],16'd0};
    wire [511:0] din={dma_data[255:128],128'd0,dma_data[127:0],128'd0};
    genvar j;
    generate for(j=0;j<4;j=j+1)begin: stripe
        reg prefer;
        assign selected[j]=req[j] && (!dma_req[j] || prefer);
        assign op[2*j+:2]={1'b0,selected[j] ? store : j[0]};
        assign addr[16*j+:16]=selected[j] ? {row,j[1:0],2'b00} : dma_addr[16*j+:16];
        assign be[16*j+:16]=selected[j] ? 16'hffff : mask[16*j+:16];
        assign data[128*j+:128]=selected[j] ? wdata[128*j+:128] : din[128*j+:128];
        always @(posedge clk)
            if(reset)prefer<=0;
            else if(valid[j])prefer<=selected[j]^accepted[j];
    end endgenerate
    assign valid=req | dma_req;
    assign dma_take=accepted & ~selected;
    assign take=accepted & selected;
endmodule

// Gather four independently granted 16-byte lines. Issue the next row
// without waiting for replies. Earlier fragments cannot be overwritten
// by another master. A short final write never touches the next record.
module bf_n75_bus(
    input wire clk,live,preload,
    input wire read,input wire [11:0] raddr,output wire rfire,
    output reg reply,output wire [511:0] rdata,
    input wire write,input wire [11:0] waddr,input wire [3:0] mask,output wire wfire,
    output wire [3:0] req,output wire store,output wire [11:0] row,
    input wire [3:0] take,input wire [511:0] values,
    output wire stall,output wire [2:0] lines
);
    reg [3:0] got,returning;
    reg held,kind;
    assign store=held ? kind : write && (!read || !preload);
    assign row=store ? waddr : raddr;
    wire active=live && (read || write);
    assign req=active ? ((store ? mask : 4'hf) & ~got) : 4'd0;
    assign stall=|(req & ~take);
    assign lines={2'd0,take[0]}+{2'd0,take[1]}+{2'd0,take[2]}+{2'd0,take[3]};
    assign rfire=active && !store && !stall;
    assign wfire=active && store && !stall;
    always @(posedge clk)begin
        held<=stall;
        kind<=store;
        got<=stall ? got | take : 4'd0;
        returning<=store ? 4'd0 : take;
        reply<=rfire;
    end
    genvar j;
    generate for(j=0;j<4;j=j+1)begin: fragment
        reg [127:0] saved;
        wire [127:0] part=values[j*128+:128];
        always @(posedge clk)if(returning[j] && !reply)saved<=part;
        assign rdata[j*128+:128]=returning[j] ? part : saved;
    end endgenerate
endmodule
