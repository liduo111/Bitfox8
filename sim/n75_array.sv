// Pin-level arithmetic check. An independent, unpacked signed multiply
// is used for each expected value. Exercise back-to-back restarts, bubbles
// and both extreme products at the maximum K.
`timescale 1ns/1ps
module n75_array;
    reg clk=0,live=0,fire=0,first=0,last=0;
    always #1 clk=!clk;
    reg [63:0] a;
    reg [511:0] b;
    reg [31:0] tag;
    wire valid;
    wire [31:0] dest;
    wire [191:0] sums;
    bf_n75_array #(.R(1)) dut(clk,live,fire,first,last,tag,a,b,valid,dest,sums);
    integer expected[0:7][0:7];
    integer stamp[0:7];
    integer count=0,issued=0,cycles=0,i,j,t,col,slot,xx,yy,n=0;
    reg [31:0] rng=32'h751dd24d;
    always @(negedge clk)if(live)begin
        cycles=cycles+1;
        if(valid)begin
            if(dest!=count || cycles-stamp[dest%8]!=7)$fatal(1,"tag %d expected %d after %d clocks",dest,count,cycles-stamp[dest%8]);
            for(col=0;col<8;col=col+1)
                if(sums[24*col+:24]!==expected[dest%8][col][23:0])
                    $fatal(1,"column %0d result %0d expected %0d at %0d",
                        col,$signed(sums[24*col+:24]),expected[dest%8][col],dest);
            count=count+1;
        end
    end
    task send(input integer mode,input integer base,input integer length);
        integer step;
        begin
            tag=issued;slot=issued%8;
            for(j=0;j<8;j=j+1)expected[slot][j]=0;
            for(step=0;step<length;step=step+1)begin
                if(mode==3 && rng[3])begin fire=0;@(negedge clk);#0;end
                fire=1;first=step==0;last=step==length-1;
                for(t=0;t<8;t=t+1)begin
                    rng=rng*1664525+1013904223;
                    xx=mode==0 ? ((base+t)>>8) : mode==3 ? rng[31:24] : 128;
                    a[8*t+:8]=xx[7:0];
                    for(j=0;j<8;j=j+1)begin
                        rng=rng*1664525+1013904223;
                        case(mode)
                            0:yy=(j&1) ? (255-base-t+17*(j>>1)) : (base+t+41*(j>>1));
                            1:yy=128;
                            2:yy=(j&1) ? 128 : 127;
                            default:yy=rng[15:8];
                        endcase
                        b[64*j+8*t+:8]=yy[7:0];
                        expected[slot][j]=expected[slot][j]+$signed(xx[7:0])*$signed(yy[7:0]);
                        n=n+1;
                    end
                end
                if(last)stamp[slot]=cycles;
                @(negedge clk);
                #0;
            end
            issued=issued+1;
        end
    endtask
    initial begin
        repeat(3)@(negedge clk);
        #0;live=1;
        for(i=0;i<65536;i=i+8)send(0,i,1);
        send(1,0,32);send(2,0,32);
        for(i=0;i<512;i=i+1)send(3,i,i%32+1);
        fire=0;repeat(11)@(negedge clk);
        if(issued!=count)$fatal(1,"dropped dot");
        $display("PASS packed array %0d products, %0d tiles, signed byte sweep, K=256 and bubbles",n,count);
        $finish;
    end
endmodule
