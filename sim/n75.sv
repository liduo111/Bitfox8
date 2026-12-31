// Four-state replay of the physical N75 request pins. The memory
// responds exactly one edge after a grant and poisons ungranted stripes.
// Random partial accepts exercise the gather path and the write masks.
module n75 #(parameter integer LG=4);
    localparam R=1<<LG;
    reg clk=0,reset=1,cs=0,wr=1;
    reg [5:0] regno=0;
    reg [31:0] payload=0;
    wire [31:0] result;
    wire bad,busy,irq,store,quant;
    wire [11:0] row;
    wire [3:0] request,grant;
    wire [511:0] wdata;
    reg [511:0] values;
    wire [127:0] events;
    wire [255:0] hidden;
    reg [127:0] memory[0:16383],expected[0:16383];
    reg [63:0] gold[0:32767];
    reg seen[0:32767],stored[0:16383];
    reg [3:0] held;
    reg [11:0] saved_row;
    reg saved_store;
    reg [511:0] saved_data;
    reg [31:0] rnd=32'h7d9a01cf;
    integer m,k,n,h,flags,a,w,b,y,in_lines,words,stall;
    integer fd,total,ok,t,i,j,q,pos,qty,idx,start,accepted,all_writes,all_reads;
    integer clock_count,count,stamp,attempt;
    assign grant=request & (stall ? rnd[11:8] : 4'hf);
    bf_n75 #(.LG(LG)) dut(
        .clk(clk),.reset(reset),.relaunch(1'b0),.cs(cs),.wr(wr),.host(1'b1),
        .regno(regno),.payload(payload),.lanes(4'hf),.result(result),.bad(bad),
        .busy(busy),.irq(irq),.request(request),.store(store),.row(row),
        .stream_ok(),.stream_commit(),.stream_error(),.input_bytes(),.output_bytes(),.output_row(),.first_panel(),.weight_row(),
        .put(),.put_row(),.put_grant(4'd0),
        .wdata(wdata),.grant(grant),.values(values),.events(events),.quant(quant),.hidden(hidden)
    );
    always #5 clk=!clk;
    always @(posedge clk)begin
        rnd<={rnd[30:0],rnd[31]^rnd[21]^rnd[1]^rnd[0]};
        if(!busy)held<=0;
        else begin
            if((^request)===1'bx)$fatal(1,"X request");
            if(held && ((request & held)!==held || row!==saved_row || store!==saved_store ||
                        (store && wdata!==saved_data)))$fatal(1,"unstable blocked row");
            held<=request & ~grant;saved_row<=row;saved_store<=store;saved_data<=wdata;
            for(j=0;j<4;j=j+1)begin
                values[j*128+:128]<=128'bx;
                idx=4*row+j;
                if(grant[j])begin
                    if(store)begin
                        if(idx<y/16 || idx>=(y/16+words/4) || stored[idx])
                            $fatal(1,"line %d duplicate or outside output",idx);
                        stored[idx]=1;
                        memory[idx]<=wdata[j*128+:128];all_writes=all_writes+1;
                    end else begin
                        if(idx>=in_lines)$fatal(1,"read outside tensor %d",idx);
                        values[j*128+:128]<=memory[idx];all_reads=all_reads+1;
                    end
                end
                if(quant && events[108:96]+j<m)begin
                    pos=(events[108:96]+j)*((h+7)/8)+events[111:109];
                    if(seen[pos] || hidden[j*64+:64]!==gold[pos])
                        $fatal(1,"case %0d hidden %0d got %h want %h",t,pos,hidden[j*64+:64],gold[pos]);
                    seen[pos]=1;qty=qty+1;
                end else if(quant && hidden[j*64+:64]!==0)$fatal(1,"nonzero hidden tail");
            end
        end
    end
    task send(input [5:0] r,input [31:0] data);
        begin
            cs=1;regno=r;payload=data;
            #1;if(bad!==0)$fatal(1,"case %0d rejected reg %d data %h",t,r,data);
            @(negedge clk);cs=0;
        end
    endtask
    initial begin
        fd=$fopen("generated/n75-vectors.txt","r");
        if(!fd || $fscanf(fd,"%d",total)!=1)$fatal(1,"missing vectors");
        repeat(3)@(negedge clk);reset=0;
        for(t=0;t<total;t=t+1)begin
            ok=$fscanf(fd,"%d%d%d%d%d%d%d%d%d%d%d%d",m,k,n,h,flags,a,w,b,y,in_lines,words,stall);
            if(ok!=12)$fatal(1,"missing descriptor");
            for(i=0;i<in_lines;i=i+1)if($fscanf(fd,"%h",memory[i])!=1)$fatal(1,"input");
            for(i=0;i<words/4;i=i+1)if($fscanf(fd,"%h",expected[i])!=1)$fatal(1,"scores");
            count=m*((h+7)/8);
            for(i=0;i<count;i=i+1)if($fscanf(fd,"%h",gold[i])!=1)$fatal(1,"activation");
            send(3,8);send(6,flags|8);send(7,{k[15:0],m[15:0]});send(8,{h[15:0],n[15:0]});
            send(9,a);send(10,w);send(11,b);send(12,y);
            for(attempt=0;attempt<2;attempt=attempt+1)begin
                for(i=0;i<count;i=i+1)seen[i]=0;
                for(i=0;i<words/4;i=i+1)begin stored[y/16+i]=0;memory[y/16+i]='x;end
                qty=0;all_writes=0;all_reads=0;clock_count=0;
                send(3,attempt ? 32 : 1);
                while(busy===1 && clock_count<250000)begin
                    @(negedge clk);clock_count=clock_count+1;
                end
                if(irq!==1 || dut.fault!==0 || dut.clocks!==clock_count || dut.reads!==all_reads ||
                   dut.writes!==all_writes || all_writes!=words/4 || qty!=count)
                    $fatal(1,"case %0d clock %0d fault %d H %d/%d W %d/%d",t,clock_count,dut.fault,qty,count,all_writes,words/4);
                for(i=0;i<words/4;i=i+1)begin
                    q=y/16+i;
                    if(flags[0] && i%3==2)begin
                        stamp=memory[q][127:96];
                        if((^stamp)===1'bx || stamp>clock_count || stamp<0 || (stamp!=0)!=expected[i][96])
                            $fatal(1,"invalid stamp");
                        memory[q][127:96]=expected[i][127:96];
                    end
                    if(memory[q]!==expected[i])$fatal(1,"case %0d line %0d got %h want %h",t,i,memory[q],expected[i]);
                end
                $display("PASS R%0d case %0d %0dx%0dx%0dx%0d warm %0d cycles %0d steps %0d reads %0d writes %0d wait %0d",
                    R,t,m,k,h,n,attempt,clock_count,dut.issues,dut.reads,dut.writes,dut.waits);
                send(3,2);
                if(irq!==0)$fatal(1,"ack");
            end
        end
        $fclose(fd);$finish;
    end
endmodule
