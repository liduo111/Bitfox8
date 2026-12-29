// N75 weight station and activation stream. One 64-byte XMEM row can
// arrive per cycle. A two-panel ring decouples input from issue, and
// each weight group becomes executable as soon as its last byte arrives.
module bf_n75_store #(parameter integer LG=4,R=1<<LG)(
    input wire clk,live,digit,warm,bias,
    input wire [12:0] m,input wire [7:0] n,input wire [3:0] gh,
    input wire [2:0] chunks,input wire [11:0] abase,wbase,bbase,
    input wire [12:0] released,
    output wire preload,read,output wire [11:0] raddr,
    input wire rfire,reply,input wire [511:0] rdata,
    input wire lookup,bank,input wire [3:0] grp,bgrp,
    input wire [4:0] step,input wire [7:0] kmask, input wire [2:0] last_lane,
    output reg [12:0] available,output reg [4:0] groups,
    output wire [R*64-1:0] left,output wire [R-1:0] nonzero,
    output wire [511:0] right,output wire [255:0] offsets,
    output wire [1:0] error
);
    localparam [2:0] FIRST=0,HEADER=1,BIAS=2,ONE=3,TWO=4,STREAM=5;
    reg [2:0] phase,kind;
    reg [12:0] arow;
    reg [1:0] chunk;
    reg [7:0] col;
    reg [11:0] a_addr,w_addr;
    // The compact BXF9 layout has a 16-byte header, tightly packed
    // matrices and an aligned bias vector. The generic ABI uses one
    // 64-byte padded row per chunk, H rounded up to a group of eight.
    wire [7:0] padded_h={1'd0,gh,3'd0};
    wire [7:0] cols=padded_h+n;
    wire [7:0] rows1=gh!=0 ? padded_h : n;
    wire activations=phase==FIRST || phase==STREAM;
    wire [2:0] start_weights=bias ? BIAS : ONE;
    wire last_chunk=phase==TWO || {1'b0,chunk}+3'd1==chunks;
    wire end_group=col[2:0]==7 || col+8'd1==(phase==ONE ? rows1 : cols);
    wire [12:0] window=released+(13'd2<<LG);
    assign preload=phase!=STREAM;
    assign read=live && (!activations || (arow<m && arow<window));
    assign raddr=activations ? a_addr : phase==BIAS ? bbase+{9'd0,col[2:0]} :
                 phase==HEADER ? {7'd0,col[4:0]} : w_addr;
    reg [LG:0] a_slot;
    reg [1:0] slice;
    reg [7:0] index;
    reg final_chunk,final_group;
    always @(posedge clk)begin
        if(!live)begin
            phase<=digit ? HEADER : warm ? STREAM : FIRST;
            arow<=0;chunk<=0;col<=0;a_addr<=abase;w_addr<=wbase;
        end else if(rfire)begin
            kind<=phase;a_slot<=arow[LG:0];slice<=chunk;index<=col;
            final_chunk<=last_chunk;final_group<=end_group;
            if(activations)begin
                a_addr<=a_addr+12'd1;
                chunk<=last_chunk ? 0 : chunk+2'd1;
                if(last_chunk)begin
                    arow<=arow+13'd1;
                    if(phase==FIRST && (arow==(13'd1<<LG)-13'd1 || arow+13'd1==m))phase<=start_weights;
                end
            end else if(phase==HEADER)begin
                col<=col+8'd1;
                if(col==30 || warm)phase<=STREAM;
            end else if(phase==BIAS)begin
                if({1'b0,col[2:0],4'd0}+8'd16>=cols)begin col<=0;phase<=ONE;end
                else col<=col+8'd1;
            end else begin
                w_addr<=w_addr+12'd1;
                chunk<=last_chunk ? 0 : chunk+2'd1;
                if(last_chunk)begin
                    col<=col+8'd1;
                    if(col+8'd1==cols)phase<=STREAM;
                    else if(col+8'd1==rows1)phase<=TWO;
                end
            end
        end
    end

    wire receiving=live && reply;
    wire input_we=receiving && (kind==FIRST || kind==STREAM);
    wire head=receiving && kind==HEADER;
    wire packed_w1=head && index>=1 && index<=24;
    wire packed_w2=head && index>=24 && index<=27;
    wire bias_we=receiving && (kind==BIAS || (kind==HEADER && index>=28));
    wire [2:0] bias_idx=digit ? index[2:0]-3'd4 : index[2:0];
    reg [511:0] biases[0:7];
    always @(posedge clk)if(bias_we)biases[bias_idx]<=rdata;
    wire [511:0] biases_q=biases[bgrp[3:1]];
    assign offsets=!bias ? 256'd0 : bgrp[0] ? biases_q[511:256] : biases_q[255:0];

    reg [383:0] tail;
    reg [1919:0] packed_rows;
    reg [3:0] unpack;
    wire unpacking=live && unpack<10;
    always @(posedge clk)begin
        if(!live)unpack<=10;
        else if(packed_w2 && index==27)unpack<=0;
        else if(unpacking)unpack<=unpack+4'd1;
        if(head && !warm)tail<=rdata[511:128];
        if(packed_w2)packed_rows<={rdata,packed_rows[1919:512]};
        else if(unpacking)packed_rows<={192'd0,packed_rows[1919:192]};
    end
    wire [511:0] wdata=unpacking ? {320'd0,packed_rows[191:0]} :
                       packed_w1 ? {rdata[127:0],tail} : rdata;
    wire [6:0] wrow=unpacking ? 7'd24+{3'd0,unpack} :
                    packed_w1 ? index[6:0]-7'd1 : index[6:0];
    wire normal_w=receiving && (kind==ONE || kind==TWO);
    wire weight_we=normal_w || packed_w1 || unpacking;
    wire [5:0] wpos={wrow[6:3],digit ? 2'd0 : slice};
    always @(posedge clk)begin
        if(!live)begin available<=0;groups<=warm ? 5'd16 : 5'd0;end
        else begin
            if(input_we && final_chunk)available<=available+13'd1;
            if((normal_w && final_chunk && final_group) ||
               (packed_w1 && index[2:0]==0) || (unpacking && (unpack==7 || unpack==9)))
                groups<=groups+5'd1;
        end
    end

    // Skew by row XOR fragment. A write of eight adjacent fragments
    // and a read of one fragment from each of eight rows both touch
    // every physical bank once. The same butterfly undoes the skew.
    // 8 x (512 x 64) is an exact fit for eight 36 Kb block RAMs.
    wire [511:0] win,bank_out,selected,ain;
    wire [4:0] slot={{(5-LG){1'b0}},a_slot[LG-1:0]};
    reg [2:0] fragment;
    reg [7:0] column_mask;
    reg [7:0] keep;
    always @(posedge clk)if(lookup)begin
        fragment<=step[2:0];column_mask<=8'hff>>(3'd7-last_lane);keep<=kmask;
    end
    bf_n75_permute w_pre(.din(wdata),.sel(wrow[2:0]),.dout(win));
    bf_n75_permute w_post(.din(bank_out),.sel(fragment),.dout(selected));
    bf_n75_permute a_pre(.din(rdata),.sel(slot[2:0]),.dout(ain));
    wire any_pixel=|rdata;
    wire [63:0] invalid;
    localparam integer SUB=LG==2 ? 2 : 3;
    localparam integer DEPTH=1<<(3+SUB);
    genvar i,j;
    generate
        for(j=0;j<64;j=j+1)begin: pixel
            assign invalid[j]=|rdata[8*j+6+:2];
        end
        for(i=0;i<8;i=i+1)begin: column
            (* ram_style="block" *) reg [63:0] weights[0:511];
            reg [63:0] data;
            always @(posedge clk)begin
                if(weight_we)weights[{wpos,wrow[2:0]}]<=win[i*64+:64];
                if(lookup)data<=weights[{grp,step[4:3],i[2:0]^step[2:0]}];
            end
            assign bank_out[i*64+:64]=data;
            for(j=0;j<8;j=j+1)begin: lane
                assign right[i*64+j*8+:8]=(keep[j] && column_mask[i]) ? selected[i*64+j*8+:8] : 8'd0;
            end
        end
        for(i=0;i<(R+7)/8;i=i+1)begin: strip
            wire [511:0] gathered,unskewed;
            for(j=0;j<8;j=j+1)begin: bank_ram
                (* ram_style="distributed" *) reg [63:0] samples[0:DEPTH-1];
                reg [63:0] data;
                always @(posedge clk)begin
                    if(input_we && slot[4:3]==i)
                        samples[{a_slot[LG],slice,slot[SUB-1:0]}]<=ain[j*64+:64];
                    if(lookup)data<=samples[{bank,step[4:3],j[SUB-1:0]^step[SUB-1:0]}];
                end
                assign gathered[j*64+:64]=data;
            end
            bf_n75_permute a_post(.din(gathered),.sel(fragment),.dout(unskewed));
            if(LG==2)begin: narrow
                assign left=unskewed[255:0];
            end else begin: full
                assign left[i*512+:512]=unskewed;
            end
        end
        for(i=0;i<R;i=i+1)begin: row
            reg bitmap[0:1];
            always @(posedge clk)if(input_we && a_slot[LG-1:0]==i)
                bitmap[a_slot[LG]]<=any_pixel;
            assign nonzero[i]=!digit || bitmap[bank];
        end
    endgenerate
    wire wrong=head && index==0 && (rdata[31:0]!=32'h39465842 || rdata[63:32]!={19'd0,m});
    assign error=wrong ? 2'd1 : digit && input_we && |invalid ? 2'd2 : 2'd0;
endmodule

// Three 2:1 mux layers, fixed 64-bit permutation, self-inverse.
module bf_n75_permute(input wire [511:0] din,input wire [2:0] sel,output wire [511:0] dout);
    wire [511:0] a,b;
    genvar i;
    generate for(i=0;i<8;i=i+1)begin: position
        assign a[64*i+:64]=sel[0] ? din[64*(i^1)+:64] : din[64*i+:64];
        assign b[64*i+:64]=sel[1] ? a[64*(i^2)+:64] : a[64*i+:64];
        assign dout[64*i+:64]=sel[2] ? b[64*(i^4)+:64] : b[64*i+:64];
    end endgenerate
endmodule
