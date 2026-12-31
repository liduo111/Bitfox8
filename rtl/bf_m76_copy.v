// Wide, nonblocking XRAM copy / fill. Up to 128 bytes each way per
// clock. Only full row starts, arbitrary final byte count. Each lane
// keeps its own acceptance state on both sides of the elastic FIFO.
`include "bf_map.vh"
module bf_m76_copy(
    input wire clk,reset,relaunch,cs,host,wr,input wire [4:0] regno,
    input wire [3:0] lanes,input wire [31:0] payload,
    output wire [31:0] result,output wire bad,busy,irq,
    output wire [7:0] rd,wrq,output wire [10:0] ra,wa,output wire [127:0] be,
    output wire [1023:0] data,input wire [7:0] rg,wg,input wire [1023:0] value
);
    reg checking,running;
    wire flush,launch;
    wire [31:0] src,dst,width,rows,pitch,step,pattern,ctl;
    wire fill=ctl[1];
    wire [11:0] lines=width[18:7]+{11'd0,|width[6:0]};
    wire shape=width==0 || width>262144 || rows==0 || rows>2048;
    wire align=(dst & `BF_XMASK)!=`BF_XRAM || |dst[6:0] ||
               (!fill && ((src & `BF_XMASK)!=`BF_XRAM || |src[6:0]));
    wire stride=rows>1 && (|step[6:0] || step<width || step>=262144 ||
                (!fill && (|pitch[6:0] || pitch<width || pitch>=262144)));
    wire [11:0] first={1'b0,src[17:7]},target={1'b0,dst[17:7]};
    // Limit the lower endpoint to the other's beginning. This rejects
    // overlapping rectangles, including interleaved bounding boxes.
    wire [11:0] rend=first+lines,wend=target+lines;
    wire [11:0] rlimit=first<target ? target : 12'd2048;
    wire [11:0] wlimit=!fill && first>=target ? first : 12'd2048;
    wire [3:0] invalid=shape ? 1 : align ? 2 : stride ? 3 :
                       ((!fill && rend>rlimit) || wend>wlimit) ? 4 : 0;
    reg [10:0] count,rspace,wspace;
    wire [11:0] rem_r={1'b0,rspace}-(count[0] ? {1'b0,pitch[17:7]} : 12'd0);
    wire [11:0] rem_w={1'b0,wspace}-(count[0] ? {1'b0,step[17:7]} : 12'd0);
    wire overflow=(!fill && rem_r[11]) || rem_w[11];
    wire reject=(launch && invalid!=0) || (checking && overflow);
    wire start=(launch && invalid==0 && rows==1) || (checking && count==1 && !overflow);

    reg [10:0] rbase,wbase,raddr,waddr;
    reg [11:0] rleft,wleft,rrows,wrows;
    reg [7:0] sent;
    wire [127:0] keep;
    wire [7:0] needed;
    wire [15:0] tail=(16'd1<<width[3:0])-1'b1;
    genvar j;
    generate for(j=0;j<8;j=j+1)begin: byte_mask
        wire all_bytes;
        if(j==7)assign all_bytes=width[6:0]==0;
        else assign all_bytes=width[6:0]==0 || width[6:4]>j;
        assign keep[16*j+:16]=all_bytes ? 16'hffff : width[6:4]==j ? tail : 16'd0;
        assign needed[j]=rleft!=1 || keep[16*j];
    end endgenerate
    wire fetching=running && !fill && rrows!=0;
    wire [1023:0] buffered;
    wire valid,read_fire,write_fire;
    assign ra=raddr;
    assign wa=waddr;
    bf_m76_fetch #(.L(8)) fetch(
        .clk(clk),.reset(flush || start),.valid(fetching),.last(1'b0),
        .keep(128'd0),.needed(needed),.rd(rd),.grant(rg),.value(value),
        .fire(read_fire),.send(valid),.ready(write_fire),
        .data(buffered),.strobe(),.wlast()
    );
    assign data=fill ? {32{pattern}} : buffered;
    assign be=wleft==1 ? keep : {128{1'b1}};
    wire [7:0] selected={be[112],be[96],be[80],be[64],be[48],be[32],be[16],be[0]};
    wire writing=running && (fill || valid);
    assign wrq=writing ? selected & ~sent : 8'd0;
    assign write_fire=writing && !(|(wrq & ~wg));
    wire complete=write_fire && wleft==1 && wrows==1;
    reg [31:0] ticks,moved,read_wait,write_wait;
    reg [11:0] transfers;
    wire [31:0] bytes_now=(wleft==1 && |width[6:0]) ? {25'd0,width[6:0]} : 32'd128;
    wire [3:0] reason=reject ? (checking ? 4'd4 : invalid) : 0;
    wire [31:0] token={ctl[31:16],8'd0,reason,2'd0,ctl[1:0]};
    wire [31:0] elapsed=launch ? 1 : ticks+1;
    wire [31:0] beats={20'd0,transfers}+1;
    bf_m76_queue #(.COPY(1)) queue(
        .clk(clk),.reset(reset),.relaunch(relaunch),.cs(cs),.host(host),.wr(wr),
        .regno(regno),.lanes(lanes),.payload(payload),.result(result),.bad(bad),.busy(busy),.irq(irq),
        .checking(checking),.running(running),.finish(reject || complete),
        .record(reject ? {96'd0,elapsed,32'd0,token} :
                         {beats,write_wait,read_wait,elapsed,moved+bytes_now,token}),
        .available(),.idle(),.reason(),
        .command({ctl,pattern,step,pitch,rows,width,dst,src}),.flush(flush),.launch(launch)
    );

    always @(posedge clk)begin
        if(flush)begin checking<=0;running<=0;ticks<=0;end
        else if(launch)begin
            checking<=invalid==0 && rows>1;
            running<=start;ticks<=1;
            count<=rows[10:0]-1'b1;
            rspace<=rlimit[10:0]-rend[10:0];wspace<=wlimit[10:0]-wend[10:0];
        end else if(checking)begin
            checking<=!start && !overflow;
            running<=start;
            count<=count>>1;rspace<=rem_r[11:1];wspace<=rem_w[11:1];
            ticks<=ticks+1;
        end else if(running)begin
            ticks<=ticks+1;
            if(complete)running<=0;
        end
        if(start)begin
            sent<=0;
            raddr<=first[10:0];rbase<=first[10:0];rleft<=lines;rrows<=rows[11:0];
            waddr<=target[10:0];wbase<=target[10:0];wleft<=lines;wrows<=rows[11:0];
            moved<=0;read_wait<=0;write_wait<=0;transfers<=0;
        end else if(running)begin
            if(fetching && !read_fire)read_wait<=read_wait+1;
            if(writing && !write_fire)write_wait<=write_wait+1;
            if(read_fire)begin
                if(rleft==1)begin
                    rbase<=rbase+pitch[17:7];raddr<=rbase+pitch[17:7];
                    rrows<=rrows-1'b1;rleft<=lines;
                end else begin raddr<=raddr+1'b1;rleft<=rleft-1'b1;end
            end
            sent<=write_fire ? 8'd0 : sent | wg;
            if(write_fire)begin
                moved<=moved+bytes_now;transfers<=transfers+1'b1;
                if(wleft==1)begin
                    wbase<=wbase+step[17:7];waddr<=wbase+step[17:7];
                    wrows<=wrows-1'b1;wleft<=lines;
                end else begin waddr<=waddr+1'b1;wleft<=wleft-1'b1;end
            end
        end
    end
endmodule

// Two initiators share the tile's read and write networks independently.
// After a partial acceptance the other client gets a turn. A stalled
// selection is retained. Each requester tracks only its own grants.
module bf_m76_share(
    input wire clk,reset,input wire [7:0] internal_req,external_req,
    output wire choose,output wire [7:0] req,input wire [7:0] take,
    output wire [7:0] internal_take,external_take
);
    reg local_turn;
    assign choose=|internal_req && (local_turn || !(|external_req));
    assign req=choose ? internal_req : external_req;
    assign internal_take=choose ? take : 0;
    assign external_take=choose ? 0 : take;
    always @(posedge clk)begin
        if(reset)local_turn<=1;
        else if(|req)local_turn<=choose^(|take);
    end
endmodule
