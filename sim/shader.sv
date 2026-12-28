// Compare each vector to a scalar oracle including two-pass feedback,
// variable input bubbles and changes on the config pins during execution.
module shader;
    reg clk=0,reset=1,start=0,feed=0,blocked=0;
    always #1 clk=~clk;
    reg [31:0] code[0:7];
    reg [7:0] stamp;
    reg [3:0] len;
    reg [8:0] x[0:11];
    reg [7:0] y[0:11],fg[0:11];
    reg [127:0] pixels[0:11],refpix[0:11];
    wire busy,valid,take,again;
    wire [8:0] ox;
    wire [7:0] oy;
    wire [127:0] result;
    integer cursor=0,seen=0,feedback=0;
    wire [3:0] at=cursor<12?cursor:0;
    bf_shader8 dut(clk,reset,start,stamp,len,code[0],code[1],code[2],code[3],
        code[4],code[5],code[6],code[7],feed,take,x[at],y[at],fg[at],pixels[at],
        busy,valid,ox,oy,result,again);
    integer file,sets,i,j,steps,k,current,passes=0;
    always @(posedge clk)if(!reset)begin
        blocked<=feed&&!take;
        if(feed&&take)cursor<=cursor+1;
        if(again)feedback=feedback+1;
        if(valid)begin
            if(seen>=12||ox!==x[seen]||oy!==y[seen]||result!==refpix[seen])
                $fatal(1,"set=%0d n=%0d got %h expected %h",current,seen,result,refpix[seen]);
            seen=seen+1;
        end
    end
    initial begin
        file=$fopen("../generated/shader-vectors.txt","r");
        if(!file || $fscanf(file,"%d",sets)!=1 || sets<100)$fatal(1,"run node sim/fragment-ref.cjs");
        repeat(3)@(negedge clk);reset=0;
        for(current=0;current<sets;current=current+1)begin
            if($fscanf(file,"%h %h",len,stamp)!=2)$fatal(1,"header");
            for(i=0;i<8;i=i+1)if($fscanf(file,"%h",code[i])!=1)$fatal(1,"instruction");
            for(i=0;i<12;i=i+1)
                if($fscanf(file,"%h %h %h %h %h",x[i],y[i],fg[i],pixels[i],refpix[i])!=5)$fatal(1,"vector");
            cursor=0;seen=0;feedback=0;feed=0;steps=0;
            k=len;start=1;@(negedge clk);start=0;
            for(j=0;j<8;j=j+1)code[j]=~code[j];
            stamp=~stamp;len=0;
            while(seen<12 || busy)begin
                if(!blocked)feed=cursor<12 && (current%2==0 || steps%3!=0);
                // While stalled the producer holds its current beat.
                if(cursor==12)feed=0;
                @(negedge clk);
                steps=steps+1;
                if(steps>100)$fatal(1,"deadlock");
            end
            if(current%2==0 && steps!=(k>4?28:16))$fatal(1,"throughput %0d",steps);
            if(feedback!=(k>4?12:0))$fatal(1,"feedback count");
            if(k>4)passes=passes+1;
        end
        $fclose(file);
        $display("PASS %0d shader pixels over %0d programs, %0d two-pass sets, feedback, snapshots and saturated arithmetic",sets*96,sets,passes);
        $finish;
    end
endmodule
