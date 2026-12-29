// N75 signed INT8 output-stationary array. Each pair produces TWO
// independent length-eight dot products from eight 25 x 8 multiplies.
// Packing once per column pair shares the pre-adders across all rows.
module bf_n75_pair(
    input wire clk, input wire [4:0] step,
    input wire first, input wire [63:0] a, input wire [199:0] weights,
    output reg [23:0] lo,hi
);
    // P = A * (65536 * Bh + Bl).  Both products fit signed 16 bits.
    // P[31:16] is one too small exactly when P[15] is set.  Count
    // those borrows alongside the tree instead of using eight adders.
    wire [31:0] p[0:7];
    wire [16:0] l2[0:3],h2[0:3];
    wire [1:0] c2[0:3];
    wire [17:0] l4[0:1],h4[0:1];
    wire [2:0] c4[0:1];
    genvar i;
    generate
        for(i=0;i<8;i=i+1)begin: product
            reg signed [31:0] q;
            wire signed [7:0] x=a[8*i+:8];
            wire signed [24:0] y=weights[25*i+:25];
            always @(posedge clk)if(step[0])q<=x*y;
            assign p[i]=q;
        end
        for(i=0;i<4;i=i+1)begin: first_sum
            reg [16:0] l,h;
            reg [1:0] c;
            wire [31:0] u=p[2*i],v=p[2*i+1];
            always @(posedge clk)if(step[1])begin
                l<={u[15],u[15:0]}+{v[15],v[15:0]};
                h<={u[31],u[31:16]}+{v[31],v[31:16]};
                c<={1'b0,u[15]}+{1'b0,v[15]};
            end
            assign l2[i]=l;assign h2[i]=h;assign c2[i]=c;
        end
        for(i=0;i<2;i=i+1)begin: second_sum
            reg [17:0] l,h;
            reg [2:0] c;
            always @(posedge clk)if(step[2])begin
                l<={l2[2*i][16],l2[2*i]}+{l2[2*i+1][16],l2[2*i+1]};
                h<={h2[2*i][16],h2[2*i]}+{h2[2*i+1][16],h2[2*i+1]};
                c<={1'b0,c2[2*i]}+{1'b0,c2[2*i+1]};
            end
            assign l4[i]=l;assign h4[i]=h;assign c4[i]=c;
        end
    endgenerate
    // A 24-bit accumulator covers all 256 products including 256 * 16384.
    reg [18:0] l8,h8;
    reg [3:0] c8;
    always @(posedge clk)begin
        if(step[3])begin
            l8<={l4[0][17],l4[0]}+{l4[1][17],l4[1]};
            h8<={h4[0][17],h4[0]}+{h4[1][17],h4[1]};
            c8<={1'b0,c4[0]}+{1'b0,c4[1]};
        end
        if(step[4])begin
            lo<=(first ? 24'd0 : lo)+{{5{l8[18]}},l8};
            hi<=(first ? 24'd0 : hi)+{{5{h8[18]}},h8}+{20'd0,c8};
        end
    end
endmodule

// A single issue feeds R rows, eight columns and eight consecutive K
// positions. Input rows already have their final, partial K vector masked.
// A seven-edge pipe carries the exact destination and tile boundary tags.
module bf_n75_array #(parameter integer R=16, TAG=32)(
    input wire clk,live,fire,first,last, input wire [TAG-1:0] tag,
    input wire [R*64-1:0] left, input wire [511:0] right,
    output wire valid,output wire [TAG-1:0] dest,output wire [R*192-1:0] sums
);
    reg [6:0] token,stop;
    // An abort can leave an old enable in flight. Quiesce every DSP
    // stage on the very first inactive edge as well as clearing tags.
    wire [5:0] advance=live ? token[5:0] : 6'd0;
    reg [5:0] start;
    reg [TAG-1:0] path[0:6];
    integer k;
    always @(posedge clk)begin
        token<=live ? {token[5:0],fire} : 7'd0;
        stop<={stop[5:0],last};
        start<={start[4:0],first};
        if(fire)path[0]<=tag;
        for(k=1;k<7;k=k+1)if(advance[k-1])path[k]<=path[k-1];
    end
    assign valid=live && token[6] && stop[6];
    assign dest=path[6];
    wire [199:0] b[0:3];
    genvar j,t,i;
    generate
        for(j=0;j<4;j=j+1)begin: pair_column
            for(t=0;t<8;t=t+1)begin: k_axis
                reg [7:0] l,h;
                reg [24:0] combo;
                always @(posedge clk)begin
                    if(fire)begin
                        l<=right[128*j+8*t+:8];
                        h<=right[128*j+64+8*t+:8];
                    end
                    if(advance[0])combo<={h[7],h,16'd0}+{{17{l[7]}},l};
                end
                assign b[j][25*t+:25]=combo;
            end
        end
        for(i=0;i<R;i=i+1)begin: row
            reg [63:0] x0,x1;
            always @(posedge clk)begin
                if(fire)x0<=left[i*64+:64];
                if(advance[0])x1<=x0;
            end
            for(j=0;j<4;j=j+1)begin: pair
                bf_n75_pair mac(
                    .clk(clk),.step(advance[5:1]),.first(start[5]),.a(x1),.weights(b[j]),
                    .lo(sums[i*192+j*48+:24]),.hi(sums[i*192+j*48+24+:24])
                );
            end
        end
    endgenerate
endmodule
