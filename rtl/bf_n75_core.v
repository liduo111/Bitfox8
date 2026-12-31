// N75 block scheduler. Dense order is D0, D1, ... . The two-layer
// schedule H0 H1 Y0 H2 Y1 ... Ylast hides the quantizer dependency.
// A group's tag follows the dot pipeline. Credits cover in-flight and
// queued outputs together so the array never loses a completed tile.
module bf_n75_core #(parameter integer LG=4,R=1<<LG,DUPLEX=0)(
    input wire clk,live,digit,warm,bias,relu,
    input wire [4:0] shift,input wire [12:0] m,input wire [8:0] k,
    input wire [7:0] n,input wire [6:0] h,input wire [3:0] gh,pitch,
    input wire [2:0] chunks,input wire [11:0] abase,wbase,bbase,ybase,
    input wire [31:0] clocks,output wire finished,output wire [1:0] error,
    output wire [3:0] req,output wire store,output wire [11:0] row,
    // DUPLEX=1 reserves the original pins for reads and sends writes
    // here. Each direction can accept a different subset on this edge.
    output wire publish,output wire [3:0] put,output wire [11:0] put_row,input wire [3:0] put_grant,
    output wire [511:0] wdata,input wire [3:0] take,input wire [511:0] values,
    output wire issue,tile,second,rfire,wfire,stall,preload,starved,blocked,
    output wire [2:0] lines,output reg [4:0] credits,
    output wire [127:0] events,output wire quant,output wire [255:0] hidden
);
    localparam [12:0] ROWS=13'd1<<LG;
    localparam [3:0] GAP=(4'd1<<(LG-2))-4'd1;
    wire read,reply,write,pop;
    wire [11:0] raddr,waddr;
    wire [3:0] mask;
    wire [511:0] rdata;
    wire urgent;
    wire shared_fire,shared_wait;
    bf_n75_bus bus(
        .clk(clk),.live(live),.preload(urgent),.read(read),.raddr(raddr),
        .rfire(rfire),.reply(reply),.rdata(rdata),.write(DUPLEX==0 && write),.waddr(waddr),.mask(mask),
        .wfire(shared_fire),.req(req),.store(store),.row(row),.take(take),
        .values(values),.stall(shared_wait),.lines(lines)
    );
    generate if(DUPLEX!=0)begin: independent
        reg [3:0] sent;
        assign put=live && write ? mask & ~sent : 4'd0;
        assign put_row=waddr;
        wire pending=|(put & ~put_grant);
        assign wfire=live && write && !pending;
        assign stall=shared_wait || pending;
        always @(posedge clk)sent<=pending ? sent | put_grant : 4'd0;
    end else begin: shared
        assign put=0;
        assign put_row=0;
        assign wfire=shared_fire;
        assign stall=shared_wait;
    end endgenerate

    reg [12:0] base,released;
    reg [4:0] step;
    reg [3:0] group_id,delay_count;
    reg scoring,halt;
    wire fused=h!=0;
    wire middle=fused && !scoring;
    assign second=scoring;
    wire [12:0] next_base=base+ROWS;
    wire [12:0] after_next=next_base+ROWS;
    wire last_block=next_base>=m;
    wire [7:0] end_col=middle ? {1'b0,h} - 8'd1 : n-8'd1;
    wire last_group=group_id==end_col[6:3];
    wire [8:0] end_k=(scoring ? {2'b0,h} : k)-9'd1;
    wire last=step==end_k[7:3];
    wire [7:0] kmask=last ? 8'hff>>(3'd7-end_k[2:0]) : 8'hff;
    wire [3:0] wgroup=group_id+(scoring ? gh : 4'd0);
    wire [12:0] available;
    // Keep the next dense panel available before draining a burst of
    // queued outputs. Back off above twelve reserved pairs to preserve
    // write progress. Fused mode already prefetches during score issue.
    assign urgent=preload || (!fused && credits<12 && available<released+ROWS+ROWS);
    wire [4:0] groups;
    wire [R*64-1:0] samples,activations;
    wire [511:0] weights;
    wire [R-1:0] nonzero,bitmap;
    wire [255:0] offsets;
    wire hready;
    wire a_ok=scoring ? hready : available>=(last_block ? m : next_base);
    wire w_ok={1'b0,wgroup}<groups;
    wire closes=!middle && last && (group_id[0] || last_group);
    assign starved=live && !halt && (!a_ok || !w_ok);
    assign blocked=live && !halt && ((middle && last && delay_count!=0) ||
                                    (closes && credits==16));
    assign issue=live && !halt && !starved && !blocked;
    assign tile=issue && last;
    wire end_panel=tile && last_group;
    always @(posedge clk)begin
        if(!live)begin
            base<=0;released<=0;step<=0;group_id<=0;
            halt<=0;scoring<=0;delay_count<=0;credits<=0;
        end else begin
            if(credits!=0 && pop && !(issue && closes))credits<=credits-5'd1;
            if(issue && closes && !pop)credits<=credits+5'd1;
            if(tile && middle)delay_count<=GAP;
            else if(delay_count!=0)delay_count<=delay_count-4'd1;
            if(issue)step<=last ? 5'd0 : step+5'd1;
            if(tile)group_id<=last_group ? 4'd0 : group_id+4'd1;
            if(end_panel)begin
                if(!scoring)released<=next_base;
                if(middle)begin
                    if(base==0 && !last_block)base<=next_base;
                    else begin
                        base<=base==0 ? 13'd0 : base-ROWS;
                        scoring<=1;
                    end
                end else if(last_block)halt<=1;
                else if(scoring && after_next<m)begin
                    base<=after_next;scoring<=0;
                end else base<=next_base;
            end
        end
    end

    localparam integer TAG=R+24;
    wire [R*192-1:0] sums;
    wire [R-1:0] nz;
    wire [12:0] origin,qbase;
    wire [3:0] col,bgrp;
    wire [2:0] qgroup;
    wire valid,mid,final_block,final_group;
    // Invalid tail rows may still occupy a physical lane. Never expose
    // stale data from an earlier descriptor on the quantizer output.
    wire [LG-1:0] padding=-m[LG-1:0];
    wire [R-1:0] valid_rows=last_block ? {R{1'b1}}>>padding : {R{1'b1}};
    wire [R-1:0] active_rows=valid_rows & (scoring ? bitmap : nonzero);
    wire [TAG-1:0] tag={active_rows,base,wgroup,group_id,middle,last_block,last_group};
    bf_n75_store #(.LG(LG)) station(
        .clk(clk),.live(live),.digit(digit),.warm(warm),.bias(bias),
        .m(m),.n(n),.gh(gh),.chunks(chunks),.abase(abase),.wbase(wbase),.bbase(bbase),
        .released(released),.preload(preload),.read(read),.raddr(raddr),.rfire(rfire),
        .reply(reply),.rdata(rdata),.lookup(issue),.bank(base[LG]),.grp(wgroup),.bgrp(bgrp),
        .step(step),.kmask(kmask),.last_lane(last_group ? end_col[2:0] : 3'd7),
        .available(available),.groups(groups),
        .left(samples),.nonzero(nonzero),.right(weights),.offsets(offsets),.error(error)
    );
    // Register the lookup tag alongside the synchronous RAM address.
    reg lookup_valid,lookup_first,lookup_last,from_hidden;
    reg [TAG-1:0] lookup_tag;
    reg [R*64-1:0] bypass;
    always @(posedge clk)begin
        lookup_valid<=issue;
        if(issue)begin
            lookup_tag<=tag;lookup_first<=step==0;lookup_last<=last;
            from_hidden<=scoring;
            if(scoring)bypass<=activations;
        end
    end
    bf_n75_array #(.R(R),.TAG(TAG)) array(
        .clk(clk),.live(live),.fire(live && lookup_valid),
        .first(lookup_first),.last(lookup_last),.tag(lookup_tag),
        .left(from_hidden ? bypass : samples),.right(weights),.valid(valid),
        .dest({nz,origin,bgrp,col,mid,final_block,final_group}),.sums(sums)
    );
    bf_n75_hidden #(.LG(LG)) bridge(
        .clk(clk),.live(live),.valid(valid && mid),.final_group(final_group),
        .start(origin),.group_id(col[2:0]),.nonzero(nz),.sums(sums),.offsets(offsets),
        .shift(shift),.h(h),.slot(base[LG]),.step(step[2:0]),.release_slot(end_panel && scoring),
        .ready(hready),.left(activations),.bitmap(bitmap),
        .quant(quant),.qbase(qbase),.qgroup(qgroup),.hidden(hidden)
    );
    bf_n75_sink #(.LG(LG)) sink(
        .clk(clk),.live(live),.digit(digit),.relu(relu),.m(m),.n(n),.ybase(ybase),
        .pitch(pitch),.clocks(clocks),.valid(valid && !mid),.final_group(final_group),
        .final_block(final_block),.group_id(col),.nonzero(nz),.sums(sums),.offsets(offsets),
        .pop(pop),.write(write),.waddr(waddr),.mask(mask),.wdata(wdata),
        .wfire(wfire),.finished(finished),.publish(publish)
    );

    // Four little-endian trace words: job clock, array, fabric, epilogue.
    // Each payload has its own validity bit. Do not sample idle addresses.
    assign events[31:0]=clocks;
    assign events[63:32]={issue,middle,scoring,tile,starved,blocked,halt,preload,
                          live,urgent,step,group_id,base};
    assign events[95:64]={stall,rfire,wfire,store,credits,3'd0,take,req,row};
    assign events[127:96]={quant,valid,mid,pop,finished,11'd0,qgroup,qbase};
endmodule
