// Shadow instruction RAM on the AXI4-Lite control plane. A low-byte
// write of 0..8 to COMMIT atomically publishes the next program.
// The shader snapshots it at SHOW. A concurrent commit applies next time.
module bf_shader_regs(
    input wire clk,reset,cs,wr,input wire [9:0] index,
    input wire [31:0] payload,input wire [3:0] lanes,
    input wire [31:0] cycles,writes,input wire vector_busy,
    output wire mesh_we,output reg [9:0] mesh_addr,
    output reg [31:0] mesh_data,mesh_control,
    output reg [3:0] length,output reg [31:0] code0,code1,code2,code3,code4,code5,code6,code7,
    output reg [31:0] result,output wire bad
);
    reg [31:0] stage0,stage1,stage2,stage3,stage4,stage5,stage6,stage7;
    wire [31:0] mask={{8{lanes[3]}},{8{lanes[2]}},{8{lanes[1]}},{8{lanes[0]}}};
    wire [31:0] merged=(result & ~mask) | (payload & mask);
    // A staged 32-bit packet word lets the 8-bit CPU stream a mesh too.
    // Never publish an incomplete triangle or overwrite the active buffer.
    wire push=index==13 && lanes[0] && payload[7:0]==1;
    wire rewind_mesh=index==13 && lanes[0] && payload[7:0]==2;
    assign bad=index>14 || (wr && |lanes && (
        (index>=9 && index<=11) ||
        (index==8 && lanes[0] && payload[7:0]>8) ||
        (index==13 && lanes[0] && ((!push && !rewind_mesh) || vector_busy ||
            mesh_control[31] || (push && mesh_addr>=1020))) ||
        (index==14 && merged[31] && (mesh_addr==0 || mesh_addr[1:0]!=0))));
    assign mesh_we=cs && wr && push && !bad;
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
            12:result=mesh_data;
            13:result={22'd0,mesh_addr};
            14:result=mesh_control;
            default:result=0;
        endcase
    end
    always @(posedge clk)begin
        if(reset)begin
            mesh_addr<=0;mesh_data<=0;mesh_control<=0;length<=0;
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
                12:mesh_data<=merged;
                13:if(rewind_mesh)mesh_addr<=0;else if(push)mesh_addr<=mesh_addr+1'b1;
                14:mesh_control<=merged;
                default:;
            endcase
        end
    end
endmodule
