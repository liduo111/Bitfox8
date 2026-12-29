// Execute programs on the integrated B32 top, through normal host ports.
`include "g7_isa.vh"
localparam [31:0] G=32'h40006800, GC=G+12;
task emit7(input [31:0] v);begin wr(G+24,v,15,0);end endtask
always @(posedge clk)begin
    if(dut.g7_busy && dut.g7_events[65] && dut.g7_events[83:76]==`G7_VDOT)
        if(dut.g7_events[66]!==1'b1 || dut.g7_events[115:114]!==dut.g7_events[91:90])
            $fatal(1,"VDOT multiply tag differs from issue wave");
end
task run7(input [3:0] why);
    integer t;
    begin
        wr(GC,1,15,0);
        for(t=0;t<10000 && dut.g7_busy;t=t+1)tick;
        if(dut.g7_busy || !dut.g7_irq)$fatal(1,"G7 timeout or no interrupt");
        if(dut.fabric128.compute_gpu.fault!==why)
            $fatal(1,"G7 fault %d, expected %d",dut.fabric128.compute_gpu.fault,why);
        wr(GC,2,15,0);
        if(dut.g7_irq)$fatal(1,"G7 interrupt failed to clear");
    end
endtask
task test_g7;
    integer j,k,r,c,value;
    begin
        reset=0;
        rd(G,32'h47373031,0);rd(G+4,32'h70000,0);
        wr(GC,1,15,2);wr(GC,8,3,2);wr(GC,8,15,0);wr(GC,1,15,2);
        wr(G+28,32'h104,15,0);
        // Each resident wave writes its 64 distinct thread IDs.
        emit7({`G7_WID,4'd1,20'd0});
        emit7({`G7_SHL,4'd2,4'd1,4'd0,12'd8});
        emit7({`G7_SHL,4'd3,4'd1,4'd0,12'd6});
        emit7({`G7_VID,4'd1,20'd0});
        emit7({`G7_SPLAT,4'd2,4'd3,16'd0});
        emit7({`G7_VADD,4'd3,4'd1,4'd2,12'd0});
        emit7({`G7_STV,4'd3,4'd2,16'd0});
        emit7({`G7_BAR,24'd0});
        emit7({`G7_END,24'd0});
        run7(0);
        rd(G+52,36,0);rd(G+68,64,0);rd(G+80,1,0);
        for(j=0;j<256;j=j+1)rd(X+4*j,j,0);
        $display("PASS G7 four waves, 256 distinct threads, store drain, barrier and IRQ");
        // Use the same physical lane datapath for vector and matrix dots.
        // -128 * -128 * 4 must be +65536 without any narrow positive wrap.
        wr(GC,8,15,0);wr(G+28,32'h101,15,0);
        for(j=0;j<64;j=j+1)wr(X+4*j,32'h80808080,15,0);
        emit7({`G7_LI,4'd1,20'd512});
        emit7({`G7_VLD,4'd1,20'd0});
        emit7({`G7_VDOT,4'd2,4'd1,4'd1,12'd0});
        emit7({`G7_VDOT,4'd2,4'd1,4'd1,12'd0});
        emit7({`G7_STV,4'd2,4'd1,16'd0});
        emit7({`G7_END,24'd0});
        run7(0);rd(G+60,2,0);
        for(j=0;j<64;j=j+1)rd(X+512+4*j,131072,0);
        $display("PASS G7 VDOT 64 lanes, signed overflow boundary and dependent accumulation");
        wr(GC,8,15,0);wr(G+28,32'h104,15,0);
        emit7({`G7_WID,4'd1,20'd0});
        emit7({`G7_SPLAT,4'd1,4'd1,16'd0});
        emit7({`G7_VDOT,4'd2,4'd1,4'd1,12'd0});
        emit7({`G7_VDOT,4'd2,4'd1,4'd1,12'd0});
        emit7({`G7_END,24'd0});
        run7(0);rd(G+60,8,0);
        $display("PASS G7 VDOT trace tags on eight interleaved issues from four waves");
        // A group of eight rows with 24 bytes each. Alternating rows
        // cross the middle of a beat. Read each of the 64 signed products.
        wr(GC,8,15,0);wr(G+28,32'h101,15,0);
        for(j=0;j<48;j=j+1)begin
            wr(X+4*j,(j-24)*32'h01010101+(j<24 ? 32'h01010100 : 0),15,0);
            wr(X+256+4*j,(j+1)*32'h01010101,15,0);
        end
        emit7({`G7_LI,4'd1,20'd256});
        emit7({`G7_LI,4'd2,20'd8});
        emit7({`G7_LI,4'd3,20'd512});
        emit7({`G7_LDA,4'd0,4'd0,4'd2,12'd24});
        emit7({`G7_LDB,4'd0,4'd1,4'd2,12'd24});
        emit7({`G7_MM,4'd1,4'd0,4'd0,12'd24});
        emit7({`G7_MMA,4'd1,4'd0,4'd0,12'd24});
        emit7({`G7_STV,4'd1,4'd3,16'd0});
        emit7({`G7_END,24'd0});
        run7(0);
        rd(G+60,12,0);rd(G+64,24,0);rd(G+68,16,0);
        for(r=0;r<8;r=r+1)for(c=0;c<8;c=c+1)begin
            value=0;
            for(k=0;k<6;k=k+1)value=value+8*(r*6+k-24)*(c*6+k+1);
            rd(X+512+4*(r*8+c),value,0);
        end
        $display("PASS G7 dense 24-byte rows, two tile dots and all 64 signed results");
        // Four independent one-beat products can be in different stages
        // on the same edge. Observe both wave identity and the accumulator.
        wr(GC,8,15,0);wr(G+28,32'h104,15,0);
        emit7({`G7_WID,4'd1,20'd0});
        emit7({`G7_SHL,4'd2,4'd1,4'd0,12'd8});
        emit7({`G7_ADDI,4'd3,4'd1,4'd0,12'd1});
        emit7({`G7_SPLAT,4'd1,4'd3,16'd0});
        emit7({`G7_PACKA,4'd1,4'd1,16'd0});
        emit7({`G7_PACKB,4'd1,4'd1,16'd0});
        emit7({`G7_BAR,24'd0});
        emit7({`G7_MM,4'd2,4'd1,4'd1,12'd4});
        emit7({`G7_VADD,4'd2,4'd2,4'd1,12'd0});
        emit7({`G7_STV,4'd2,4'd2,16'd0});
        emit7({`G7_END,24'd0});
        run7(0);rd(G+60,4,0);
        for(j=0;j<256;j=j+1)begin
            value=1+j/64;
            rd(X+4*j,4*value*value+value,0);
        end
        $display("PASS G7 back-to-back single-beat tiles, wave tags and dependent adds");
        wr(GC,8,15,0);wr(G+28,32'h101,15,0);emit7({`G7_MM,4'd1,16'd0,4'd4});
        run7(6);
        wr(GC,8,15,0);wr(G+28,32'h101,15,0);wr(G+32,23,15,0);
        emit7({`G7_JMP,24'd0});run7(8);rd(G+48,23,0);
        wr(GC,16,15,0);rd(G+16,0,0);
        $display("PASS G7 rejects stale tile after relaunch, exact deadline, owner release");
    end
endtask
