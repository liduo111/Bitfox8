// Scalar requests use a blocking ready/data contract. The initiator
// keeps all request fields stable through ready. All stores write through
// to SRAM. Atomic replies are never allocated. A simultaneous cache hit
// linearizes BEFORE a store or atomic accepted on the same edge.
//
// Each core has a 32 x 16 B L1 in front of the shared slices. There is
// one data write port. Invalidation acts on validity only, in parallel,
// including on the very edge a previously issued fill comes back.
module bf_m76_l1 #(parameter integer ENABLE=1)(
    input wire clk,reset,lookup,fill,input wire [2:0] bank,input wire [10:0] row,
    input wire [127:0] data,input wire [7:0] invalidate,rmw,
    input wire [87:0] victim,modified,output wire hit,output wire [127:0] value
);
    generate if(ENABLE!=0)begin: active
        wire [4:0] index={row[1:0],bank};
        (* ram_style="distributed" *) reg [127:0] lines[0:31];
        reg [31:0] present;
        reg [8:0] tags[0:31];
        always @(posedge clk)if(fill)lines[index]<=data;
        genvar j;
        for(j=0;j<32;j=j+1)begin: entry
            localparam integer B=j%8;
            wire install=fill && index==j;
            wire [10:0] key={install ? row[10:2] : tags[j],j[4:3]};
            wire drop=(invalidate[B] && victim[B*11+:11]==key) ||
                      (rmw[B] && modified[B*11+:11]==key);
            always @(posedge clk)begin
                if(install)tags[j]<=row[10:2];
                if(reset || drop)present[j]<=0;
                else if(install)present[j]<=1;
            end
        end
        assign hit=lookup && present[index] && tags[index]==row[10:2];
        assign value=lines[index];
    end else begin: bypass
        assign hit=0;
        assign value=0;
    end endgenerate
endmodule

// Each bank owns a slice of a 4 KiB scalar L2. Accelerator streams bypass
// allocation. Their writes snoop the same tags. A lookup shares the miss
// path's one-cycle return register, leaving the BRAM port free on a hit.
// The fill bypass also handles back-to-back requests for the same line.
module bf_m76_l2 #(parameter integer ENABLE=1)(
    input wire clk,reset,input wire [3:0] want,input wire [7:0] cop,
    input wire [63:0] cword,input wire [127:0] cdin,input wire [15:0] cbe,
    output wire [3:0] accepted,output reg [3:0] returning,allocate,output wire [3:0] hit,
    output wire [127:0] response,
    output wire rd,wr,output wire [1:0] op,field,output wire [10:0] row,
    output wire [31:0] operand,output wire [15:0] be,
    input wire rgrant,wgrant,input wire [127:0] data,
    input wire invalidate,rmw,input wire [10:0] victim,modified
);
    wire [3:0] first;
    wire [15:0] word_address;
    wire [3:0] lanes;
    wire serve;
    bf_m76_rr #(.N(4)) pick(clk,reset,serve,want,first);
    bf_m76_select #(.N(4),.W(16)) address(first,cword,word_address);
    bf_m76_select #(.N(4),.W(32)) arg(first,cdin,operand);
    bf_m76_select #(.N(4),.W(2)) kind(first,cop,op);
    bf_m76_select #(.N(4),.W(4)) mask(first,cbe,lanes);
    assign field=word_address[1:0];
    assign row=word_address[15:5];
    assign be={12'd0,lanes}<<{field,2'b00};
    wire load=(|want) && op==0;
    wire local_hit;
    assign rd=(|want) && op!=1 && !local_hit;
    assign wr=(|want) && op==1;
    assign serve=local_hit || rgrant || wgrant;
    wire [3:0] clients;
    genvar i;
    generate for(i=0;i<4;i=i+1)begin: combine
        assign clients[i]=first[i] || (load && want[i] && cop[i*2+:2]==0 &&
                                      cword[i*16+5+:11]==row);
    end endgenerate
    assign accepted=serve ? clients : 0;
    assign hit=local_hit ? clients : 0;
    // A hit can coincide with a same-line store or atomic. Return the
    // old value in program order but do not re-install it one tick later.
    wire killed=(invalidate && victim==row) || (rmw && modified==row);
    always @(posedge clk)begin
        returning<=reset || wr ? 4'd0 : accepted;
        allocate<=!reset && load && !killed ? accepted : 4'd0;
    end

    generate if(ENABLE!=0)begin: active
        (* ram_style="distributed" *) reg [127:0] lines[0:31];
        (* ram_style="distributed" *) reg [5:0] tags[0:31];
        reg [31:0] present;
        reg fill,cached;
        reg [10:0] previous;
        reg [127:0] saved;
        wire [4:0] idx=row[4:0];
        wire forwarding=fill && previous==row;
        assign local_hit=load && (forwarding || (present[idx] && tags[idx]==row[10:5]));
        assign response=cached ? saved : data;
        wire [4:0] target=previous[4:0];
        // Check the incoming tag on replacement. A snoop of the evicted
        // line must not invalidate a different line being installed.
        wire [5:0] vt=fill && victim[4:0]==target ? previous[10:5] : tags[victim[4:0]];
        wire [5:0] mt=fill && modified[4:0]==target ? previous[10:5] : tags[modified[4:0]];
        wire [31:0] remove_store=invalidate && victim[10:5]==vt ? 32'd1<<victim[4:0] : 0;
        wire [31:0] remove_atomic=rmw && modified[10:5]==mt ? 32'd1<<modified[4:0] : 0;
        always @(posedge clk)begin
            fill<=!reset && load && rgrant;
            if(load && rgrant)previous<=row;
            cached<=local_hit;
            if(local_hit)saved<=forwarding ? data : lines[idx];
            if(fill)begin
                tags[target]<=previous[10:5];
                lines[target]<=data;
            end
            if(reset)present<=0;
            else present<=(present | (fill ? 32'd1<<target : 0)) & ~(remove_store | remove_atomic);
        end
    end else begin: bypass
        assign local_hit=0;
        assign response=data;
    end endgenerate
endmodule
