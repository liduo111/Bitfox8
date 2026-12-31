// M76 arbitration and steering. The pointer advances only for the primary
// winner. Secondary (identical read) deliveries never steal the next turn.
module bf_m76_rr #(parameter integer N=10)(
    input wire clk,reset,advance,input wire [N-1:0] request,output wire [N-1:0] one
);
    localparam [N-1:0] UNIT={{(N-1){1'b0}},1'b1};
    reg [N-1:0] mask;
    wire [N-1:0] masked=request & mask;
    wire [N-1:0] eligible=|masked ? masked : request;
    assign one=eligible & (~eligible+UNIT);
    always @(posedge clk)begin
        if(reset)mask<={N{1'b1}};
        else if(advance)mask<=~(one | (one-UNIT));
    end
endmodule

module bf_m76_mux4 #(parameter integer W=128)(
    input wire a,b,input wire [4*W-1:0] d,output wire [W-1:0] q
);
    assign q=b ? (a ? d[3*W+:W] : d[2*W+:W]) :
                 (a ? d[W+:W] : d[0+:W]);
endmodule

// The two wide crossbars have an unambiguous one-hot grant. Encode
// two groups of four independently and combine their results with the
// final two possible sources. Each 4:1 selection fits a 6-input table.
// The idle bus is don't-care, always qualified by the separate grant.
module bf_m76_select #(parameter integer N=10,W=128)(
    input wire [N-1:0] sel,input wire [N*W-1:0] din,output wire [W-1:0] dout
);
    genvar j;
    generate if((N==8 || N==10) && W>=11)begin: wide
        wire [2*W-1:0] groups;
        for(j=0;j<2;j=j+1)begin: choice
            wire [3:0] g=sel[4*j+:4];
            wire a=g[3] || g[1];
            wire b=g[3] || g[2];
            bf_m76_mux4 #(.W(W)) mux(a,b,din[4*j*W+:4*W],groups[j*W+:W]);
        end
        if(N==8)assign dout=|sel[7:4] ? groups[W+:W] : groups[0+:W];
        else begin: ten
            wire top=|sel[9:8];
            wire next=sel[9] || (|sel[7:4]);
            bf_m76_mux4 #(.W(W)) mux(next,top,{din[8*W+:2*W],groups},dout);
        end
    end else begin: narrow_mux
        reg [W-1:0] v;
        integer i;
        always @* begin
            v=0;
            for(i=0;i<N;i=i+1)v=v | (sel[i] ? din[i*W+:W] : {W{1'b0}});
        end
        assign dout=v;
    end endgenerate
endmodule

// The row is unchanged. XOR is its own inverse, so an aligned 128-byte
// vector always visits all eight banks, even at the top of the aperture.
module bf_m76_map #(parameter integer HASH=1)(
    input wire [10:0] row,output wire [2:0] skew
);
    // Every sliding three-column window of the line-to-bank map
    // spans all eight banks. At most six row inputs per skew bit.
    wire lo=row[0]^row[2]^row[3]^row[6]^row[7]^row[8];
    wire mid=row[0]^row[1]^row[3]^row[5]^row[8]^row[9];
    wire hi=row[2]^row[4]^row[6]^row[8]^row[10];
    assign skew=HASH==0 ? 3'd0 : {hi,mid,lo};
endmodule

// A four-lane shuffle has two control bits and four possible sources
// per result bit. Keep it local to exploit six-input logic tables.
module bf_m76_quad #(parameter integer W=128)(
    input wire [1:0] skew,input wire [4*W-1:0] din,output wire [4*W-1:0] dout
);
    genvar j;
    generate for(j=0;j<4;j=j+1)begin: lane
        assign dout[j*W+:W]=skew[1] ?
            (skew[0] ? din[(j^3)*W+:W] : din[(j^2)*W+:W]) :
            (skew[0] ? din[(j^1)*W+:W] : din[j*W+:W]);
    end endgenerate
endmodule

module bf_m76_permute #(parameter integer W=128)(
    input wire [2:0] skew,input wire [8*W-1:0] din,output wire [8*W-1:0] dout
);
    wire [8*W-1:0] y;
    bf_m76_quad #(.W(W)) low(skew[1:0],din[0+:4*W],y[0+:4*W]);
    bf_m76_quad #(.W(W)) high(skew[1:0],din[4*W+:4*W],y[4*W+:4*W]);
    assign dout=skew[2] ? {y[0+:4*W],y[4*W+:4*W]} : y;
endmodule

// One independent read and one independent write vector. A 64-byte
// endpoint selects a half-row. Duplicate the data into both halves so
// steering in that direction needs only the low two permutation bits.
// Each lane is a separate transaction. Keep unaccepted lanes asserted.
module bf_m76_vector #(parameter integer L=4,HASH=1)(
    input wire clk,input wire [L-1:0] rd,wr,
    input wire [10:0] rrow,wrow,input wire rhalf,whalf,
    input wire [16*L-1:0] be,input wire [128*L-1:0] data,
    output wire [L-1:0] rtake,wtake,output wire [128*L-1:0] value,
    output wire [7:0] rreq,wreq,output wire [127:0] bytes,output wire [1023:0] payload,
    input wire [7:0] racc,wacc,input wire [1023:0] q
);
    wire [2:0] rh,wh;
    bf_m76_map #(.HASH(HASH)) read_hash(rrow,rh),write_hash(wrow,wh);
    wire [2:0] rs=rh^{rhalf,2'd0};
    wire [2:0] ws=wh^{whalf,2'd0};
    reg [2:0] back;
    always @(posedge clk)if(|racc)back<=rs;
    wire [7:0] rg,wg;
    bf_m76_permute #(.W(1)) read_enable(rs,{{(8-L){1'b0}},rd},rreq);
    bf_m76_permute #(.W(1)) write_enable(ws,{{(8-L){1'b0}},wr},wreq);
    bf_m76_permute #(.W(1)) read_ack(rs,racc,rg);
    bf_m76_permute #(.W(1)) write_ack(ws,wacc,wg);
    generate if(L==4)begin: half_width
        wire [511:0] words;
        wire [63:0] strobe;
        wire [511:0] half_row=back[2] ? q[1023:512] : q[511:0];
        bf_m76_quad #(.W(16)) strobes(ws[1:0],be,strobe);
        bf_m76_quad forward(ws[1:0],data,words);
        bf_m76_quad returning(back[1:0],half_row,value);
        assign payload={2{words}};
        assign bytes={2{strobe}};
    end else begin: full_width
        bf_m76_permute #(.W(16)) strobe(ws,be,bytes);
        bf_m76_permute forward(ws,data,payload);
        bf_m76_permute returning(back,q,value);
    end endgenerate
    assign rtake=rg[L-1:0];
    assign wtake=wg[L-1:0];
endmodule
