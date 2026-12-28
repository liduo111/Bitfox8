`timescale 1ns/1ps
module check_system;
    reg clk=0,reset=1,step=1,auto_mode=1;
    reg [1:0] cart,keys=0;
    wire busy,valid;wire [15:0] rgb;
    wire [8:0] out_x;wire [7:0] out_y;
    wire [7:0] pc,a,x,addr,din,dout;
    wire [15:0] insn;wire z,c,we,show,halt,ready,commit;
    bitfox_system top(.*);
    always #5 clk=~clk;
    integer fd,frames,n,t,clocks,issued,id,total,first,last;
    initial begin
        if(!$value$plusargs("ID=%d",id)) id=0;
        if(!$value$plusargs("N=%d",total)) total=4;
        cart=id; #25; @(negedge clk);reset=0;
        frames=0;n=0;t=0;clocks=0;issued=0;
        fd=$fopen($sformatf("../generated/rtl%0d.bin",id),"wb");
        if(!fd)$fatal(1,"cannot save pixels");
        while(frames<total)begin
            @(posedge clk);t=t+1;
            if(commit)clocks=clocks+1;
            if(busy && (we||commit||show))$fatal(1,"CPU did not stall");
            if(show)issued=issued+1;
            if(valid)begin
                if(issued!=frames+1 || (^rgb===1'bx) || out_y!==(n/320) || out_x!==(n%320))
                    $fatal(1,"stream mismatch n=%d x=%d y=%d col=%h",n,out_x,out_y,rgb);
                $fwrite(fd,"%c%c",rgb[7:0],rgb[15:8]);
                n=n+1;
                if(n==61440)begin
                    frames=frames+1;n=0;
                    $display("V3 PASS cart=%0d frame=%0d commits=%0d ticks=%0d",id,frames,clocks,t);
                    // Change control signals at a frame boundary to test the entire path.
                    if(frames==2)begin auto_mode=0;keys=1;end
                    if(frames==3)begin auto_mode=0;keys=0;end
                end
            end
            if(t>160000*total)$fatal(1,"timeout");
        end
        $fclose(fd);$finish;
    end
endmodule
