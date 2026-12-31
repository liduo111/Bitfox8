// Walk an immutable rectangle twice, once for AXI addresses and once
// for the data stream. Both walkers start together and advance only on
// their own handshakes. No WVALID dependency on AWREADY.
module bf_m76_walk #(parameter integer HEADER=0)(
    input wire clk,reset,start,advance,
    input wire [25:0] first,step,input wire [11:0] local_base,local_step,
    input wire [12:0] width,rows,input wire [11:0] cut,jump,
    output reg [25:0] address,output reg [11:0] line,output reg active,
    output wire [6:0] size,output wire end_row,end_burst,final_beat
);
    // A packed matrix stream can visit [0,cut), [jump,width), then
    // [cut,jump). Each nonempty segment ends its own AXI burst and
    // retains its original DDR and SRAM addresses. Zero cut is linear.
    reg [1:0] segment;
    reg [25:0] remote_base;
    reg [11:0] base;
    reg [12:0] left,height;
    wire [6:0] boundary=7'd64-{1'b0,address[5:0]};
    assign size=left<{6'd0,boundary} ? left[6:0] : boundary;
    wire [12:0] amount=HEADER!=0 ? {6'd0,size} : 13'd1;
    assign end_row=left==amount;
    assign end_burst=end_row || address[5:0]==63;
    assign final_beat=end_row && height==1 && segment==0;
    always @(posedge clk)begin
        if(reset)active<=0;
        else if(start)begin
            active<=1;address<=first;remote_base<=first;
            line<=local_base;base<=local_base;height<=rows;
            left<=|cut ? {1'b0,cut} : width;
            segment<=|cut ? 2'd1 : 2'd0;
        end else if(advance)begin
            if(end_row && segment==1)begin
                segment<=2;address<=first+{14'd0,jump};line<=jump;
                left<=width-{1'b0,jump};
            end else if(end_row && segment==2)begin
                segment<=0;address<=first+{14'd0,cut};line<=cut;
                left<={1'b0,jump}-{1'b0,cut};
            end else if(end_row)begin
                if(final_beat)active<=0;
                height<=height-1'b1;left<=width;
                remote_base<=remote_base+step;address<=remote_base+step;
                base<=base+local_step;line<=base+local_step;
            end else begin
                address<=address+{13'd0,amount};left<=left-amount;line<=line+amount[11:0];
            end
        end
    end
endmodule

// For a store, assemble one 512-bit beat from independently acknowledged
// SRAM reads. A completed row reserves a FIFO credit before replies arrive.
// In steady state the next row issues while this one returns.
module bf_m76_fetch #(parameter integer L=4)(
    input wire clk,reset,valid,last,input wire [16*L-1:0] keep,
    input wire [L-1:0] needed,output wire [L-1:0] rd,input wire [L-1:0] grant,
    input wire [128*L-1:0] value,output wire fire,
    output wire send,input wire ready,output wire [128*L-1:0] data,
    output wire [16*L-1:0] strobe,output wire wlast
);
    reg [L-1:0] got,returning;
    reg assembled,boundary;
    reg [16*L-1:0] mask;
    wire [2:0] level;
    wire room=level+{2'd0,assembled}<4;
    assign rd=valid && room ? needed & ~got : {L{1'b0}};
    assign fire=valid && room && !(|(rd & ~grant));
    wire [128*L-1:0] gathered;
    genvar i;
    generate for(i=0;i<L;i=i+1)begin: lane
        reg [127:0] saved;
        always @(posedge clk)if(returning[i] && !assembled)saved<=value[128*i+:128];
        assign gathered[128*i+:128]=returning[i] ? value[128*i+:128] : saved;
    end endgenerate
    always @(posedge clk)begin
        if(reset)begin got<=0;returning<=0;assembled<=0;end
        else begin
            returning<=grant;
            assembled<=fire;
            if(fire)begin boundary<=last;mask<=keep;end
            got<=fire ? 0 : got | grant;
        end
    end
    assign send=level!=0;
    bf_fifo4 #(.WIDTH(144*L+1)) fifo(
        .clk(clk),.reset(reset),.push(assembled),.pop(send && ready),
        .din({boundary,mask,gathered}),.front({wlast,strobe,data}),.level(level)
    );
endmodule
