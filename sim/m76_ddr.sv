// Independent target and SRAM agents. No hierarchical access. Cover
// partial grants, asynchronous clocks, counters, ownership, range checks,
// burst boundaries and recovery from endpoint errors. All data checked.
`timescale 1ns/1ps
module m76_ddr #(parameter integer ASYNC=1);
    reg clk=0,dclk=0,reset=1,relaunch=0;
    integer half=7;
    initial begin
        if(!$value$plusargs("period=%d",half))half=7;
        forever #(half)dclk=~dclk;
    end
    always #5 clk=~clk;
    wire ui=ASYNC!=0 ? dclk : clk;
    reg cs=0,host=1,wr=0;
    reg [5:0] regno=0;
    reg [31:0] payload=0;
    reg [3:0] lanes=15;
    wire [31:0] result;
    wire bad;
    wire [1:0] busy,irq;
    wire [3:0] rd,wrq;
    wire [11:0] ra,wa;
    wire [63:0] be;
    wire [511:0] data;
    reg [511:0] value;
    wire ddr_resetn;
    wire [31:0] araddr,awaddr;
    wire [7:0] arlen,awlen;
    wire [3:0] arid,awid;
    wire [2:0] arsize,awsize;
    wire [1:0] arburst,awburst;
    wire arlock,awlock,arvalid,awvalid,wvalid,wlast,rready,bready;
    wire [511:0] wdata;
    wire [63:0] wstrb;
    reg [511:0] rdata;
    reg rvalid=0,bvalid=0,rlast;
    reg [1:0] rresp,bresp;
    reg [3:0] rid,bid;
    reg pause_bus=0;
    reg [31:0] x=32'h95fea5bb,y=32'h02dd89cd;
    wire [3:0] rg=rd & (x[3:0] | x[11:8]);
    wire [3:0] wg=wrq & (x[7:4] | x[15:12]);
    integer received=0,ar_end=0,aw_end=0,rcount=0,wcount=0;
    integer ret=0,pending=0,sent=0;
    wire arready=!pause_bus && y[0] && y[1];
    // Deliberately legal dependency. Do not accept an address until
    // the source can demonstrate independent forward progress on W.
    wire awready=!pause_bus && y[2] && wvalid;
    wire wready=!pause_bus && wcount<aw_end && (y[3] || y[4]);
    bf_m76_dma #(.ASYNC_DDR(ASYNC)) dut(
        .cut(12'd0),.jump(12'd0),.fenced(1'b0),.poison(1'b0),.published(13'd0),.available(),.idle(),.errors(),
        .clk(clk),.reset(reset),.relaunch(relaunch),.cs(cs),.host(host),.wr(wr),
        .regno(regno),.lanes(lanes),.payload(payload),.result(result),.bad(bad),.busy(busy),.irq(irq),
        .rd(rd),.wrq(wrq),.ra(ra),.wa(wa),.be(be),.data(data),.rg(rg),.wg(wg),.value(value),
        .ddr_clk(dclk),.ddr_resetn(ddr_resetn),
        .m_ddr_araddr(araddr),.m_ddr_arlen(arlen),.m_ddr_arid(arid),.m_ddr_arsize(arsize),
        .m_ddr_arburst(arburst),.m_ddr_arlock(arlock),.m_ddr_arvalid(arvalid),.m_ddr_arready(arready),
        .m_ddr_awaddr(awaddr),.m_ddr_awlen(awlen),.m_ddr_awid(awid),.m_ddr_awsize(awsize),
        .m_ddr_awburst(awburst),.m_ddr_awlock(awlock),.m_ddr_awvalid(awvalid),.m_ddr_awready(awready),
        .m_ddr_rid(rid),.m_ddr_rdata(rdata),.m_ddr_rresp(rresp),.m_ddr_rlast(rlast),
        .m_ddr_rvalid(rvalid),.m_ddr_rready(rready),.m_ddr_wdata(wdata),.m_ddr_wstrb(wstrb),
        .m_ddr_wvalid(wvalid),.m_ddr_wlast(wlast),.m_ddr_wready(wready),
        .m_ddr_bid(bid),.m_ddr_bresp(bresp),.m_ddr_bvalid(bvalid),.m_ddr_bready(bready)
    );

    // Precompute a byte-address stream, independent of RTL pointers.
    reg [31:0] remote[0:1][0:32767];
    reg [11:0] local_line[0:1][0:32767];
    reg [63:0] mask[0:1][0:32767];
    reg stop[0:1][0:32767];
    integer inject[0:1][0:32767];
    integer n[0:1];
    integer requested[0:1];
    integer tokens[0:1][0:127],sizes[0:1][0:127],bursts[0:1][0:127],beats[0:1][0:127];
    integer consumed[0:1];
    function automatic [7:0] sample(input [31:0] addr,input src);
        sample=(addr*173) ^ (addr>>7) ^ (addr>>15) ^ (addr>>24) ^ (src ? 197 : 29);
    endfunction
    function automatic integer span(input integer which,input integer idx);
        integer z;
        begin
            z=idx;
            while(z<n[which] && stop[which][z]===0)z=z+1;
            span=z-idx;
        end
    endfunction

    integer i,j;
    reg [3:0] parts=0,got=0;
    reg [3:0] held_r=0,held_w=0;
    reg [11:0] old_ra,old_wa;
    reg [575:0] old_data;
    integer wire_stalls=0,concurrent=0;
    always @(posedge clk)begin
        x<={x[30:0],x[31]^x[21]^x[1]^x[0]};
        if(reset)begin
            got<=0;parts<=0;held_r<=0;held_w<=0;
            received<=0;sent<=0;
        end else begin
            if((^rd)===1'bx || (^wrq)===1'bx)$fatal(1,"unknown XRAM request");
            if(held_r && ((rd & held_r)!==held_r || ra!==old_ra))$fatal(1,"unstable read");
            if(held_w && ((wrq & held_w)!==held_w || wa!==old_wa || {be,data}!==old_data))
                $fatal(1,"unstable write");
            held_r<=rd & ~rg;held_w<=wrq & ~wg;
            old_data<={be,data};old_ra<=ra;old_wa<=wa;
            if((|rg) && (|wg))concurrent<=concurrent+1;
            value<='x;
            if(|rd)begin
                if(sent>=n[1] || ra!==local_line[1][sent])$fatal(1,"read address %d",sent);
                if(rd & got)$fatal(1,"duplicate XRAM read");
                for(i=0;i<4;i=i+1)begin
                    if(rd[i]!==(!got[i] && mask[1][sent][16*i]))$fatal(1,"read tail");
                    if(rg[i])for(j=0;j<16;j=j+1)
                        value[i*128+j*8+:8]<=sample(ra*64+16*i+j,1'b1);
                end
                if(rd==rg)begin got<=0;sent<=sent+1;end
                else got<=got | rg;
            end
            if(received<n[0] && inject[0][received]!=0)begin
                received<=received+1;
            end else if(|wrq)begin
                if(received>=n[0] || wa!==local_line[0][received] || be!==mask[0][received])
                    $fatal(1,"write address / mask %d",received);
                if(wrq & parts)$fatal(1,"duplicate XRAM write");
                for(i=0;i<4;i=i+1)begin
                    if(wrq[i]!==(!parts[i] && be[16*i]))$fatal(1,"write tail");
                    if(wg[i])for(j=0;j<16;j=j+1)
                        if(be[i*16+j] && data[i*128+8*j+:8]!==sample(remote[0][received]+16*i+j,0))
                            $fatal(1,"XRAM data %d",received);
                end
                if(wrq==wg)begin parts<=0;received<=received+1;end
                else parts<=parts | wg;
            end
        end
    end
    reg ah=0,wh=0,bh=0;
    reg [39:0] old_ar,old_aw;
    reg [576:0] old_w;
    integer response[0:32767];
    integer k,z;
    always @(posedge ui)begin
        y<={y[30:0],y[31]^y[21]^y[1]^y[0]};
        if(reset || !ddr_resetn)begin
            ah<=0;wh<=0;bh<=0;
            ar_end<=0;aw_end<=0;rcount<=0;wcount<=0;
            rvalid<=0;bvalid<=0;pending<=0;ret<=0;
        end else begin
            if((^{wvalid,arvalid,awvalid,rready,bready})===1'bx)$fatal(1,"unknown AXI control");
            if(ah && (!arvalid || {araddr,arlen}!==old_ar))$fatal(1,"AR stall changed");
            if(bh && (!awvalid || {awaddr,awlen}!==old_aw))$fatal(1,"AW stall changed");
            if(wh && (!wvalid || {wlast,wstrb,wdata}!==old_w))$fatal(1,"W stall changed");
            ah<=arvalid && !arready;bh<=awvalid && !awready;wh<=wvalid && !wready;
            old_ar<={araddr,arlen};old_aw<={awaddr,awlen};old_w<={wlast,wstrb,wdata};
            if(ah || bh || wh)wire_stalls<=wire_stalls+1;
            if(arvalid && arready)begin
                if(ar_end>=n[0] || araddr!==remote[0][ar_end] || arlen!==span(0,ar_end) ||
                   arid!==0 || arsize!==6 || arlock!==0 || arburst!==1 || araddr[11:6]+arlen>=64)
                    $fatal(1,"AR %h len=%d, beat %d",araddr,arlen,ar_end);
                ar_end<=ar_end+arlen+1;
            end
            if(awvalid && awready)begin
                if(aw_end>=n[1] || awaddr!==remote[1][aw_end] || awlen!==span(1,aw_end) ||
                   awid!==1 || awsize!==6 || awlock!==0 || awburst!==1 || awaddr[11:6]+awlen>=64)
                    $fatal(1,"AW %h len=%d, beat %d",awaddr,awlen,aw_end);
                aw_end<=aw_end+awlen+1;
            end
            if(!rvalid || rready)begin
                rvalid<=0;
                if(rcount<ar_end && (y[5] || y[6]) && !pause_bus)begin
                    for(k=0;k<64;k=k+1)rdata[8*k+:8]<=sample(remote[0][rcount]+k,0);
                    rid<=inject[0][rcount]==7 ? 4 : 0;
                    rresp<=inject[0][rcount]==5 ? 2 : 0;
                    rlast<=stop[0][rcount]^(inject[0][rcount]==6);
                    rvalid<=1;rcount<=rcount+1;
                end
            end
            if(wvalid && wready)begin
                if(wlast!==stop[1][wcount] || wstrb!==mask[1][wcount])
                    $fatal(1,"WLAST/WSTRB beat %d",wcount);
                for(z=0;z<64;z=z+1)
                    if(wstrb[z] && wdata[z*8+:8]!==sample(local_line[1][wcount]*64+z,1))
                        $fatal(1,"egress byte %d / %d",wcount,z);
                if(wlast)begin
                    response[pending]<=inject[1][wcount];
                    pending<=pending+1;
                end
                wcount<=wcount+1;
            end
            if(!bvalid || bready)begin
                bvalid<=0;
                if(ret<pending && y[7] && !pause_bus)begin
                    bid<=response[ret]==7 ? 0 : 1;
                    bresp<=response[ret]==5 ? 3 : 0;
                    bvalid<=1;ret<=ret+1;
                end
            end
        end
    end

    task automatic put(input integer which,idx,input [31:0] v,input expected_bad);
        begin
            @(negedge clk);
            regno=32*which+idx;payload=v;cs=1;wr=1;
            #2;
            if(bad!==expected_bad)$fatal(1,"reg %d bad %b",regno,bad);
            @(negedge clk);cs=0;wr=0;
        end
    endtask
    task automatic submit(input integer which,input [31:0] ext,loc,sz,h,ep,lp,
                          input integer fault);
        integer u,v,a,b,num,total,tag,sz_ok,beat,inj;
        reg [31:0] base;
        begin
            u=requested[which];
            tag=which*256+u+1;
            tokens[which][u]=(tag<<16)|(fault<<4)|((1-which)<<1)|1;
            num=0;total=0;beat=0;inj=0;
            if(fault==0 || fault>=5)begin
                for(a=0;a<h;a=a+1)for(b=0;b<sz;b=b+64)begin
                    v=n[which];base=ext+a*ep+b;
                    remote[which][v]=base;
                    local_line[which][v]=(loc+a*lp+b)>>6;
                    sz_ok=sz-b>=64 ? 64 : sz-b;
                    mask[which][v]=sz_ok==64 ? ~64'd0 : (64'd1<<sz_ok)-1;
                    stop[which][v]=sz-b<=64 || base[11:6]==63;
                    if(stop[which][v])num=num+1;
                    inject[which][v]=0;
                    if(fault>=5 && !inj && (which==0 ? beat==1 : stop[which][v]))begin
                        inject[which][v]=fault;
                        inj=1;
                    end else total=total+sz_ok;
                    if(which==1 && inject[which][v]!=0)total=total+sz_ok;
                    n[which]=v+1;beat=beat+1;
                end
            end
            sizes[which][u]=total;
            bursts[which][u]=num;
            beats[which][u]=beat;
            requested[which]=u+1;
            put(which,0,ext,0);put(which,1,loc,0);put(which,2,sz,0);
            put(which,3,h,0);put(which,4,ep,0);put(which,5,lp,0);
            put(which,7,(tag<<16)|1,0);
        end
    endtask
    integer max_credit=0;
    task automatic pop(input integer which);
        integer u;
        begin
            u=consumed[which];
            while(irq[which]!==1)@(negedge clk);
            regno=32*which+9;#1;
            if(result!==tokens[which][u])$fatal(1,"completion %h expected %h",result,tokens[which][u]);
            regno=32*which+10;#1;
            if(result!==sizes[which][u])$fatal(1,"total bytes %d expected %d",result,sizes[which][u]);
            regno=32*which+11;#1;
            if(!result)$fatal(1,"zero clocks");
            regno=32*which+12;#1;
            if(result!==bursts[which][u])$fatal(1,"bursts %d expected %d",result,bursts[which][u]);
            regno=32*which+15;#1;
            if(result[15:0]!==beats[which][u] || result[31:16]>8)$fatal(1,"transfers / outstanding");
            if(result[31:16]>max_credit)max_credit=result[31:16];
            put(which,14,1,0);
            consumed[which]=u+1;
        end
    endtask
    task automatic init;
        integer h;
        begin
            @(negedge clk);reset=1;
            repeat(14)@(negedge clk);
            for(h=0;h<2;h=h+1)begin n[h]=0;consumed[h]=0;requested[h]=0;end
            reset=0;
            wait(ddr_resetn);
        end
    endtask
    localparam X=32'h20000000;
    integer q,d;
    initial begin
        init();
        // Reset with outstanding addresses and buffered write data.
        pause_bus=1;
        submit(0,0,X,8192,1,0,0,0);
        submit(1,0,X+131072,8192,1,0,0,0);
        repeat(120)@(negedge clk);
        init();pause_bus=0;
        put(0,14,1,1);
        lanes=3;put(0,0,0,1);lanes=15;
        put(0,0,0,0);host=0;put(0,1,X,1);host=1;put(0,14,2,0);
        // Four descriptors in each direction, including page breaks and
        // both inclusive last addresses. Do not consume completions yet.
        for(d=0;d<=1;d=d+1)begin
            submit(d,32'h12340fc0,X+131072*d,98337,1,0,0,0);
            submit(d,32'hff007fc0,X+131072*d+102400,79,63,8128,192,0);
            submit(d,32'hffffffc0,X+262080,64,1,0,0,0);
            submit(d,32'hffc00000,X+4096,1,128,32768,512,0);
            put(d,7,32'h11110001,1);
        end
        repeat(4)begin pop(0);pop(1);end
        for(d=0;d<=1;d=d+1)begin
            submit(d,0,X,0,1,0,0,1);
            submit(d,0,X+3,1,1,0,0,2);
            submit(d,0,X,65,2,64,128,3);
            submit(d,32'hffffff80,X,1,3,64,64,4);
            repeat(4)pop(d);
            submit(d,0,X+262080,1,2,64,64,4);
            submit(d,32'hffffffc0,X,65,1,0,0,4);
            submit(d,0,X,1,4097,64,64,1);
            submit(d,0,X,1,4096,32'h80000000,64,4);
            repeat(4)pop(d);
            for(q=5;q<=7;q=q+1)if(d==0 || q!=6)begin
                submit(d,32'habcde000,X+1024,8293,1,0,0,q);
                submit(d,32'hf0040000,X+1024,17,3,128,64,0);
                pop(d);pop(d);
            end
        end
        for(q=1;q<=64;q=q+1)begin
            submit(0,32'hfec0ffc0,X,64+q,3,4096,128,0);
            submit(1,32'h0123ffc0,X+131072,q,3,4096,128,0);
            pop(0);pop(1);
        end
        submit(0,32'hfffc0000,X,262144,1,0,0,0);
        submit(1,32'hfffc0000,X,64,4096,64,64,0);
        pop(0);pop(1);
        repeat(20)@(negedge clk);
        if(busy!==0 || irq!==0 || sent!=n[1] || received!=n[0] || wcount!=n[1] ||
           rcount!=n[0] || pending!=ret || ar_end!=n[0] || aw_end!=n[1])$fatal(1,"lost data");
        if(concurrent<64 || wire_stalls<64 || max_credit!=8)$fatal(1,"insufficient concurrency");
        $display("PASS DDR async=%0d UI half=%0d R=%0d W=%0d both=%0d stalled=%0d in-flight=%0d",
                 ASYNC,half,rcount,wcount,concurrent,wire_stalls,max_credit);
        $finish;
    end
    initial begin
        #5000000;
        $fatal(1,"timeout busy=%b R=%0d W=%0d",busy,received,sent);
    end
endmodule
