// One independent M76 transfer queue. LOAD=1 moves DDR -> XRAM.
// Four descriptor credits cover staged work after submit, the active
// rectangle and unread completions. No cancellation after an AXI issue.
`include "bf_map.vh"
module bf_m76_channel #(parameter integer LOAD=1)(
    input wire fenced,poison,input wire [12:0] published,input wire [11:0] cut,jump,
    output wire available,idle,output wire [3:0] error,
    input wire clk,reset,relaunch,cs,host,wr,input wire [4:0] regno,
    input wire [3:0] lanes,input wire [31:0] payload,
    output wire [31:0] result,output wire bad,output wire busy,irq,
    output wire [3:0] request,output wire [11:0] row,
    output wire [511:0] data,output wire [63:0] be,
    input wire [3:0] grant,input wire [511:0] value,
    output wire av,input wire ar,output wire [25:0] address,output wire [5:0] len,
    input wire rv,rlast,input wire [511:0] rdata,input wire [1:0] resp,
    input wire id_error,output wire rr,
    output wire wv,wlast,output wire [511:0] wdata,output wire [63:0] strobe,input wire wready
);
    reg checking,running;
    wire flush,launch;
    wire [31:0] base,target,width,rows,pitch,step,ctl,unused_pattern;
    // The head remains immutable until completion. Check both exclusive
    // endpoints before issuing any beat. For 2-D use a shift/subtract
    // product bound instead of four multipliers. At bit j the remaining
    // capacity is expressed in units of 64 * 2^j bytes.
    wire [12:0] lines=width[18:6]+{12'd0,|width[5:0]};
    wire shape=width==0 || width>262144 || rows==0 || rows>4096;
    wire align=|base[5:0] || |target[5:0] || (target & `BF_XMASK)!=`BF_XRAM;
    wire stride=rows>1 && (|pitch[5:0] || |step[5:0] || pitch<width ||
                           step<width || step>=262144);
    wire [26:0] remote_end={1'b0,base[31:6]}+{14'd0,lines};
    wire [12:0] local_end={1'b0,target[17:6]}+lines;
    wire [3:0] invalid=shape ? 1 : align ? 2 : stride ? 3 :
                       (remote_end>27'd67108864 || local_end>4096) ? 4 : 0;
    reg [11:0] count;
    reg [25:0] room;
    reg [11:0] space_left;
    wire [26:0] rem_room={1'b0,room}-(count[0] ? {1'b0,pitch[31:6]} : 27'd0);
    wire [12:0] rem_space={1'b0,space_left}-(count[0] ? {1'b0,step[17:6]} : 13'd0);
    wire overflow=rem_room[26] || rem_space[12];
    wire reject=(launch && invalid!=0) || (checking && overflow);
    wire start=(launch && invalid==0 && rows==1) || (checking && count==1 && !overflow);

    wire addresses,stream,last,final_beat,tail,fire;
    wire [25:0] unused_address;
    wire [6:0] size,remainder;
    wire [11:0] first_line;
    wire send=av && ar;
    bf_m76_walk #(.HEADER(1)) commands(
        .clk(clk),.reset(flush),.start(start),.advance(send),
        .first(base[31:6]),.step(pitch[31:6]),.local_base(target[17:6]),.local_step(step[17:6]),
        .width(lines),.rows(rows[12:0]),.cut(cut),.jump(jump),
        .address(address),.line(first_line),.active(addresses),
        .size(size),.end_row(),.end_burst(),.final_beat()
    );
    bf_m76_walk beats(
        .clk(clk),.reset(flush),.start(start),.advance(fire),
        .first(base[31:6]),.step(pitch[31:6]),.local_base(target[17:6]),.local_step(step[17:6]),
        .width(lines),.rows(rows[12:0]),.cut(cut),.jump(jump),
        .address(unused_address),.line(row),.active(stream),
        .size(remainder),.end_row(tail),.end_burst(last),.final_beat(final_beat)
    );
    reg [3:0] outstanding,peak,fault;
    reg [31:0] ticks,moved,waits,bursts;
    reg [12:0] transfers;
    // A streamed output burst may be advertised only after every row
    // in it has committed. An abort drains the suffix with zero strobes.
    // Both walkers gate independently. W never waits on AWREADY.
    wire address_open=!fenced || poison || {1'b0,first_line}+{6'd0,size}<=published;
    wire data_open=!fenced || poison || {1'b0,row}+{6'd0,remainder}<=published;
    wire suppress=fenced && poison && {1'b0,row}>=published;
    assign av=running && addresses && address_open && outstanding<8;
    assign len=size[5:0]-1'b1;
    wire partial=tail && |width[5:0];
    wire [63:0] keep=suppress ? 0 : partial ? ((64'd1<<width[5:0])-1'b1) : ~64'd0;
    wire [3:0] needed={keep[48],keep[32],keep[16],keep[0]};
    wire [3:0] failure=id_error ? 7 : resp!=0 ? 5 : LOAD!=0 && rlast!=last ? 6 : 0;
    wire receive=rv && rr;
    wire retire=receive && (LOAD==0 || last);
    wire complete=LOAD!=0 ? fire && final_beat : retire && !addresses && outstanding==1;
    wire [3:0] current=fault!=0 ? fault : receive ? failure : 0;

    generate if(LOAD!=0)begin: load
        // A failing read beat still drains. Never store a failing beat
        // or count it as delivered. Other beats keep their own addresses.
        reg [3:0] sent;
        wire allowed=running && stream && outstanding!=0;
        assign request=allowed && rv && failure==0 ? needed & ~sent : 4'd0;
        assign data=rdata;
        assign be=keep;
        assign rr=allowed && !(|(request & ~grant));
        assign fire=receive;
        always @(posedge clk)begin
            if(flush || start || fire)sent<=0;
            else sent<=sent | grant;
        end
        assign wv=0;
        assign wdata=0;
        assign wlast=0;
        assign strobe=0;
    end else begin: store
        wire [511:0] fetched;
        // Aborted, unproduced beats retire with zero strobes and data.
        assign wdata=|strobe ? fetched : 512'd0;
        bf_m76_fetch fetch(
            .clk(clk),.reset(flush || start),.valid(running && stream && data_open),.last(last),
            .keep(keep),.needed(needed),.rd(request),.grant(grant),.value(value),
            .fire(fire),.send(wv),.ready(wready),.data(fetched),.strobe(strobe),.wlast(wlast)
        );
        assign rr=running && outstanding!=0;
        assign data=0;
        assign be=0;
    end endgenerate

    wire [31:0] bytes_now=fire && (LOAD==0 || failure==0) ?
                          (partial ? {26'd0,width[5:0]} : 32'd64) : 32'd0;
    wire [3:0] reason=reject ? (checking ? 4'd4 : invalid) : current;
    wire [31:0] token={ctl[31:16],8'd0,reason,2'd0,LOAD!=0,ctl[0]};
    wire [12:0] ntrans=transfers+{12'd0,fire};
    wire [31:0] stats={12'd0,peak,3'd0,ntrans};
    wire [31:0] elapsed=launch ? 1 : ticks+1;
    bf_m76_queue #(.LOAD(LOAD)) queue(
        .clk(clk),.reset(reset),.relaunch(relaunch),.cs(cs),.host(host),.wr(wr),
        .regno(regno),.lanes(lanes),.payload(payload),.result(result),.bad(bad),.busy(busy),.irq(irq),
        .checking(checking),.running(running),.finish(reject || complete),
        .record(reject ? {96'd0,elapsed,32'd0,token} :
                         {stats,waits,bursts,elapsed,moved+bytes_now,token}),
        .available(available),.idle(idle),.reason(error),
        .command({ctl,unused_pattern,step,pitch,rows,width,target,base}),.flush(flush),.launch(launch)
    );
    always @(posedge clk)begin
        if(flush)begin
            running<=0;checking<=0;outstanding<=0;fault<=0;
            ticks<=0;waits<=0;moved<=0;bursts<=0;transfers<=0;peak<=0;
        end else if(launch)begin
            checking<=invalid==0 && rows>1;
            running<=start;
            count<=rows[11:0]-1'b1;
            room<=-remote_end[25:0];
            space_left<=-local_end[11:0];
            outstanding<=0;fault<=0;peak<=0;
            ticks<=1;waits<=0;moved<=0;bursts<=0;transfers<=0;
        end else if(checking)begin
            checking<=!start && !overflow;
            running<=start;
            count<=count>>1;
            room<=rem_room[26:1];
            space_left<=rem_space[12:1];
            ticks<=ticks+1;
        end else if(running)begin
            if(complete)running<=0;
            ticks<=ticks+1;
            if(send)bursts<=bursts+1;
            if(send!=retire)outstanding<=send ? outstanding+1'b1 : outstanding-1'b1;
            if(send && !retire && outstanding==peak)peak<=peak+1'b1;
            if(stream && !fire)waits<=waits+1;
            transfers<=ntrans;
            moved<=moved+bytes_now;
            fault<=current;
        end
    end
endmodule
