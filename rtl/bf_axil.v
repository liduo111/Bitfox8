// One initiating adapter and one independently buffered AXI4-Lite slave port.
// AXI uses the system clock. Reset is synchronous and active high internally.
// Requester holds req and payload until done. One command in flight per adapter.
module bf_axil_master(
    input wire clk, reset, req, wr,
    input wire [31:0] address, payload,
    input wire [3:0] lanes,
    output wire done,
    output wire [31:0] result,
    output wire [1:0] status,
    output wire [31:0] awaddr, output wire [2:0] awprot, output wire awvalid,
    output wire [31:0] wdata, output wire [3:0] wstrb, output wire wvalid,
    output wire bready, output wire [31:0] araddr, output wire [2:0] arprot,
    output wire arvalid, output wire rready, input wire awready,
    input wire wready, input wire bvalid, input wire [1:0] bresp,
    input wire arready, input wire rvalid, input wire [31:0] rdata,
    input wire [1:0] rresp
);
    reg sent_aw, sent_w, sent_ar;
    assign awaddr=address;
    assign araddr=address;
    assign awprot=3'b000;
    assign arprot=3'b000;
    assign wdata=payload;
    assign wstrb=lanes;
    assign awvalid=!reset && req && wr && !sent_aw;
    assign wvalid =!reset && req && wr && !sent_w;
    assign arvalid=!reset && req && !wr && !sent_ar;
    assign bready=sent_aw && sent_w;
    assign rready=sent_ar;
    assign done=(bvalid && bready) || (rvalid && rready);
    assign result=rdata;
    assign status=wr ? bresp : rresp;
    always @(posedge clk) begin
        if(reset || done) begin
            sent_aw<=0; sent_w<=0; sent_ar<=0;
        end else begin
            if(awvalid && awready)sent_aw<=1;
            if(wvalid && wready)sent_w<=1;
            if(arvalid && arready)sent_ar<=1;
        end
    end
endmodule

// One pending write (AW and W may arrive in either order) and one read.
// A blocked B or R holds only its own slot. Neither holds the shared target.
module bf_axil_port(
    input wire clk, reset,
    input wire [31:0] awaddr, input wire [2:0] awprot, input wire awvalid,
    input wire [31:0] wdata, input wire [3:0] wstrb, input wire wvalid,
    input wire bready, input wire [31:0] araddr, input wire [2:0] arprot,
    input wire arvalid, input wire rready, output wire awready,
    output wire wready, output wire bvalid, output wire [1:0] bresp,
    output wire arready, output wire rvalid, output wire [31:0] rdata,
    output wire [1:0] rresp,
    output wire pending, write,
    output wire [31:0] address, payload,
    output wire [3:0] lanes, output wire [2:0] prot,
    input wire take, input wire [31:0] result, input wire [1:0] status
);
    reg has_aw,has_w,has_ar,has_b,has_r,prefer_write;
    reg [31:0] wa,wd,ra,rd;
    reg [2:0] wp,rp;
    reg [3:0] ws;
    reg [1:0] bs,rs;
    assign awready=!reset && !has_aw && !has_b;
    assign wready =!reset && !has_w  && !has_b;
    assign arready=!reset && !has_ar && !has_r;
    assign bvalid=has_b;
    assign bresp=bs;
    assign rvalid=has_r;
    assign rresp=rs;
    assign rdata=rd;

    assign pending=(has_aw && has_w) || has_ar;
    assign write=has_aw && has_w && (!has_ar || prefer_write);
    assign address=write ? wa : ra;
    assign prot=write ? wp : rp;
    assign payload=wd;
    assign lanes=write ? ws : 4'd0;
    always @(posedge clk) begin
        if(reset) begin
            has_aw<=0; has_w<=0; has_ar<=0; has_b<=0; has_r<=0; prefer_write<=1;
        end else begin
            if(awvalid && awready)begin has_aw<=1; wa<=awaddr; wp<=awprot; end
            if(wvalid && wready)begin has_w<=1; wd<=wdata; ws<=wstrb; end
            if(arvalid && arready)begin has_ar<=1; ra<=araddr; rp<=arprot; end
            if(bvalid && bready)has_b<=0;
            if(rvalid && rready)has_r<=0;
            // Pin the direction even if the other channel fills while stalled.
            if(pending)prefer_write<=take ? !write : write;
            if(take && write)begin
                has_aw<=0; has_w<=0; has_b<=1; bs<=status;
            end
            if(take && !write)begin
                has_ar<=0; has_r<=1; rs<=status; rd<=result;
            end
        end
    end
endmodule

// Work-conserving round robin. Hold grant through target wait states.
// After a completion the next search begins at the following port.
module bf_rr3(
    input wire clk, reset, input wire [2:0] pending,
    input wire accept, output wire valid, output reg [1:0] owner
);
    reg [1:0] first,held;
    reg locked;
    assign valid=!reset && |pending;
    always @* begin
        if(locked)owner=held;
        else case(first)
            0:owner=pending[0]?0:pending[1]?1:2;
            1:owner=pending[1]?1:pending[2]?2:0;
            default:owner=pending[2]?2:pending[0]?0:1;
        endcase
    end
    always @(posedge clk)begin
        if(reset)begin first<=0; locked<=0; held<=0; end
        else if(valid)begin
            held<=owner;
            locked<=!accept;
            if(accept)first<=owner==2 ? 0 : owner+1'b1;
        end
    end
endmodule
