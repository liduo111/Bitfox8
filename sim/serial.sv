`timescale 1ns/1ps
module serial;
    reg clk=0,bitclk=0,reset=1,load=0,de=0;
    reg [1:0] ctrl=0;
    reg [7:0] data=0;
    wire [9:0] r,g,b;
    wire [3:0] lanes;
    bf_tmds r0(clk,reset,de,data,2'b0,r);
    bf_tmds g0(clk,reset,de,~data,2'b0,g);
    bf_tmds b0(clk,reset,de,data^8'h6d,ctrl,b);
    bf_serial tx(bitclk,reset,load,r,g,b,lanes);
    reg [9:0] rr,gg,bb,cc;
    integer i,j;
    function [7:0] recover(input [9:0] symbol);
        reg [7:0] q;
        begin q=symbol[7:0]^{8{symbol[9]}};
            recover=q^{q[6:0],1'b0}^(symbol[8]?8'd0:8'hfe);end
    endfunction
    function [9:0] token(input [1:0] ctl);
        case(ctl)
            0:token=10'h354;1:token=10'h0ab;
            2:token=10'h154;3:token=10'h2ab;
        endcase
    endfunction
    initial begin
        #2;clk=1;bitclk=1;#1;clk=0;bitclk=0;reset=0;
        for(i=0;i<1028;i=i+1)begin
            data=i[7:0];de=i<1024;ctrl=i[1:0];
            #1;clk=1;
            for(j=0;j<10;j=j+1)begin
                load=(j==0);
                #2;bitclk=1;#1;{cc[j],rr[j],gg[j],bb[j]}=lanes;
                #1;bitclk=0;if(j==4)clk=0;
            end
            if(cc!==10'b0000011111||{rr,gg,bb}!=={r,g,b})$fatal(1,"gearbox order");
            if(de)begin
                if(recover(rr)!==data||recover(gg)!==~data||recover(bb)!==(data^8'h6d))
                    $fatal(1,"bad serial decode");
            end else if(bb!==token(ctrl)||gg!==token(0)||rr!==token(0))$fatal(1,"control token");
        end
        $display("PASS 1028 serial words per lane, LSB first, recovered all bytes and 4 control tokens");
        $finish;
    end
endmodule
