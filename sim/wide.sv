// Independent scalar and wide engines on identical packets. Compare the
// ordered pixels, including input backpressure and an interrupted frame.
module wide;
    reg clk=0,reset=1,issue=0,accept=1;
    always #1 clk=~clk;
    reg [3:0] op;
    reg [15:0] arg;
    reg [17:0] a,b,c;
    wire ready,busy,fault,paint,valid,vr,vb,vf,vv;
    wire [8:0] sx,ox,vx;
    wire [7:0] sy,oy,vy,mask,overlay;
    wire [1:0] phase;
    wire [15:0] rgb;
    wire [127:0] colors;
    bf_raster ref5(clk,reset,issue,op,arg,a,b,c,ready,busy,fault,paint,sx,sy,valid,ox,oy,rgb);
    bf_raster8 dut(clk,reset,issue,op,arg,a,b,c,vr,vb,vf,mask,phase,accept,vv,vx,vy,colors,overlay,
        8'd0,32'd0,32'd0,1'b0,1'b0,,12'd0);
    reg [15:0] candidate[0:61439],expected[0:61439];
    reg [127:0] saved;
    reg [16:0] pos;
    reg stalled=0;
    integer n=0,m=0,k,frames=0,stalls=0,clocks=0;
    always @(posedge clk)begin
        clocks=clocks+1;
        if(clocks>4000000)$fatal(1,"watchdog");
        if(!reset)begin
            if(stalled && (!vv || colors!==saved || {vy,vx}!==pos))$fatal(1,"payload changed under pressure");
            stalled=vv&&!accept;saved=colors;pos={vy,vx};
            if(stalled)stalls=stalls+1;
            if(vv && accept)begin
                if(vx!==n%320 || vy!==n/320)$fatal(1,"vector order");
                for(k=0;k<8;k=k+1)candidate[n+k]=colors[k*16+:16];
                n=n+8;
            end
            if(valid)begin
                if(ox!==m%320 || oy!==m/320)$fatal(1,"scalar order");
                expected[m]=rgb;
                m=m+1;
            end
        end else stalled=0;
    end
    task submit(input [3:0] code,input [15:0] param,
        input [8:0] x0,y0,x1,y1,x2,y2);
        begin
            while(!ready||!vr)@(negedge clk);
            op=code;arg=param;a={y0,x0};b={y1,x1};c={y2,x2};
            issue=1;@(negedge clk);issue=0;
        end
    endtask
    task check_frame;
        integer p;
        begin
            n=0;m=0;
            submit(0,0,0,0,0,0,0,0);
            while(busy||vb)begin
                if(fault||vf)$fatal(1,"unexpected fault");
                accept=(clocks%7)!=2 && (clocks%19)>1;
                @(negedge clk);
            end
            if(n!=61440 || m!=61440)$fatal(1,"incomplete");
            for(p=0;p<61440;p=p+1)
                if(expected[p]!==candidate[p] || (^expected[p])===1'bx)
                    $fatal(1,"frame %0d x=%0d y=%0d scalar=%h wide=%h",frames,p%320,p/320,expected[p],candidate[p]);
            frames=frames+1;accept=1;
        end
    endtask
    integer i,j,s;
    initial begin
        repeat(3)@(negedge clk);reset=0;
        submit(1,16'h2222,0,0,0,0,0,0);
        repeat(100)@(negedge clk);reset=1;@(negedge clk);reset=0;
        submit(1,16'h1357,0,0,0,0,0,0);
        submit(3,0,325,198,315,187,0,0);
        submit(4,16'hbbaa,15,5,5,15,0,0);
        submit(4,16'hccdd,7,9,7,9,0,0);
        submit(4,16'h1234,511,45,15,45,0,0);
        submit(5,16'hffff,30,30,40,30,30,40);
        submit(5,16'hf800,50,30,50,40,60,30);
        submit(5,16'h0001,15,15,16,16,17,17);
        submit(6,16'h0d00,101,121,0,0,0,0);
        submit(6,16'h0201,171,120,0,0,0,0);
        check_frame;
        // Vary every alignment at every supported scale. Two rows
        // cover all flips. The last column also clips at the right.
        for(i=0;i<3;i=i+1)begin
            submit(1,16'h2288,0,0,0,0,0,0);
            for(j=0;j<8;j=j+1)begin
                submit(6,i*256+(j%4)*1024+j%6,j*40+j,8+j*11,0,0,0,0);
                submit(6,i*256+(3-j%4)*1024+(j+2)%6,j*40+j,114+j*9,0,0,0,0);
            end
            check_frame;
        end
        s=7142;
        for(i=0;i<8;i=i+1)begin
            submit(2,i,0,0,0,0,0,0);
            for(j=0;j<6;j=j+1)begin
                submit(6,(j%3)*256+((i+j)%4)*1024+j,7+j*61,11+i*22,0,0,0,0);
                submit(4,$random(s),$random(s),$random(s),$random(s),$random(s),0,0);
            end
            submit(5,16'h1234,8+i,191,210,7,379,209);
            submit(5,16'hcce1,63,30,57+i,20,112,137);
            submit(3,16'hf0f0,78+i,114,98,123,0,0);
            check_frame;
        end
        submit(3,1,1,1,1,1,1,1);
        if(!vf)$fatal(1,"uninitialized present");
        reset=1;@(negedge clk);reset=0;@(negedge clk);
        if(vf||!vr)$fatal(1,"recovery");
        $display("PASS %0d V5/V6 differential pixels, %0d stalled beats, 8 images, mask merge, triangles, lines, sprites, clipping, recovery",frames*61440,stalls);
        $finish;
    end
endmodule
