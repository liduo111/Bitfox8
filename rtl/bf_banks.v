// Four 64 KiB banks, eight independent requesters. Each beat addresses
// one 16-byte line. Word[3:2] selects the bank. Word[1:0] selects the
// atomic subword. The rotating mask is local to each bank.
module bf_bank #(parameter [1:0] BANK=0)(
    input wire clk,reset,
    input wire [7:0] valid,input wire [15:0] op,
    input wire [127:0] word_addr, input wire [127:0] be,
    input wire [1023:0] din,
    output wire [7:0] grant,output reg [7:0] reply,
    output wire [127:0] data,output reg locked
);
    // A one-hot winner. Rotate only on acceptance. A read/modify/write
    // owns this bank for one extra edge, leaving all other banks free.
    reg [7:0] mask;
    wire [7:0] requests;
    genvar i;
    generate for(i=0;i<8;i=i+1)begin: decode
        assign requests[i]=valid[i] && word_addr[16*i+2+:2]==BANK;
    end endgenerate
    wire [7:0] priority_set=|(requests & mask) ? (requests & mask) : requests;
    assign grant=(reset || locked) ? 8'd0 : priority_set & (~priority_set + 8'd1);
    wire take=|grant;
    reg [1:0] kind;
    reg [15:0] a,strb;
    reg [127:0] payload;
    integer j;
    always @* begin
        kind=0;a=0;strb=0;payload=0;
        for(j=0;j<8;j=j+1)if(grant[j])begin
            kind=op[2*j+:2];a=word_addr[16*j+:16];strb=be[16*j+:16];
            payload=din[128*j+:128];
        end
    end
    reg [11:0] row;
    reg [1:0] field;
    reg [31:0] operand;
    reg exchange;
    wire [31:0] old=field==0 ? data[31:0] : field==1 ? data[63:32] :
                    field==2 ? data[95:64] : data[127:96];
    wire [31:0] updated=exchange ? operand : old+operand;
    wire [15:0] atomic_mask=16'h000f<<{field,2'b00};
    wire store=kind==1;
    bf_line_ram ram(
        .clk(clk),.read(take && !store),.row(locked ? row : a[15:4]),
        .be(reset ? 16'd0 : locked ? atomic_mask : store ? strb : 16'd0),
        .din(locked ? {4{updated}} : payload),.dout(data)
    );
    always @(posedge clk)begin
        if(reset)begin mask<=8'hff;reply<=0;locked<=0;end
        else begin
            if(take)mask<=~(grant | (grant-8'd1));
            reply<=store ? 8'd0 : grant;
            locked<=take && kind[1];
            if(take && kind[1])begin
                row<=a[15:4];field<=a[1:0];operand<=payload[31:0];exchange<=kind[0];
            end
        end
    end
endmodule

// All read data returns one cycle after acceptance, including the old
// line for atomic ADD (2) or SWAP (3). Writers (1) complete at the grant.
// Requesters reserve response space before presenting a read.
module bf_banks(
    input wire clk,reset,
    input wire [7:0] valid,input wire [15:0] op,
    input wire [127:0] word_addr,be,input wire [1023:0] din,
    output wire [7:0] grant,reply,output wire [1023:0] dout,
    output wire [3:0] used,locked
);
    wire [7:0] win[0:3],ret[0:3];
    wire [127:0] q[0:3];
    genvar i;
    generate for(i=0;i<4;i=i+1)begin: bank
        bf_bank #(.BANK(i)) stripe(
            .clk(clk),.reset(reset),.valid(valid),.op(op),
            .word_addr(word_addr),.be(be),.din(din),
            .grant(win[i]),.reply(ret[i]),.data(q[i]),.locked(locked[i])
        );
        assign used[i]=|win[i];
    end endgenerate
    assign grant=win[0]|win[1]|win[2]|win[3];
    assign reply=ret[0]|ret[1]|ret[2]|ret[3];
    generate for(i=0;i<8;i=i+1)begin: response
        assign dout[128*i+:128]=ret[0][i] ? q[0] : ret[1][i] ? q[1] :
                               ret[2][i] ? q[2] : q[3];
    end endgenerate
endmodule
