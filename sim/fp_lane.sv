// Feed consecutive instructions with periodic bubbles. Disabled clocks
// freeze all four stages, including the exceptional-result bypass path.
module fp_lane;
    reg clk=0,enable;
    reg [7:0] op;
    reg [31:0] x,y,z,answer;
    wire [31:0] result;
    bf_g7_fp_lane dut(.clk(clk),.enable(enable),.op(op),.x(x),.y(y),.z(z),.result(result));
    integer fd,n=0,bad=0,rc,stop=0,i;
    reg [135:0] recent[0:3];
    reg [31:0] previous;
    task tick;
        begin
            #2;clk=1;#2;clk=0;#1;
        end
    endtask
    initial begin
        fd=$fopen("../generated/fp32.hex","r");
        if(!fd)$fatal(1,"missing generated/fp32.hex");
        while(!stop)begin
            rc=$fscanf(fd,"%h %h %h %h %h\n",op,x,y,z,answer);
            if(rc!=5)begin
                if(!$feof(fd))$fatal(1,"invalid reference row");
                stop=n;
            end
            if(!stop)begin
                if(n%13==7)begin
                    previous=result;enable=0;tick();
                    if(previous!==result)$fatal(1,"disabled pipeline changed");
                end
                recent[n%4]={op,x,y,z,answer};
                enable=1;tick();
                if(n>=3 && result!==recent[(n+1)%4][31:0])begin
                    if(bad<10)$display("Mismatch %0d op/x/y/z/expected %034h actual %08h",n-3,recent[(n+1)%4],result);
                    bad=bad+1;
                end
                n=n+1;
            end
        end
        $fclose(fd);
        for(i=0;i<3;i=i+1)begin
            tick();
            if(result!==recent[(n+1)%4][31:0])bad=bad+1;
            n=n+1;
        end
        if(bad||stop<11000)$fatal(1,"%0d mismatches among %0d vectors",bad,stop);
        $display("PASS binary32 RTL, %0d exact results including pipeline bubbles",stop);
        $finish;
    end
endmodule
