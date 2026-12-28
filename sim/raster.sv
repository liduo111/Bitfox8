// Black-box command and readout tests. No CPU or game-specific LUTs.
module raster;
    reg clk=0,reset=1,issue=0;
    always #1 clk=~clk;
    reg [3:0] op;
    reg [15:0] arg;
    reg [17:0] a,b,c;
    wire ready,busy,fault,paint,valid;
    wire [8:0] sx,ox;
    wire [7:0] sy,oy;
    wire [15:0] rgb;
    bf_raster dut(clk,reset,issue,op,arg,a,b,c,ready,busy,fault,paint,sx,sy,valid,ox,oy,rgb);
    reg [15:0] atlas[0:16383];
    integer n,w,px,py,slot;
    reg [15:0] expected;
    initial $readmemh("sprites.mem",atlas);
    task submit(input [3:0] code,input [15:0] param,
        input [8:0] x0,y0,x1,y1,x2,y2);
        begin
            while(!ready)@(negedge clk);
            op=code;arg=param;a={y0,x0};b={y1,x1};c={y2,x2};
            issue=1;@(negedge clk);issue=0;
        end
    endtask
    initial begin
        repeat(3)@(negedge clk);reset=0;
        submit(1,16'h1234,0,0,0,0,0,0);
        submit(3,16'h4321,325,198,315,187,0,0);
        submit(4,16'hbbaa,15,5,5,15,0,0);
        submit(4,16'hccdd,7,9,7,9,0,0);
        submit(5,16'hffff,30,30,40,30,30,40);
        submit(5,16'hf800,50,30,50,40,60,30);
        submit(5,16'h0001,15,15,16,16,17,17);
        submit(6,16'h0d00,100,120,0,0,0,0);
        submit(6,16'h0201,170,120,0,0,0,0);
        submit(0,0,0,0,0,0,0,0);
        n=0;
        while(busy)begin
            if(fault)$fatal(1,"unexpected GPU fault");
            if(valid)begin
                px=n%320;py=n/320;
                if(ox!==px||oy!==py)$fatal(1,"order");
                expected=16'h1234;slot=-1;
                if(px>=315&&py>=187)expected=16'h4321;
                if(px>=5&&px<=15&&py+px==20)expected=16'hbbaa;
                if(px==7&&py==9)expected=16'hccdd;
                if(px>=30&&py>=30&&px+py<=70)expected=16'hffff;
                if(px>=50&&py>=30&&px+py<=90)expected=16'hf800;
                if(px>=100&&px<164&&py>=120&&py<152)
                    slot=(15-(py-120)/2)*32+31-(px-100)/2;
                if(px>=170&&px<298&&py>=120&&py<184)
                    slot=512+(py-120)/4*32+(px-170)/4;
                if(slot>=0&&atlas[slot]!=0)expected=atlas[slot];
                if(rgb!==expected)$fatal(1,"pixel %d,%d %h expected %h",px,py,rgb,expected);
                n=n+1;
            end
            @(negedge clk);
        end
        if(n!=61440)$fatal(1,"incomplete PRESENT");
        submit(3,1,0,0,0,0,0,0);
        if(!fault)$fatal(1,"uninitialized surface accepted");
        reset=1;@(negedge clk);
        if(fault||!ready)$fatal(1,"reset did not recover");
        $display("PASS 61440 pixels, clear, clipping, lines, triangles, 2x/4x scaling, XY flip, transparency and reset");
        $finish;
    end
    initial #1000000 $fatal(1,"timeout");
endmodule
