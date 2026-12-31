// Safety and bounded progress on actual RTL. No hierarchy peeks in the
// synthesizable datapath. scripts/m76_proof.py exposes queue counters,
// walker state and the first Gray-pointer stages in its temporary design.
module m76_steer_proof(
    input wire [13:0] address,input wire [3:0] shift,input wire [2:0] delta,
    input wire [127:0] lanes,input wire [9:0] choice,input wire [109:0] values,
    output wire safe
);
    wire [13:0] other=address ^ ({11'd0,delta}<<shift);
    wire [2:0] a,b;
    bf_m76_map f(address[13:3],a),g(other[13:3],b);
    wire separated=shift>11 || delta==0 || (a^address[2:0])!=(b^other[2:0]);
    wire [127:0] permuted,restored;
    bf_m76_permute #(.W(16)) p(delta,lanes,permuted),r(delta,permuted,restored);
    wire [10:0] selected;
    bf_m76_select #(.W(11)) mux(choice,values,selected);
    wire [9:0] valid;
    genvar j;
    generate for(j=0;j<10;j=j+1)begin: references
        assign valid[j]=!choice[j] || values[11*j+:11]==selected;
    end endgenerate
    assign safe=separated && lanes==restored && (|(choice & (choice-1'b1)) || (&valid));
endmodule

// Let adversarial traffic establish ANY reachable starting position
// in the cycle immediately after reset. From then on a single requester
// stays pending while every other request varies without restrictions.
module m76_pick_proof(
    input wire clk,reset,input wire [9:0] requests,input wire [3:0] focus,
    output wire safe,progress,scalar_progress
);
    reg [3:0] client;
    reg primed,served,scalar_served;
    wire [9:0] watched=10'd1<<client;
    wire [9:0] rd=primed ? requests | watched : requests;
    wire [9:0] one;
    bf_m76_pick dut(clk,reset,1'b1,rd,one);
    always @(posedge clk)begin
        if(reset)begin
            client<=focus;primed<=0;served<=0;scalar_served<=0;
        end else begin
            primed<=1;
            if(primed && |(one & watched))served<=1;
            if(primed && one[6])scalar_served<=1;
        end
    end
    assign safe=!(|(one & ~rd)) && ((|rd)==(|one)) && !(|(one & (one-1'b1)));
    assign progress=client>9 || served || |(one & watched);
    assign scalar_progress=client!=6 || scalar_served || one[6];
endmodule

module m76_bank_proof(
    input wire clk,reset,input wire [9:0] rd,wr,
    input wire [109:0] ra,wa,input wire [159:0] be,input wire [13:0] op,
    output wire safe,transition,read_progress,write_progress,witnessed
);
    wire [9:0] rt,wt;
    wire [10:0] victim,row;
    wire reading,writing,locked,merged,inv,rmw;
    bf_m76_bank slice(
        .clk(clk),.reset(reset),.rd(rd),.wr(wr),.ra(ra),.wa(wa),.be(be),.data(1280'd0),
        .op(op),.field(14'd0),.operand(224'd0),.rtake(rt),.wtake(wt),.q(),
        .reading(reading),.writing(writing),.locked(locked),.merged(merged),
        .invalidate(inv),.rmw(rmw),.victim(victim),.modified(row)
    );
    wire [9:0] good;
    genvar j;
    generate for(j=0;j<10;j=j+1)begin: endpoints
        wire is_atomic;
        if(j<7)assign is_atomic=op[2*j+1];
        else assign is_atomic=1'b0;
        wire same=ra[j*11+:11]==row;
        assign good[j]=(!rt[j] || (rd[j] && same && is_atomic==rmw)) &&
                       (!wt[j] || (wr[j] && wa[j*11+:11]==victim && inv==(|be[j*16+:16]))) &&
                       (!(reading && !rmw && rd[j] && !is_atomic && same) || rt[j]);
    end endgenerate
    wire multiple=|(rt & (rt-1'b1));
    assign safe=(&good) && !(|(wt & (wt-1'b1))) && reading==(|rt) && writing==(|wt) &&
        merged==multiple && (!rmw || (reading && !multiple)) && (!inv || writing) &&
        (!locked || (!writing && !rmw)) && (!reading || !writing || row!=victim) &&
        (!reset || !(reading || writing)) && (reset || locked || !(|{rd,wr}) || reading || writing);
    reg previous;
    reg [10:0] held;
    reg [1:0] read_denied;
    reg [2:0] write_denied;
    always @(posedge clk)begin
        previous<=rmw;held<=row;
        read_denied<={read_denied[0],!reset && |rd && !reading};
        write_denied<={write_denied[1:0],!reset && |wr && !writing};
    end
    assign transition=locked==previous && (!locked || !reading || row!=held);
    assign read_progress=!(&read_denied) || reset || !(|rd) || reading;
    assign write_progress=!(&write_denied) || reset || !(|wr) || writing;
    assign witnessed=reading && writing && merged && locked==0 && inv;
endmodule

// Snoop and refill on the same edge. Check every tag, bank and state
// without enumerating cache contents or assuming the cache began empty.
module m76_l1_proof(
    input wire clk,reset,fill,value_bit,input wire [2:0] bank,input wire [10:0] row,
    input wire [7:0] inv,rmw,input wire [87:0] victim,modified,
    output wire safe
);
    wire hit;
    wire [127:0] value;
    bf_m76_l1 dut(clk,reset,1'b1,fill,bank,row,{128{value_bit}},inv,rmw,victim,modified,hit,value);
    wire killed=(inv[bank] && victim[bank*11+:11]==row) ||
                (rmw[bank] && modified[bank*11+:11]==row);
    reg [13:0] address;
    reg written,drop,old_data,cold;
    always @(posedge clk)begin
        address<={bank,row};written<=fill;drop<=killed;old_data<=value_bit;cold<=reset;
    end
    wire same=address=={bank,row};
    assign safe=(!(cold || (same && drop)) || !hit) &&
        (!(written && same && !drop && !cold) || (hit && value[7]==old_data));
endmodule

module m76_l2_proof(
    input wire clk,reset,input wire [3:0] want,input wire [7:0] op,
    input wire [63:0] word_in,input wire inv,rmw,input wire [10:0] victim,modified,
    input wire rd_ok,wr_ok,output wire safe
);
    wire [3:0] accept,ret,alloc,hits;
    wire [10:0] row;
    wire [1:0] kind;
    wire rd,wr;
    bf_m76_l2 dut(
        .clk(clk),.reset(reset),.want(want),.cop(op),.cword(word_in),.cdin(128'd0),.cbe(16'hffff),
        .accepted(accept),.returning(ret),.allocate(alloc),.hit(hits),.response(),
        .rd(rd),.wr(wr),.op(kind),.field(),.row(row),.operand(),.be(),
        .rgrant(rd && rd_ok),.wgrant(wr && wr_ok),.data(128'd0),
        .invalidate(inv),.rmw(rmw),.victim(victim),.modified(modified)
    );
    wire drop=(inv && victim==row) || (rmw && modified==row);
    reg [3:0] expected,written;
    always @(posedge clk)begin
        expected<=reset || wr ? 0 : accept;
        written<=reset || kind!=0 || drop ? 0 : accept;
    end
    wire [3:0] valid;
    genvar j;
    generate for(j=0;j<4;j=j+1)begin: client
        assign valid[j]=!accept[j] || (want[j] && word_in[16*j+5+:11]==row && op[2*j+:2]==kind);
    end endgenerate
    assign safe=(ret==expected) && (alloc==written) && (&valid) &&
        (!(|hits) || (kind==0 && hits==accept && !rd && !wr)) &&
        (kind==0 || !(|(accept & (accept-1'b1))));
endmodule

// Temporal induction over the queue and both FIFO counters. The only
// engine assumption is that it cannot finish a nonexistent command.
module m76_queue_proof(
    input wire clk,rst,relaunch,cs,host,wr,input wire [4:0] regno,input wire [3:0] lanes,
    input wire [31:0] payload,input wire complete,output wire safe,full_and_done
);
    reg initialized=0;
    always @(posedge clk)initialized<=1;
    wire reset=rst || !initialized;
    wire [2:0] credits,queued,done;
    wire push,pop,bad,busy,avail,idle,flush,owned,owner,dirty;
    wire finish=complete && busy;
    bf_m76_queue dut(
        .clk(clk),.reset(reset),.relaunch(relaunch),.cs(cs),.host(host),.wr(wr),
        .regno(regno),.lanes(lanes),.payload(payload),.result(),.bad(bad),.busy(busy),.irq(),
        .checking(1'b0),.running(1'b0),.finish(finish),.record(192'd0),.command(),
        .flush(flush),.launch(),.available(avail),.idle(idle),.reason(),
        .credits(credits),.queued(queued),.done(done),.push(push),.pop(pop),
        .owned(owned),.owner(owner),.dirty(dirty)
    );
    wire capacity=({1'b0,queued}+{1'b0,done}=={1'b0,credits}) && credits<=4;
    wire active=credits!=0 || dirty;
    wire access=!owned || host==owner || !(cs && wr && |lanes) || bad;
    assign safe=!initialized || (capacity && access && (owned==active) && (idle!=owned) &&
        (!push || (credits<4 && queued<4)) && (!pop || (avail && done>0)) &&
        (!finish || done<4) && (!flush || reset || (!busy && !owner)));
    assign full_and_done=initialized && credits==4 && busy && avail && !flush;
endmodule

module m76_walk_proof(
    input wire clk,reset,start,advance,input wire [25:0] first,step,
    input wire [11:0] local_base,local_step,cut,jump,input wire [12:0] width,rows,
    output wire safe
);
    wire [25:0] addr;
    wire [11:0] line;
    wire [12:0] left;
    wire [6:0] size;
    wire active;
    bf_m76_walk dut(
        .clk(clk),.reset(reset),.start(start),.advance(advance),.first(first),.step(step),
        .local_base(local_base),.local_step(local_step),.cut(cut),.jump(jump),
        .width(width),.rows(rows),.address(addr),.line(line),.active(active),.size(size),
        .end_row(),.end_burst(),.final_beat(),.left(left)
    );
    reg [37:0] expected;
    reg check,next;
    reg [12:0] remaining;
    always @(posedge clk)begin
        expected<={addr+{19'd0,size},line+{5'd0,size}};
        next<=active && !reset && !start && advance && left>size;
        check<=active && !reset && !start && !advance;
        if(!advance)expected<={addr,line};
        remaining<=advance ? left-size : left;
    end
    assign safe=(!active || left==0 || (size>0 && size<=left && size<=64 &&
        {1'b0,addr[5:0]}+size<=64 && (size==left || {1'b0,addr[5:0]}+size==64))) &&
        (!(next || check) || (active && left==remaining && {addr,line}==expected));
endmodule

// Two independent clocks in the SAT model. Sequence labels are generated
// only on successful pushes. The sink counts independently. A valid
// response must always name the oldest accepted label, even during stalls.
module m76_cdc_proof(
    input wire sclk,mclk,reset,valid,ready,
    output wire safe,witnessed
);
    reg [4:0] sent,received,held;
    reg stall;
    wire accept,present;
    wire [4:0] data;
    bf_m76_cdc #(.WIDTH(5),.LG(3),.ASYNC(1)) buffer(
        .s_clk(sclk),.s_reset(reset),.s_data(sent),.s_valid(valid),.s_ready(accept),
        .m_clk(mclk),.m_reset(reset),.m_data(data),.m_valid(present),.m_ready(ready)
    );
    always @(posedge sclk)begin
        if(reset)sent<=0;
        else if(accept && valid)sent<=sent+1'b1;
    end
    always @(posedge mclk)begin
        if(reset)begin received<=0;stall<=0;end
        else begin
            if(present && ready)received<=received+1'b1;
            stall<=present && !ready;held<=data;
        end
    end
    wire [4:0] distance=sent-received;
    assign safe=reset || ((distance<=9) && (!present || (distance!=0 && data==received)) &&
                         (!stall || (present && held==data)));
    assign witnessed=!reset && distance==9 && !accept && stall;
endmodule
