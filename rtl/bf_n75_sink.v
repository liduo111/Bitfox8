// A credit is reserved before the last issue that completes a pair.
// Results can therefore retire irrespective of backpressure in XMEM.
// Per-row distributed queues feed a balanced row multiplexer.
module bf_n75_sink #(parameter integer LG=4,R=1<<LG)(
    input wire clk,live,digit,relu,
    input wire [12:0] m,input wire [7:0] n,
    input wire [11:0] ybase,input wire [3:0] pitch,input wire [31:0] clocks,
    input wire valid,final_group,final_block,input wire [3:0] group_id,
    input wire [R-1:0] nonzero,input wire [R*192-1:0] sums,
    input wire [255:0] offsets,
    output wire pop,output reg write,output reg [11:0] waddr,
    output reg [3:0] mask,output reg [511:0] wdata,
    input wire wfire,output wire finished,output reg publish
);
    wire push=valid && (group_id[0] || final_group);
    reg [4:0] rd,wr;
    reg [LG-1:0] rid;
    wire advance=live && (!write || wfire);
    wire serving=rd!=wr;
    reg [4:0] metadata[0:15];
    reg [511:0] addends[0:15];
    reg [255:0] saved_bias;
    wire [4:0] md=metadata[rd[3:0]];
    wire [2:0] panel=md[2:0];
    wire last_row=rid+1'b1==(md[4] ? m[LG-1:0] : {LG{1'b0}});
    assign pop=advance && serving && last_row;
    // C is a row-major matrix. Reading the FIFO by column panels lets
    // the producer keep its output-stationary order even for wide C.
    reg [11:0] base,row_addr;
    wire [11:0] next_addr=row_addr+{8'd0,pitch};
    always @(posedge clk)begin
        if(!live)begin
            rd<=0;wr<=0;rid<=0;base<=ybase;row_addr<=ybase;
        end else begin
            if(valid && !group_id[0])saved_bias<=offsets;
            if(push)begin
                metadata[wr[3:0]]<={final_block,final_group,group_id[3:1]};
                addends[wr[3:0]]<=group_id[0] ? {offsets,saved_bias} : {256'd0,offsets};
                wr<=wr+5'd1;
            end
            if(advance && serving)begin
                if(last_row)begin
                    rid<=0;rd<=rd+5'd1;
                    if(md[3])begin base<=next_addr;row_addr<=next_addr;end
                    else row_addr<=base;
                end else begin rid<=rid+1'b1;row_addr<=next_addr;end
            end
        end
    end
    // The heap is indexed from one, leaves R..2R-1.
    wire [384:0] tree[1:2*R-1];
    genvar i,j;
    generate
        for(i=0;i<R;i=i+1)begin: output_row
            reg [191:0] even;
            reg [384:0] fifo[0:15];
            wire [191:0] value=sums[i*192+:192];
            always @(posedge clk)begin
                if(valid && !group_id[0])even<=value;
                if(push)fifo[wr[3:0]]<={nonzero[i],group_id[0] ? {value,even} : {192'd0,value}};
            end
            assign tree[R+i]=fifo[rd[3:0]];
        end
        for(i=0;i<LG;i=i+1)begin: level
            for(j=1<<i;j<(2<<i);j=j+1)begin: node
                assign tree[j]=rid[LG-1-i] ? tree[2*j+1] : tree[2*j];
            end
        end
    endgenerate

    reg a_valid,b_valid,c_valid,a_last,b_last,c_last,a_nz,b_nz,c_nz;
    // Only the last column panel makes a dense row contiguous.
    // Compact records publish every completed 64-byte output beat.
    reg a_final,b_final,c_final;
    reg [11:0] a_addr,b_addr,c_addr;
    reg [7:0] width;
    reg [383:0] row_sums;
    reg [511:0] bias_vec,delayed;
    wire [511:0] scores;
    always @(posedge clk)begin
        if(!live)begin a_valid<=0;b_valid<=0;c_valid<=0;end
        else if(advance)begin
            a_valid<=serving;b_valid<=a_valid;c_valid<=b_valid;
            if(serving)begin
                a_final<=md[3];
                a_last<=last_row && md[4] && md[3];
                a_addr<=row_addr+{9'd0,panel};
                width<=n-{1'd0,panel,4'd0};
                {a_nz,row_sums}<=tree[1];bias_vec<=addends[rd[3:0]];
            end
            if(a_valid)begin b_final<=a_final;b_last<=a_last;b_nz<=a_nz;b_addr<=a_addr;end
            if(b_valid)begin
                c_final<=b_final;c_last<=b_last;c_nz<=b_nz;c_addr<=b_addr;delayed<=scores;
            end
        end
    end
    generate for(i=0;i<16;i=i+1)begin: epilogue
        wire [23:0] dot=row_sums[i*24+:24];
        wire [31:0] sum={{8{dot[23]}},dot}+bias_vec[i*32+:32];
        reg [31:0] score;
        always @(posedge clk)if(advance && a_valid)
            score<=(!a_nz || width<=i || (relu && sum[31])) ? 0 : sum;
        assign scores[i*32+:32]=score;
    end endgenerate

    // Balanced signed argmax. On equality the left, lower ID wins.
    function [35:0] better(input [35:0] x,input [35:0] y);
        begin better=$signed(x[31:0]) >= $signed(y[31:0]) ? x : y;end
    endfunction
    wire [35:0] best[0:4];
    generate for(i=0;i<5;i=i+1)begin: compare_pair
        localparam [3:0] X=2*i,Y=2*i+1;
        reg [35:0] pair;
        always @(posedge clk)if(advance && b_valid && digit)
            pair<=better({X,scores[64*i+:32]},{Y,scores[64*i+32+:32]});
        assign best[i]=pair;
    end endgenerate
    wire [35:0] winner=better(better(better(best[0],best[1]),better(best[2],best[3])),best[4]);
    wire [31:0] prediction=c_nz ? {28'd0,winner[35:32]} : 32'd10;
    wire [383:0] record={c_nz ? clocks+32'd1 : 32'd0,prediction,delayed[319:0]};

    // Pack four 48-byte score records into three 64-byte rows. For 1..3
    // leftover records use exactly 3, 2 or 1 lines on the last beat.
    reg [1:0] position;
    reg [383:0] stash;
    reg flush,last_write;
    reg [11:0] dest;
    reg [3:0] remainder;
    always @(posedge clk)begin
        if(!live)begin
            write<=0;position<=0;flush<=0;dest<=ybase;last_write<=0;
        end else if(advance)begin
            write<=0;mask<=15;publish<=digit || c_final;
            if(flush)begin
                flush<=0;write<=1;last_write<=1;
                waddr<=dest;mask<=remainder;wdata<={128'd0,stash};
            end else if(c_valid)begin
                if(!digit)begin
                    write<=1;wdata<=delayed;waddr<=c_addr;last_write<=c_last;
                end else begin
                    position<=position+2'd1;
                    write<=position!=0;last_write<=c_last && position==3;
                    flush<=c_last && position!=3;
                    waddr<=dest;
                    if(position!=0)dest<=dest+12'd1;
                    case(position)
                        0:begin stash<=record;remainder<=4'h7;end
                        1:begin
                            wdata<={record[127:0],stash};
                            stash<={128'd0,record[383:128]};remainder<=4'h3;
                        end
                        2:begin
                            wdata<={record[255:0],stash[255:0]};
                            stash<={256'd0,record[383:256]};remainder<=4'h1;
                        end
                        default:wdata<={record,stash[127:0]};
                    endcase
                end
            end
        end
    end
    assign finished=last_write && wfire;
endmodule
