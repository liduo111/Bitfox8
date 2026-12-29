// Independent scheduling and memory model. Exercise every line, all
// byte positions, simultaneous replies and a contended atomic counter.
module banks;
    reg clk=0,reset=1;
    always #2 clk=~clk;
    reg [7:0] valid=0;
    reg [15:0] op=0;
    reg [127:0] addr=0,be=0;
    reg [1023:0] din=0;
    wire [1023:0] dout;
    wire [7:0] grant,reply;
    wire [3:0] used,locked;
    bf_banks dut(clk,reset,valid,op,addr,be,din,grant,reply,dout,used,locked);
    reg [127:0] golden[0:16383];
    integer turn[0:3],denied[0:7];
    integer reads=0,stores=0,atomics=0,peak=0,cycles=0;
    reg [3:0] blocked=0;
    reg [7:0] g;
    task step;
        integer b,k,p,line,j,f;
        reg [3:0] claimed;
        reg [7:0] owed;
        reg [1023:0] expected;
        reg [31:0] word_value;
        begin
            @(posedge clk);
            g=0;owed=0;claimed=0;cycles=cycles+1;
            if(locked!==blocked)$fatal(1,"lock lifetime");
            for(b=0;b<4;b=b+1)if(!blocked[b])begin
                for(k=0;k<8;k=k+1)begin
                    p=(turn[b]+k)%8;
                    if(!claimed[b] && valid[p] && addr[p*16+2+:2]==b)begin
                        g[p]=1;claimed[b]=1;
                    end
                end
            end
            if(g!==grant || claimed!==used)$fatal(1,"grant got %h want %h",grant,g);
            blocked=0;
            for(p=0;p<8;p=p+1)begin
                denied[p]=valid[p] && !g[p] ? denied[p]+1 : 0;
                if(denied[p]>15)$fatal(1,"starved port %0d",p);
                if(denied[p]>peak)peak=denied[p];
                if(g[p])begin
                    line=addr[p*16+2+:14];b=line%4;
                    turn[b]=(p+1)%8;
                    if(op[p*2+:2]==1)begin
                        stores=stores+1;
                        for(j=0;j<16;j=j+1)if(be[16*p+j])
                            golden[line][8*j+:8]=din[p*128+8*j+:8];
                    end else begin
                        owed[p]=1;expected[p*128+:128]=golden[line];
                        if(op[p*2+1])begin
                            f=addr[p*16+:2]*32;
                            word_value=din[p*128+:32];
                            if(!op[p*2])word_value=word_value+golden[line][f+:32];
                            golden[line][f+:32]=word_value;
                            blocked[b]=1;atomics=atomics+1;
                        end else reads=reads+1;
                    end
                end
            end
            @(negedge clk);
            if(reply!==owed)$fatal(1,"reply %h want %h",reply,owed);
            for(p=0;p<8;p=p+1)if(owed[p] && dout[p*128+:128]!==expected[p*128+:128])
                $fatal(1,"return mismatch port %0d cycle %0d",p,cycles);
        end
    endtask
    integer i,h,j,p,seed=174323;
    initial begin
        repeat(2)@(negedge clk);reset=0;
        for(i=0;i<4;i=i+1)turn[i]=0;
        for(i=0;i<8;i=i+1)denied[i]=0;
        valid=15;be='1;op=16'h5555;
        for(i=0;i<4096;i=i+1)begin
            for(p=0;p<4;p=p+1)begin
                addr[16*p+:16]=16*i+p*4;
                for(j=0;j<4;j=j+1)din[128*p+32*j+:32]=$random(seed);
            end
            step;
        end
        if(stores!=16384 || peak)$fatal(1,"parallel write bandwidth");
        valid=0;step;
        for(i=0;i<12000;i=i+1)begin
            for(p=0;p<8;p=p+1)if(g[p] || !valid[p])begin
                valid[p]=($random(seed)&15)!=0;
                op[2*p+:2]=$random(seed);
                addr[p*16+:16]=($random(seed)&(i%2 ? 16'hffff : 16'h007f));
                be[p*16+:16]=$random(seed);
                for(j=0;j<4;j=j+1)din[128*p+32*j+:32]=$random(seed);
            end
            step;
        end
        while(valid)begin valid=valid & ~g;step;end
        valid=1;addr=0;op=1;be='1;din=0;step;
        valid='1;op=16'haaaa;din={8{128'd1}};
        for(h=0;h<1024;h=h+1)step;
        // Drain the seven clients still holding a request.
        while(valid)begin valid=valid & ~g;step;end
        if(golden[0]<512 || peak!=15)$fatal(1,"atomic fairness");
        valid=15;op=0;
        for(i=0;i<4096;i=i+1)begin
            for(p=0;p<4;p=p+1)addr[16*p+:16]=16*i+p*4;
            step;
        end
        $display("PASS 256 KiB, 4 x 16 bytes/clock, 8 clients, %0d reads, %0d writes, %0d RMW, max wait %0d clocks",reads,stores,atomics,peak);
        $display("PASS all 16384 lines compared, %0d unique tickets at one word",golden[0]);
        $finish;
    end
endmodule
