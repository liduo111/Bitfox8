// M76 256 KiB memory and interconnect. Independent read / write planes.
// S0..3 blocking scalar, P0..5 paired 16 B, V0/1 64 B, T 128 B.
// Except for scalar ready/data, reads reply the clock after acceptance.
// Sources reserve response space. No lane is accepted twice implicitly.
module bf_m76_grid #(parameter integer HASH=1,CACHE_LEVEL=2)(
    input wire clk,reset,
    input wire [3:0] c_valid,input wire [7:0] c_op,input wire [63:0] c_word,
    input wire [15:0] c_be,input wire [127:0] c_din,
    output wire [3:0] c_ready,c_accept,c_reply,output wire [127:0] c_dout,
    output wire [3:0] l1_hit,l2_hit,output wire [511:0] c_lines,
    input wire [5:0] p_rd,p_wr,input wire [11:0] p_op,
    input wire [95:0] p_word,input wire [83:0] p_line,input wire [191:0] p_arg,
    input wire [95:0] p_be,input wire [767:0] p_data,
    output wire [5:0] p_rgrant,p_wgrant,output reg [5:0] p_reply,output wire [767:0] p_value,
    input wire [7:0] v_rd,v_wr,input wire [23:0] v_ra,v_wa,
    input wire [127:0] v_be,input wire [1023:0] v_data,
    output wire [7:0] v_rgrant,v_wgrant,output wire [1023:0] v_value,
    input wire [7:0] t_rd,t_wr,input wire [10:0] t_ra,t_wa,
    input wire [127:0] t_be,input wire [1023:0] t_data,
    output wire [7:0] t_rgrant,t_wgrant,output wire [1023:0] t_value,
    output wire [7:0] reading,writing,locked,merged,rmw
);
    wire [1023:0] returned,scalar_data;
    wire [7:0] invalidate;
    wire [87:0] victim,modified;
    wire [23:0] vr,vw,vg,vh;
    wire [383:0] enables;
    wire [3071:0] payload;
    wire [31:0] sc_grant,sc_ret,sc_hit,sc_fill;
    wire [47:0] rp,wp;
    wire [2:0] rbank[0:5],wbank[0:5],cbank[0:3];
    wire [65:0] ra,wa;
    wire [11:0] field;
    genvar i,j;
    generate for(i=0;i<2;i=i+1)begin: stream
        bf_m76_vector #(.HASH(HASH)) route(
            .clk(clk),.rd(v_rd[4*i+:4]),.wr(v_wr[4*i+:4]),
            .rrow(v_ra[12*i+1+:11]),.wrow(v_wa[12*i+1+:11]),
            .rhalf(v_ra[12*i]),.whalf(v_wa[12*i]),
            .be(v_be[64*i+:64]),.data(v_data[512*i+:512]),
            .rtake(v_rgrant[4*i+:4]),.wtake(v_wgrant[4*i+:4]),.value(v_value[512*i+:512]),
            .rreq(vr[8*i+:8]),.wreq(vw[8*i+:8]),.bytes(enables[128*i+:128]),
            .payload(payload[1024*i+:1024]),.racc(vg[8*i+:8]),.wacc(vh[8*i+:8]),.q(returned)
        );
    end endgenerate
    bf_m76_vector #(.L(8),.HASH(HASH)) tile(
        .clk(clk),.rd(t_rd),.wr(t_wr),.rrow(t_ra),.wrow(t_wa),.rhalf(1'b0),.whalf(1'b0),
        .be(t_be),.data(t_data),.rtake(t_rgrant),.wtake(t_wgrant),.value(t_value),
        .rreq(vr[23:16]),.wreq(vw[23:16]),.bytes(enables[383:256]),
        .payload(payload[3071:2048]),.racc(vg[23:16]),.wacc(vh[23:16]),.q(returned)
    );

    always @(posedge clk)p_reply<=p_rgrant;
    generate for(i=0;i<6;i=i+1)begin: pair
        wire [2:0] rh,wh;
        assign ra[11*i+:11]=p_word[16*i+5+:11];
        assign wa[11*i+:11]=p_line[14*i+3+:11];
        assign field[2*i+:2]=p_word[16*i+:2];
        bf_m76_map #(.HASH(HASH)) read_map(ra[11*i+:11],rh),write_map(wa[11*i+:11],wh);
        assign rbank[i]=p_word[16*i+2+:3]^rh;
        assign wbank[i]=p_line[14*i+:3]^wh;
        wire [7:0] rt,wt;
        reg [7:0] back;
        for(j=0;j<8;j=j+1)begin: transpose
            assign rt[j]=rp[6*j+i];
            assign wt[j]=wp[6*j+i];
        end
        always @(posedge clk)back<=rt;
        assign p_rgrant[i]=|rt;
        assign p_wgrant[i]=|wt;
        bf_m76_select #(.N(8)) response(back,returned,p_value[i*128+:128]);
    end endgenerate

    wire [3:0] miss;
    generate for(i=0;i<4;i=i+1)begin: core
        wire [7:0] take,reply,hit,alloc;
        for(j=0;j<8;j=j+1)begin: transpose
            assign take[j]=sc_grant[4*j+i];
            assign reply[j]=sc_ret[4*j+i];
            assign alloc[j]=sc_fill[4*j+i];
            assign hit[j]=sc_hit[4*j+i];
        end
        wire [2:0] hash;
        wire [10:0] row=c_word[16*i+5+:11];
        wire [1:0] op=c_op[2*i+:2];
        bf_m76_map #(.HASH(HASH)) map(row,hash);
        assign cbank[i]=c_word[16*i+2+:3]^hash;
        wire [127:0] recent,fill_data;
        wire valid=c_valid[i] && !reset && !c_reply[i];
        wire load=op==0;
        bf_m76_select #(.N(8)) refill(reply,scalar_data,fill_data);
        bf_m76_l1 #(.ENABLE(CACHE_LEVEL>=1 ? 1 : 0)) l1(
            .clk(clk),.reset(reset),.lookup(valid && load),.fill(|alloc),
            .bank(cbank[i]),.row(row),.data(fill_data),.invalidate(invalidate),.rmw(rmw),
            .victim(victim),.modified(modified),.hit(l1_hit[i]),.value(recent)
        );
        assign miss[i]=valid && !l1_hit[i];
        assign l2_hit[i]=|hit;
        assign c_accept[i]=l1_hit[i] || (|take);
        assign c_reply[i]=|reply;
        assign c_ready[i]=!reset && (l1_hit[i] || c_reply[i] || (op==1 && |take));
        wire [127:0] line=l1_hit[i] ? recent : fill_data;
        assign c_lines[128*i+:128]=line;
        wire [1:0] word_sel=c_word[16*i+:2];
        assign c_dout[32*i+:32]=word_sel==0 ? line[31:0] : word_sel==1 ? line[63:32] :
                                  word_sel==2 ? line[95:64] : line[127:96];
    end endgenerate

    generate for(i=0;i<8;i=i+1)begin: stripe
        wire [5:0] pr,pw;
        wire [3:0] want;
        for(j=0;j<6;j=j+1)begin: narrow_decode
            assign pr[j]=p_rd[j] && rbank[j]==i;
            assign pw[j]=p_wr[j] && wbank[j]==i;
        end
        for(j=0;j<4;j=j+1)begin: scalar_decode
            assign want[j]=miss[j] && cbank[j]==i;
        end
        wire sr,sw,sg,sh;
        wire [1:0] op,lane;
        wire [10:0] row;
        wire [31:0] arg;
        wire [15:0] mask;
        wire [127:0] q=returned[128*i+:128];
        bf_m76_l2 #(.ENABLE(CACHE_LEVEL>=2 ? 1 : 0)) slice(
            .clk(clk),.reset(reset),.want(want),.cop(c_op),.cword(c_word),.cdin(c_din),.cbe(c_be),
            .accepted(sc_grant[i*4+:4]),.returning(sc_ret[i*4+:4]),.hit(sc_hit[i*4+:4]),
            .allocate(sc_fill[i*4+:4]),
            .response(scalar_data[128*i+:128]),.rd(sr),.wr(sw),.op(op),.field(lane),
            .row(row),.operand(arg),.be(mask),.rgrant(sg),.wgrant(sh),.data(q),
            .invalidate(invalidate[i]),.rmw(rmw[i]),.victim(victim[i*11+:11]),.modified(modified[i*11+:11])
        );
        bf_m76_bank bank(
            .clk(clk),.reset(reset),
            .rd({vr[16+i],vr[8+i],vr[i],sr,pr}),.wr({vw[16+i],vw[8+i],vw[i],sw,pw}),
            .ra({t_ra,v_ra[23:13],v_ra[11:1],row,ra}),.wa({t_wa,v_wa[23:13],v_wa[11:1],row,wa}),
            .be({enables[256+16*i+:16],enables[128+16*i+:16],enables[16*i+:16],mask,p_be}),
            .data({payload[2048+128*i+:128],payload[1024+128*i+:128],payload[128*i+:128],{4{arg}},p_data}),
            .op({op,p_op}),.field({lane,field}),.operand({arg,p_arg}),
            .rtake({vg[16+i],vg[8+i],vg[i],sg,rp[6*i+:6]}),
            .wtake({vh[16+i],vh[8+i],vh[i],sh,wp[6*i+:6]}),.q(returned[128*i+:128]),
            .reading(reading[i]),.writing(writing[i]),.locked(locked[i]),.merged(merged[i]),
            .invalidate(invalidate[i]),.rmw(rmw[i]),.victim(victim[11*i+:11]),.modified(modified[11*i+:11])
        );
    end endgenerate
endmodule
