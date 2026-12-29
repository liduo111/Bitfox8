// Sixteen physical four-stage floating pipelines. A wave feeds four
// consecutive groups. Other waves can issue integer work during the tail.
// Each writeback uses the instruction's own tag, never the issuing wave.
module bf_g7_fp(
    input wire clk,live,launch,start,
    input wire [7:0] op,input wire [5:0] rd,
    input wire [2047:0] va,vb,vc,
    output wire occupied,feed,retire,
    output wire [5:0] dest,output wire [2047:0] data
);
    reg [1:0] index;
    reg [1535:0] rest_a,rest_b,rest_c;
    reg [5:0] held_tag;
    reg [7:0] held_op;
    reg [3:0] valid;
    reg [7:0] pipe0,pipe1,pipe2,pipe3;
    reg [511:0] p0,p1,p2;
    wire [511:0] result;
    assign occupied=|index;
    assign feed=live && (start || occupied);
    wire advance=live && (feed || |valid);
    wire [511:0] a=start ? va[511:0] : rest_a[511:0];
    wire [511:0] b=start ? vb[511:0] : rest_b[511:0];
    wire [511:0] c=start ? vc[511:0] : rest_c[511:0];
    wire [7:0] mode=start ? op : held_op;
    genvar j;
    generate for(j=0;j<16;j=j+1)begin: unit
        bf_g7_fp_lane fpu(.clk(clk),.enable(advance),.op(mode),
            .x(a[j*32+:32]),.y(b[j*32+:32]),.z(c[j*32+:32]),
            .result(result[j*32+:32]));
    end endgenerate
    always @(posedge clk)begin
        if(launch || !live)begin
            index<=0;valid<=0;
        end else begin
            if(feed)index<=index+1'b1;
            if(start)begin
                held_tag<=rd;held_op<=op;
                rest_a<=va[2047:512];rest_b<=vb[2047:512];rest_c<=vc[2047:512];
            end else if(occupied && index!=3)begin
                rest_a<=rest_a>>512;rest_b<=rest_b>>512;rest_c<=rest_c>>512;
            end
            if(advance)begin
                valid<={valid[2:0],feed};
                pipe0<={start?rd:held_tag,index};pipe1<=pipe0;pipe2<=pipe1;pipe3<=pipe2;
            end
            if(valid[3])case(pipe3[1:0])
                0:p0<=result;
                1:p1<=result;
                2:p2<=result;
                default:begin end
            endcase
        end
    end
    assign dest=pipe3[7:2];
    assign retire=live && valid[3] && pipe3[1:0]==3;
    assign data={result,p2,p1,p0};
endmodule
