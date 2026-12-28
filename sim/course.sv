// Directed course renderer. Exercise registered vertex positions at
// the leading edge of a bend and pixels clipped on all four sides.
module course;
    reg clk=0,reset=1,we=0,start=0;
    reg [7:0] wa=0,wd=0;
    reg [31:0] control=0;
    wire fault,valid,busy,issue;
    wire [8:0] ox,triangles;
    wire [7:0] oy,kill;
    wire [31:0] rgb0,rgb1,rgb2,rgb3,cycles,writes,cmd;
    wire [11:0] ext;
    wire [17:0] a,b,c;
    wire [127:0] pixels={rgb3,rgb2,rgb1,rgb0};
    bf_gpu6 dut(.clk(clk),.reset(reset),.start(start),.we(we),.shared_art(1'b0),
        .wa(wa),.wd(wd),.cart(3'd6),.stamp(8'd0),.length(4'd0),
        .code0(0),.code1(0),.code2(0),.code3(0),.code4(0),.code5(0),.code6(0),.code7(0),
        .mesh_we(1'b0),.mesh_addr(10'd0),.mesh_data(0),.mesh_control(control),
        .valid(valid),.busy(busy),.fault(fault),.out_x(ox),.out_y(oy),.last_cycles(cycles),
        .last_writes(writes),.triangles(triangles),.rgb0(rgb0),.rgb1(rgb1),.rgb2(rgb2),
        .rgb3(rgb3),.issue(issue),.command(cmd),.guard_bits(ext),.xy0(a),.xy1(b),.xy2(c),.kill(kill));
    always #1 clk=~clk;
    task put(input [7:0] address,value);
        begin we=1;wa=address;wd=value;@(negedge clk);we=0;end
    endtask
    integer fd,seen,x,ticks,count,clipped,i,rejected;
    reg [31:0] check;
    task render(input integer idx,input [31:0] golden);
        begin
            seen=0;ticks=0;count=0;clipped=0;rejected=0;check=0;
            start=1;@(negedge clk);start=0;
            while(busy)begin
                ticks=ticks+1;
                if(ticks>100000||fault!==0)$fatal(1,"fault or timeout");
                if(issue&&cmd[19:16]==7)begin
                    count=count+1;
                    if(ext!=0||a[8:0]>=320||b[8:0]>=320||c[8:0]>=320||
                       a[17:9]>=192||b[17:9]>=192||c[17:9]>=192)clipped=clipped+1;
                    if(^cmd===1'bx||^ext===1'bx||^a===1'bx||^b===1'bx||^c===1'bx)$fatal(1,"unknown triangle");
                end
                for(x=0;x<8;x=x+1)if(kill[x])rejected=rejected+1;
                if(valid)begin
                    if(ox!==seen%320||oy!==seen/320||^pixels===1'bx)$fatal(1,"output geometry or undefined data");
                    for(x=0;x<8;x=x+1)begin
                        check={check[26:0],check[31:27]}^pixels[x*16+:16]^seen;
                        if(fd)$fwrite(fd,"%c%c",pixels[x*16+:8],pixels[x*16+8+:8]);
                        seen=seen+1;
                    end
                end
                @(negedge clk);
            end
            if(fd)$fflush(fd);
            $display("COURSE %0d: %0d clocks %0d triangles, %0d clipped, %0d writes %0d rejected checksum %08h",idx,cycles,triangles,clipped,writes,rejected,check);
            if(check!==golden)$fatal(1,"course checksum mismatch for scene %0d",idx);
            if(seen!=61440||triangles!=count||count<100||writes<18000||clipped==0||rejected==0)
                $fatal(1,"incomplete scene");
        end
    endtask
    initial begin
        fd=0;
        if($test$plusargs("dump"))fd=$fopen("../generated/drive.bin","wb");
        for(i=0;i<256;i=i+1)begin wa=i;@(negedge clk);end
        reset=0;
        put(247,6);put(2,128);put(3,131);put(4,128);put(7,6);put(8,128);
        put(9,182);put(10,48);put(13,3);put(0,6);
        render(0,32'h38ae021f);
        put(0,189);put(2,162);put(3,218);put(7,10);put(8,130);put(9,22);put(11,1);
        render(1,32'hd06f773e);
        put(0,74);put(1,1);put(2,86);put(3,20);put(4,168);put(9,242);put(11,0);
        render(2,32'h5c3abb1c);
        put(0,0);put(1,0);put(2,132);put(3,0);put(5,8);put(9,166);put(18,19);
        render(3,32'hb9ecfcb0);
        if(fd)$fclose(fd);
        $display("PASS course, unaligned background, clipped primitives and eight-wide video");
        $finish;
    end
endmodule
