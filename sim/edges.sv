`timescale 1ns/1ps
module edges;
    reg clk=0,reset=1,ack=0;
    reg [3:0] raw=0;
    wire [3:0] level,hit;
    bf_buttons #(.STABLE(5)) pad(clk,reset,ack,raw,level,hit);
    reg [8:0] wx=0;
    reg [7:0] wy=0;
    reg [15:0] pixel=0;
    reg valid=0,hold=0,shadow=0;
    wire boundary,front,pending,live,fault,hs,vs,de;
    wire [9:0] sx,sy;
    wire [15:0] rgb;
    bf_scan screen(clk,reset,valid,wx,wy,pixel,1'b0,hold,boundary,front,pending,live,fault,sx,sy,hs,vs,de,rgb,shadow);
    task tick;begin #1;clk=1;#1;clk=0;#1;end endtask
    integer i;
    task put(input integer pos);begin
        wx=pos%320;wy=pos/320;pixel=16'h8327;valid=1;tick;valid=0;
    end endtask
    initial begin
        tick;reset=0;
        for(i=0;i<80;i=i+1)begin raw=(i%4<2)?15:0;tick;end
        raw=0; repeat(10)tick;
        if(hit!==0||level!==0)$fatal(1,"accepted bounce");
        raw=5;repeat(7)tick;
        if(hit!==5||level!==5)$fatal(1,"edge capture");
        ack=1;tick;ack=0;repeat(30)tick;
        if(hit!==0||level!==5)$fatal(1,"held key repeated");
        raw=0;repeat(7)tick;raw=10;repeat(8)tick;raw=0;repeat(10)tick;
        if(hit!==10||level!==0)$fatal(1,"lost a short press");
        $display("PASS switches: bounce, hold, simultaneous events and release before acknowledge");
        reset=1;tick;reset=0;
        for(i=0;i<61439;i=i+1)put(i);
        while(!boundary)begin
            if(rgb!==0||live!==0||pending!==0)$fatal(1,"partial frame escaped");
            tick;
        end
        // Last write and page boundary on the same rising edge. Keep the old page.
        put(61439);
        if(front!==0||pending!==1||live!==0||fault!==0)$fatal(1,"late frame was not deferred");
        hold=1;
        while(!boundary)tick;
        tick;
        if(front!==0||pending!==1||live!==0||fault!==0)$fatal(1,"ignored page barrier");
        hold=0;
        while(!boundary)tick;
        tick;
        if(front!==1||pending!==0||live!==1||fault!==0)$fatal(1,"did not swap");
        for(i=0;i<420000;i=i+1)begin
            tick;
            if(front!==1||rgb!==((sx<640&&sy>=48&&sy<432)?16'h8327:16'h0000))
                $fatal(1,"stale page or invalid read");
        end
        shadow=1;tick;shadow=0;
        if(pending!==1||front!==1||fault!==0)$fatal(1,"empty page submission");
        while(!boundary)tick;
        tick;
        if(front!==0||pending!==0||fault!==0)$fatal(1,"empty page swap");
        // Old or undefined RAM must stay black even in the active region.
        for(i=0;i<420000;i=i+1)begin
            tick;if(rgb!==0)$fatal(1,"narrow path leaked during V6-only frame");
        end
        for(i=0;i<61440;i=i+1)put(i);
        while(!boundary)tick;
        tick;
        while(!(sx==17 && sy==50))tick;
        if(rgb!==16'h8327||front!==1||fault!==0)$fatal(1,"normal video not restored");
        put(4);
        if(fault!==1||front!==1)$fatal(1,"out-of-order pixel accepted");
        reset=1;tick;
        if(fault!==0||live!==0||pending!==0)$fatal(1,"reset");
        reset=0;put(0);shadow=1;tick;
        if(fault!==1)$fatal(1,"accepted shadow during partial page");
        reset=1;tick;reset=0;tick;tick;
        if(fault!==1)$fatal(1,"accepted duplicate shadow");
        reset=1;tick;reset=0;put(0);
        if(fault!==1)$fatal(1,"accepted real and shadow writes together");
        $display("PASS shadow page blackout, restore and conflicting submissions");
        $display("PASS page protocol: incomplete frame, late last word, page barrier, repeated raster, rejected address and reset");
        $finish;
    end
endmodule
