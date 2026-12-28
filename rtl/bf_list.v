// Bitfox V5/V6 display-list front end. A CPU store to $F7 selects one of
// eight 128-word lists. SHOW freezes scene writes until the frame is done.
// Operand pairs are [y token, x token]. A token <=511 is literal, else
// {transform index, CPU RAM address}. The ROM supplies a 9-bit coordinate.
module bf_list(
    input wire clk,reset,start,we,shared_art,input wire [7:0] wa,wd,input wire [2:0] cart,
    input wire ready,running,invalid,output wire busy,
    output wire issue,output wire [31:0] command,
    output wire [17:0] xy0,xy1,xy2,output wire [3:0] depth,
    output wire fault, output wire [7:0] r1,r2,r5,r6,r7,r10,r11,r12,r13,r14
);
    reg [7:0] scene[0:255];
    reg [2:0] page;
    reg [6:0] pc;
    reg fetching,original;
    reg [31:0] heads[0:1023],src0[0:1023],src1[0:1023],src2[0:1023];
    reg [8:0] lookup[0:65535];
    initial begin
        $readmemh("draw.mem",heads);
        $readmemh("coord0.mem",src0);
        $readmemh("coord1.mem",src1);
        $readmemh("coord2.mem",src2);
        $readmemh("transform.mem",lookup);
    end
    // One write per clock, including a scene clear during CPU bank reset.
    // The SoC drives all 256 clear addresses on wa while reset is asserted.
    always @(posedge clk)begin
        if(reset||we)scene[wa]<=reset?0:wd;
        if(reset)page<=0;
        else if(we&&wa==8'hf7)page<=wd[2:0];
    end
    wire [9:0] ptr={page,pc};
    wire [31:0] head=heads[ptr];
    function [8:0] resolve(input [15:0] token);
        begin resolve=token<512?token[8:0]:lookup[{token[15:8],scene[token[7:0]]}];end
    endfunction
    function [17:0] pair(input [31:0] word);
        begin pair={resolve(word[31:16]),resolve(word[15:0])};end
    endfunction
    wire pass=(head[31:30]==0)||((scene[head[29:22]]!=0)==head[30]);
    wire last=(head[19:16]==0);
    reg [31:0] meta[0:7];
    reg [17:0] a[0:7],b[0:7],c[0:7];
    reg [2:0] rd,wr;
    reg [3:0] count;
    reg bad;
    wire advance=fetching&&count<8;
    wire push=advance&&(pass||last);
    assign depth=count;
    assign issue=ready&&count!=0&&!reset;
    assign command=meta[rd];assign xy0=a[rd];assign xy1=b[rd];assign xy2=c[rd];
    assign busy=fetching||count!=0||running;
    assign fault=bad||invalid;
    always @(posedge clk)begin
        if(reset)begin
            rd<=0;wr<=0;count<=0;fetching<=0;pc<=0;bad<=0;
        end else begin
            if(start&&!busy)begin fetching<=1;pc<=0;original<=shared_art;end
            if(advance)begin
                pc<=pc+1'b1;
                if(last)fetching<=0;
                if(pc==127&&!last)begin fetching<=0;bad<=1;end
            end
            if(push)begin
                // IMAGE can name an alternate full-resolution texture in bits 15:8.
                meta[wr]<=(original&&head[19:16]==2&&head[15:8]!=0)?
                    {head[31:16],8'd0,head[15:8]}:{head[31:16],head[19:16]==2?{8'd0,head[7:0]}:head[15:0]};
                a[wr]<=pair(src0[ptr]);b[wr]<=pair(src1[ptr]);c[wr]<=pair(src2[ptr]);
                wr<=wr+1'b1;
            end
            if(issue)rd<=rd+1'b1;
            case({push,issue})
                2'b10:count<=count+1'b1;
                2'b01:count<=count-1'b1;
                default:;
            endcase
        end
    end
    assign r1=scene[1];
    assign r2=scene[2];
    assign r5=scene[5];
    assign r6=scene[6];
    assign r7=scene[7];
    assign r10=scene[10];
    assign r11=scene[11];
    assign r12=scene[12];
    assign r13=scene[13];
    assign r14=scene[14];
endmodule
