// Shadow instruction RAM on the AXI4-Lite control plane. A low-byte
// write of 0..8 to COMMIT atomically publishes the next program.
// The shader snapshots it at SHOW. A concurrent commit applies next time.
module bf_shader_regs(
    input wire clk,reset,cs,wr,input wire [9:0] index,
    input wire [31:0] payload,input wire [3:0] lanes,
    input wire [31:0] cycles,writes,
    output reg [3:0] length,output reg [31:0] code0,code1,code2,code3,code4,code5,code6,code7,
    output reg [31:0] result,output wire bad
);
    reg [31:0] stage0,stage1,stage2,stage3,stage4,stage5,stage6,stage7;
    wire [31:0] mask={{8{lanes[3]}},{8{lanes[2]}},{8{lanes[1]}},{8{lanes[0]}}};
    wire [31:0] merged=(result & ~mask) | (payload & mask);
    assign bad=index>11 || (wr && |lanes && index>8) ||
        (wr && index==8 && lanes[0] && payload[7:0]>8);
    always @*begin
        case(index)
            0:result=stage0;
            1:result=stage1;
            2:result=stage2;
            3:result=stage3;
            4:result=stage4;
            5:result=stage5;
            6:result=stage6;
            7:result=stage7;
            8:result={28'd0,length};
            9:result=cycles;
            10:result=writes;
            11:result=32'h06080408; // architecture, lanes, physical stages, slots
            default:result=0;
        endcase
    end
    always @(posedge clk)begin
        if(reset)begin
            length<=0;
            code0<=0;stage0<=0;
            code1<=0;stage1<=0;
            code2<=0;stage2<=0;
            code3<=0;stage3<=0;
            code4<=0;stage4<=0;
            code5<=0;stage5<=0;
            code6<=0;stage6<=0;
            code7<=0;stage7<=0;
        end else if(cs && wr && !bad)begin
            case(index)
                0:stage0<=merged;
                1:stage1<=merged;
                2:stage2<=merged;
                3:stage3<=merged;
                4:stage4<=merged;
                5:stage5<=merged;
                6:stage6<=merged;
                7:stage7<=merged;
                8:if(lanes[0])begin
                    length<=payload[3:0];
                    code0<=stage0;
                    code1<=stage1;
                    code2<=stage2;
                    code3<=stage3;
                    code4<=stage4;
                    code5<=stage5;
                    code6<=stage6;
                    code7<=stage7;
                end
                default:;
            endcase
        end
    end
endmodule
