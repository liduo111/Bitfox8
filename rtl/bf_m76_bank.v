// Eight of these 32 KiB slices make up the same 256 KiB XRAM. No
// replication. A cross-port same-address read/write is never presented
// to the primitive, so simulation needs no vendor collision mode.
module bf_m76_ram(
    input wire clk,rd,input wire [10:0] ra,wa,input wire [15:0] be,
    input wire [127:0] data,output wire [127:0] q
);
    genvar i;
    generate for(i=0;i<4;i=i+1)begin: lane
        (* ram_style="block" *) reg [31:0] words[0:2047];
        reg [31:0] value;
        always @(posedge clk)begin
            if(rd)value<=words[ra];
            if(be[4*i])words[wa][7:0]<=data[32*i+:8];
            if(be[4*i+1])words[wa][15:8]<=data[32*i+8+:8];
            if(be[4*i+2])words[wa][23:16]<=data[32*i+16+:8];
            if(be[4*i+3])words[wa][31:24]<=data[32*i+24+:8];
        end
        assign q[32*i+:32]=value;
    end endgenerate
endmodule

// Nine stream clients each get a slot. The shared scalar gateway serves
// up to four cores and has three distributed slots. Skip all idle slots
// in the same clock. A multicast does not consume secondary turns.
module bf_m76_pick(
    input wire clk,reset,advance,input wire [9:0] request,output wire [9:0] one
);
    wire [11:0] win;
    wire [11:0] slots={request[9],request[6],request[5:4],
                       request[8],request[6],request[3:2],
                       request[7],request[6],request[1:0]};
    bf_m76_rr #(.N(12)) wheel(clk,reset,advance,slots,win);
    assign one={win[11],win[7],win[3],win[10]|win[6]|win[2],win[9:8],win[5:4],win[1:0]};
endmodule

// Two independent round robins. Alternate the contested direction only
// on same-row collisions. ADD/SWAP linearize at read acceptance. Their
// writeback reserves the next write slot, never another bank. A normal
// read of an unrelated line can still proceed during writeback.
module bf_m76_bank #(localparam integer N=10,A=7)(
    input wire clk,reset,input wire [N-1:0] rd,wr,
    input wire [11*N-1:0] ra,wa,input wire [N*16-1:0] be,input wire [N*128-1:0] data,
    input wire [A*2-1:0] op,field,input wire [A*32-1:0] operand,
    output wire [N-1:0] rtake,wtake,output wire [127:0] q,
    output wire reading,writing,output reg locked,output wire merged,
    output wire invalidate,rmw,output wire [10:0] victim,modified
);
    wire [N-1:0] r,w;
    wire [10:0] row,dest;
    wire [1:0] kind,lane;
    wire [31:0] increment;
    wire [15:0] enables;
    wire [127:0] payload;
    bf_m76_pick readers(clk,reset,reading,rd,r);
    bf_m76_pick writers(clk,reset,writing,wr,w);
    bf_m76_select #(.N(N),.W(11)) read_row(r,ra,row),write_row(w,wa,dest);
    bf_m76_select #(.N(A),.W(2)) action(r[A-1:0],op,kind),subword(r[A-1:0],field,lane);
    bf_m76_select #(.N(A),.W(32)) argument(r[A-1:0],operand,increment);
    bf_m76_select #(.N(N),.W(16)) strobes(w,be,enables);
    bf_m76_select #(.N(N)) source(w,data,payload);

    reg [10:0] pending;
    reg [1:0] offset;
    reg [31:0] arg;
    reg exchange,prefer_write;
    wire atomic=kind[1];
    wire collision=!locked && (|rd) && (|wr) && row==dest;
    assign reading=!reset && (|rd) && !(collision && prefer_write) &&
                   !(locked && (atomic || row==pending));
    assign writing=!reset && (|wr) && !locked && !(collision && !prefer_write);
    assign wtake=writing ? w : 0;
    wire [N-1:0] extra;
    genvar j;
    generate for(j=0;j<N;j=j+1)begin: fanout
        wire ordinary;
        if(j<A)assign ordinary=!op[j*2+1];
        else assign ordinary=1'b1;
        assign extra[j]=!atomic && ordinary && !r[j] && rd[j] && ra[11*j+:11]==row;
    end endgenerate
    assign rtake=reading ? r | extra : 0;
    assign merged=reading && |extra;

    wire [31:0] old=offset==0 ? q[31:0] : offset==1 ? q[63:32] :
                    offset==2 ? q[95:64] : q[127:96];
    wire [31:0] updated=exchange ? arg : old+arg;
    wire [15:0] mask=16'h000f<<{offset,2'b00};
    bf_m76_ram storage(
        .clk(clk),.rd(reading),.ra(row),.wa(locked ? pending : dest),
        .be(reset ? 16'd0 : locked ? mask : writing ? enables : 16'd0),
        .data(locked ? {4{updated}} : payload),.q(q)
    );
    // A granted atomic and an unrelated write may coexist. Snoop the
    // regular write here. A second snoop for the atomic is exposed below.
    assign invalidate=writing && |enables;
    assign victim=dest;
    assign rmw=reading && atomic;
    assign modified=row;
    always @(posedge clk)begin
        if(reset)begin locked<=0;prefer_write<=0;end
        else begin
            if(collision)prefer_write<=!prefer_write;
            locked<=reading && atomic;
            if(reading && atomic)begin
                pending<=row;offset<=lane;arg<=increment;exchange<=kind[0];
            end
        end
    end
endmodule
