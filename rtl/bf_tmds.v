// Video-only DVI TMDS, one parallel 10-bit symbol per channel per pixel.
// A board adapter serializes bit 0 first. The control field is {C1,C0}.
module bf_tmds(
    input wire clk,reset,de,input wire [7:0] data,input wire [1:0] ctl,
    output reg [9:0] code
);
    function [3:0] pop(input [7:0] bits);
        integer n;
        begin
            pop=0;
            for(n=0;n<8;n=n+1)pop=pop+bits[n];
        end
    endfunction
    wire [3:0] n1=pop(data);
    wire xnor_mode=n1>4||(n1==4&&!data[0]);
    wire [7:0] q;
    assign q[0]=data[0];
    genvar k;
    generate for(k=1;k<8;k=k+1)begin:chain
        assign q[k]=q[k-1]^data[k]^xnor_mode;
    end endgenerate
    wire signed [4:0] balance=$signed({1'b0,pop(q)})-5'sd4;
    reg signed [4:0] disparity;
    wire flip=(disparity==0||balance==0)?xnor_mode:(disparity[4]==balance[4]);
    wire [9:0] bits={flip,!xnor_mode,flip?~q:q};
    // Half the cumulative ones-minus-zeros disparity.
    wire signed [4:0] delta=(flip?-balance:balance)
                            + (flip?5'sd1:5'sd0)-(xnor_mode?5'sd1:5'sd0);
    always @(posedge clk)begin
        if(reset)begin code<=10'b1101010100;disparity<=0;end
        else if(!de)begin
            disparity<=0;
            case(ctl)
                0:code<=10'b1101010100;
                1:code<=10'b0010101011;
                2:code<=10'b0101010100;
                3:code<=10'b1010101011;
            endcase
        end else begin code<=bits;disparity<=disparity+delta;end
    end
endmodule
