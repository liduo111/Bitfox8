// 128-bit AXI4 data target profile. One open INCR burst in each
// direction. DUPLEX separates read and write grants. Registered FIFOs
// isolate all AXI input/output paths, even under independent stalls.
`include "bf_map.vh"
module bf_axi128 #(parameter integer DUPLEX=0)(
    output wire put,output wire [13:0] put_line,input wire put_grant,
    input wire clk,reset,
    input wire [3:0] awid, input wire [31:0] awaddr, input wire [7:0] awlen, input wire [2:0] awsize,
    input wire [1:0] awburst, input wire awlock, input wire awvalid, output wire awready,
    input wire [127:0] wdata, input wire [15:0] wstrb, input wire wlast, input wire wvalid,
    output wire wready, output wire [3:0] bid, output wire [1:0] bresp, output wire bvalid,
    input wire bready, input wire [3:0] arid, input wire [31:0] araddr, input wire [7:0] arlen,
    input wire [2:0] arsize, input wire [1:0] arburst, input wire arlock, input wire arvalid,
    output wire arready, output wire [3:0] rid, output wire [127:0] rdata, output wire [1:0] rresp,
    output wire rlast, output wire rvalid, input wire rready,
    output wire req,wr,output wire [13:0] line,
    output wire [127:0] din,output wire [15:0] be,
    input wire grant,input wire [127:0] dout
);
    function [1:0] response;
        input [31:0] base;
        input [7:0] len;
        input [2:0] size;
        input [1:0] burst;
        input lock;
        begin
            if((base & `BF_XMASK)!=`BF_XRAM)response=3;
            else if(|base[3:0] || size!=4 || burst!=1 || lock ||
                    {1'b0,base[11:4]}+{1'b0,len}>=9'd256)response=2;
            else response=0;
        end
    endfunction
    reg reading,issue,writing,respond;
    reg [7:0] rleft,wleft;
    reg [13:0] ra,wa;
    reg [3:0] read_id,write_id;
    reg [1:0] read_error,write_error;
    reg returning,return_last,prefer_write;
    wire [2:0] nr,nw;
    wire last;
    wire pop_w;
    bf_fifo4 #(.WIDTH(145)) writes(
        .clk(clk),.reset(reset),.push(wvalid && wready),.pop(pop_w),
        .din({wlast,wstrb,wdata}),.front({last,be,din}),.level(nw)
    );
    bf_fifo4 #(.WIDTH(129)) reads(
        .clk(clk),.reset(reset),.push(returning),.pop(rvalid && rready),
        .din({return_last,read_error==0 ? dout : 128'd0}),.front({rlast,rdata}),.level(nr)
    );
    assign arready=!reset && !reading;
    assign awready=!reset && !writing && !respond;
    assign wready=!reset && nw<4;
    assign rid=read_id;
    assign rvalid=nr!=0;
    assign rresp=read_error;
    assign bid=write_id;
    assign bvalid=respond;
    assign bresp=write_error;
    // Invalid headers still consume/return exactly LEN+1 beats. Use AWLEN
    // as the framing authority on malformed WLAST. Never undo prior writes.
    wire want_r=issue && nr+{2'd0,returning}<4;
    wire want_w=writing && nw!=0;
    wire framing=last!=(wleft==0);
    wire do_r=want_r && read_error==0;
    wire do_w=want_w && write_error==0 && !framing;
    assign put=DUPLEX!=0 && !reset && do_w;
    assign put_line=wa;
    assign req=!reset && (do_r || (DUPLEX==0 && do_w));
    assign wr=DUPLEX==0 && do_w && (!do_r || prefer_write);
    assign line=wr ? wa : ra;
    wire send_r=want_r && (read_error!=0 || (grant && !wr));
    assign pop_w=want_w && (write_error!=0 || framing || (DUPLEX==0 ? (grant && wr) : put_grant));
    always @(posedge clk)begin
        if(reset)begin
            reading<=0;issue<=0;writing<=0;respond<=0;returning<=0;prefer_write<=0;
            read_error<=0;write_error<=0;
        end else begin
            if(req)prefer_write<=grant ? !wr : wr;
            if(arvalid && arready)begin
                reading<=1;issue<=1;read_id<=arid;rleft<=arlen;ra<=araddr[17:4];
                read_error<=response(araddr,arlen,arsize,arburst,arlock);
            end
            returning<=send_r;
            if(send_r)begin
                return_last<=rleft==0;
                if(rleft==0)issue<=0;
                ra<=ra+1'b1;rleft<=rleft-1'b1;
            end
            if(rvalid && rready && rlast)reading<=0;
            if(awvalid && awready)begin
                writing<=1;write_id<=awid;wleft<=awlen;wa<=awaddr[17:4];
                write_error<=response(awaddr,awlen,awsize,awburst,awlock);
            end
            if(pop_w)begin
                if(framing && write_error==0)write_error<=2;
                if(wleft==0)begin respond<=1;writing<=0;end
                wa<=wa+1'b1;wleft<=wleft-1'b1;
            end
            if(bvalid && bready)respond<=0;
        end
    end
endmodule
