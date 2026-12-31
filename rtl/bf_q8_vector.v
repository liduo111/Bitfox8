// Two synchronous 8 KiB operand files, one 16-byte fill and one read each.
// Every committed dot enters the same ordered reduction pipe. A narrow
// implementation reads each pair only once and sends four pieces through
// that pipe. Consecutive writes to the same accumulator are intentional.
module bf_q8_vector #(parameter integer BIG=1)(
    input wire clk,reset,clear,input wire [8:0] index,
    input wire load,bank,input wire [8:0] slot,input wire [127:0] line,
    input wire issue,first,seed,set_base,with_base,input wire [5:0] dst,
    input wire [8:0] left,right,input wire [31:0] scalar,
    input wire scalar_req,input wire [31:0] a,b,output reg scalar_done,output wire [31:0] scalar_result,
    input wire [5:0] sel,input wire quad,input wire [1:0] scale,output wire [31:0] value,summary,packed_bytes,
    output wire ready,busy,hazard
);
    localparam integer W=BIG ? 16 : 4;
    (* ram_style="block" *) reg [127:0] xs[0:511],ys[0:511];
    (* ram_style="distributed" *) reg [31:0] bias[0:63];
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
    reg valid,zero,biased;
    reg [5:0] tag;
    assign ready=BIG || phase==0;
    always @(posedge clk)begin
        if(reset)begin phase<=0;valid<=0;end
        else begin
            valid<=issue || !ready;
            phase<=BIG ? 0 : issue ? 3 : ready ? 0 : phase-1'b1;
            zero<=issue && first;
            biased<=issue && with_base;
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
    // DOT8 borrows the bottom four multipliers during a free product
    // slot. Older vector sums can keep moving towards writeback.
    wire borrow=scalar_req && !valid && !scalar_done;
    always @(posedge clk)scalar_done<=borrow && !reset;
    wire [19:0] low=(products[19:0]+products[39:20])+(products[59:40]+products[79:60]);
    assign scalar_result=scalar+{{12{low[19]}},low};
    genvar j;
    generate for(j=0;j<16;j=j+1)begin: lane
        if(j<W)begin: active
            (* use_dsp="yes" *) reg signed [15:0] product;
            if(j<4)begin: shared_lane
                wire [7:0] vx=borrow ? a[8*j+:8] : u[8*j+:8];
                wire [7:0] vy=borrow ? b[8*j+:8] : v[8*j+:8];
                always @(posedge clk)if(valid || borrow)product<=$signed(vx)*$signed(vy);
            end else begin: upper_lane
                always @(posedge clk)if(valid)
                    product<=$signed(u[8*j+:8])*$signed(v[8*j+:8]);
            end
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
    reg [2:0] live,replace_acc,add_base;
    reg [5:0] p,s,z;
    always @(posedge clk)begin
        live<=reset ? 3'b000 : {live[1:0],valid};
        replace_acc<={replace_acc[1:0],zero};
        add_base<={add_base[1:0],biased};
        p<=tag;s<=p;z<=s;
        total<=(sums[19:0]+sums[39:20])+(sums[59:40]+sums[79:60]);
    end
    assign busy=valid || |live;
    wire [5:0] match=quad ? 6'h3c : 6'h3f;
    assign hazard=(valid && (tag & match)==sel) || (live[0] && (p & match)==sel) ||
                  (live[1] && (s & match)==sel) || (live[2] && (z & match)==sel);
    // Four interleaved accumulator banks expose an aligned group without
    // replicating a 64-entry file. VQ4 rounds positive values, then clips.
    wire [127:0] previous,selected;
    wire [31:0] old;
    function [31:0] pick;
        input [1:0] which;
        input [127:0] bus;
        begin
            case(which)
                0:pick=bus[31:0];
                1:pick=bus[63:32];
                2:pick=bus[95:64];
                default:pick=bus[127:96];
            endcase
        end
    endfunction
    assign old=pick(z[1:0],previous);
    assign value=pick(sel[1:0],selected);
    wire [31:0] origin=add_base[2] ? bias[z] : replace_acc[2] ? 32'd0 : old;
    wire [31:0] next_acc=origin+{{12{total[19]}},total};
    // The decode stage drains pending writes before accepting VSEED/VBIAS.
    wire [5:0] address=clear ? index[5:0] : seed ? sel : z;
    wire write=(clear && index<64) || seed || (live[2] && !reset);
    always @(posedge clk)if((clear && index<64) || set_base)
        bias[clear ? index[5:0] : sel]<=clear ? 32'd0 : scalar;
    generate for(j=0;j<4;j=j+1)begin: interleave
        (* ram_style="distributed" *) reg [31:0] accum[0:15];
        always @(posedge clk)if(write && address[1:0]==j)
            accum[address[5:2]]<=clear ? 32'd0 : seed ? scalar : next_acc;
        assign previous[32*j+:32]=accum[z[5:2]];
        wire [31:0] item=accum[sel[5:2]];
        assign selected[32*j+:32]=item;
        // 0,1,2 choose shifts 9,8,7. Select the rounding bit and seven
        // output bits together, retaining every old overflow bit.
        wire [7:0] slice=scale==2 ? item[13:6] : scale==1 ? item[14:7] : item[15:8];
        wire large_value=|item[30:16] || (scale!=0 && item[15]) || (scale==2 && item[14]);
        wire [7:0] rounded={1'b0,slice[7:1]}+slice[0];
        assign packed_bytes[8*j+:8]=item[31] ? 8'd0 :
            large_value || rounded[7] ? 8'd127 : rounded;
    end endgenerate
endmodule
