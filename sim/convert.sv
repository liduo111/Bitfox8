module convert;
    reg [15:0] a,half_ref;
    reg [31:0] b,single_ref;
    reg bf;
    wire [15:0] small_out;
    wire [31:0] wide_out;
    bf_g7_expand u(.half(a),.bf(bf),.value(wide_out));
    bf_g7_narrow v(.value(b),.bf(bf),.half(small_out));
    integer file_in,n=0,bad=0,rc;
    initial begin
        file_in=$fopen("../generated/convert.hex","r");
        if(!file_in)$fatal(1,"missing conversion vectors");
        while(!$feof(file_in))begin
            rc=$fscanf(file_in,"%h %h %h %h %h\n",bf,a,b,single_ref,half_ref);
            if(rc!=5)$fatal(1,"malformed conversion vector");
            #1;
            if(wide_out!==single_ref || small_out!==half_ref)begin
                if(bad<6)$display("bf=%x expand %x got %x vs %x, narrow %x got %x vs %x",
                    bf,a,wide_out,single_ref,b,small_out,half_ref);
                bad=bad+1;
            end
            n=n+1;
        end
        if(bad||n!=655360)$fatal(1,"%0d mismatched pairs among %0d",bad,n);
        $display("PASS %0d conversion pairs, every 16-bit pattern, round-to-nearest-even boundaries",n);
        $finish;
    end
endmodule
