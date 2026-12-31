// Two synchronous 8 KiB operand files, one 16-byte fill and one read each.
// Every committed dot enters the same ordered reduction pipe. A narrow
// implementation reads each pair only once and sends four pieces through
// that pipe. Consecutive writes to the same accumulator are intentional.
module bf_q8_vector #(parameter integer BIG=1)(
    input wire clk,reset,clear,input wire [8:0] index,
    input wire load,bank,input wire [8:0] slot,input wire [127:0] line,
    input wire issue,first,seed,input wire [5:0] dst,
    input wire [8:0] left,right,input wire [31:0] scalar,
    input wire [5:0] sel,output wire [31:0] value,summary,
    output wire ready,busy,hazard
);
    localparam integer W=BIG ? 16 : 4;
    (* ram_style="block" *) reg [127:0] xs[0:511],ys[0:511];
    (* ram_style="distributed" *) reg [31:0] accum[0:63];
    reg [127:0] x,y;
    reg [31:0] reduction;
    wire [8:0] wslot=clear ? index : slot;
    wire [127:0] data=clear ? 128'd0 : line;
    always @(posedge clk)begin
        if(clear || (load && !bank))xs[wslot]<=data;
        if(clear || (load && bank))ys[wslot]<=data;
        if(issue)begin x<=xs[left];y<=ys[right];end
        if(reset)reduction<=0;
        else if(load && !bank)reduction<=line[31:0]|line[63:32]|line[95:64]|line[127:96]|
            (slot==0 ? 32'd0 : reduction);
    end
    assign summary=reduction;

    reg [1:0] phase;
    reg valid,zero;
    reg [5:0] tag;
    assign ready=BIG || phase==0;
    always @(posedge clk)begin
        if(reset)begin phase<=0;valid<=0;end
        else begin
            valid<=issue || !ready;
            phase<=BIG ? 0 : issue ? 3 : ready ? 0 : phase-1'b1;
            zero<=issue && first;
            if(issue)tag<=dst;
        end
    end
    // Product, four-lane subtotal, and final tree stages. Widths include
    // (-128)*(-128) on every lane. Sign extension precedes each reduction.
    wire [W*8-1:0] u,v;
    generate if(BIG)begin: wide
        assign u=x;
        assign v=y;
    end else begin: folded
        wire [1:0] part=2'd3-phase;
        assign u=part==0 ? x[31:0] : part==1 ? x[63:32] : part==2 ? x[95:64] : x[127:96];
        assign v=part==0 ? y[31:0] : part==1 ? y[63:32] : part==2 ? y[95:64] : y[127:96];
    end endgenerate
    wire [319:0] products;
    wire [79:0] sums;
    genvar j;
    generate for(j=0;j<16;j=j+1)begin: lane
        if(j<W)begin: active
            (* use_dsp="yes" *) reg signed [15:0] product;
            always @(posedge clk)if(valid)
                product<=$signed(u[8*j+:8])*$signed(v[8*j+:8]);
            assign products[20*j+:20]={{4{product[15]}},product};
        end else assign products[20*j+:20]=20'd0;
    end
    for(j=0;j<4;j=j+1)begin: group
        reg [19:0] partial;
        always @(posedge clk)partial<=(products[j*80+:20]+products[j*80+20+:20])+
                                     (products[j*80+40+:20]+products[j*80+60+:20]);
        assign sums[20*j+:20]=partial;
    end endgenerate
    reg [19:0] total;
    reg [2:0] live,replace_acc;
    reg [5:0] p,s,z;
    always @(posedge clk)begin
        live<=reset ? 3'b000 : {live[1:0],valid};
        replace_acc<={replace_acc[1:0],zero};
        p<=tag;s<=p;z<=s;
        total<=(sums[19:0]+sums[39:20])+(sums[59:40]+sums[79:60]);
    end
    assign busy=valid || |live;
    assign hazard=(valid && tag==sel) || (live[0] && p==sel) ||
                  (live[1] && s==sel) || (live[2] && z==sel);
    assign value=accum[sel];
    wire [31:0] next_acc=(replace_acc[2] ? 32'd0 : accum[z])+{{12{total[19]}},total};
    // The decode stage drains pending writes before accepting VSEED.
    wire [5:0] address=clear ? index[5:0] : seed ? sel : z;
    always @(posedge clk)if((clear && index<64) || seed || (live[2] && !reset))
        accum[address]<=clear ? 32'd0 : seed ? scalar : next_acc;
endmodule
