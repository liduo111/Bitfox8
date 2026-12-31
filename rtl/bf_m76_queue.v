// Common descriptor and retirement protocol for both AXI directions
// and the on-chip copy/fill engine. Four credits span queued, active
// and completed work. The head stays immutable until finish.
module bf_m76_queue #(parameter integer LOAD=1,COPY=0)(
    input wire clk,reset,relaunch,cs,host,wr,input wire [4:0] regno,
    input wire [3:0] lanes,input wire [31:0] payload,
    output reg [31:0] result,output reg bad,output wire busy,irq,
    input wire checking,running,finish,input wire [191:0] record,
    output wire [255:0] command,output wire flush,launch,available,idle,output wire [3:0] reason
);
    reg [31:0] remote,local_addr,width_bytes,height,remote_pitch,local_pitch,pattern;
    reg owned,owner,dirty;
    reg [2:0] credits;
    wire [2:0] queued,done;
    wire [191:0] completion;
    wire full=credits==4;
    assign available=done!=0;
    assign idle=!owned;
    assign reason=available ? completion[7:4] : 4'd0;
    assign busy=queued!=0;
    assign irq=available && completion[0];
    // The B32 loader gates relaunch on quiescence. Guard independently
    // against discarding live requests if embedded outside that wrapper.
    assign flush=reset || (relaunch && !busy && owned && !owner);
    wire action=cs && wr && |lanes && !bad && !flush;
    wire push=action && regno==7;
    wire pop=action && regno==14 && payload==1;
    wire abandon=action && regno==14 && payload==2;
    wire release_owner=(pop && credits==1 && !dirty) || (abandon && credits==0);
    assign launch=!checking && !running && busy;
    always @* begin
        result=0;bad=0;
        if(wr)begin
            if(|lanes)begin
                if(lanes!=15 || (owned && owner!=host))bad=1;
                else case(regno)
                    0,1,2,3,4,5:bad=0;
                    6:bad=COPY==0;
                    7:bad=full || |payload[15:2] || (COPY==0 && payload[1]);
                    14:bad=payload==1 ? !available : payload!=2;
                    default:bad=1;
                endcase
            end
        end else case(regno)
            0:result=remote;
            1:result=local_addr;
            2:result=width_bytes;
            3:result=height;
            4:result=remote_pitch;
            5:result=local_pitch;
            6:result=COPY!=0 ? pattern : {8'd4,8'd8,8'd64,7'd0,LOAD!=0};
            8:result={16'd0,checking,running,owner,owned,dirty,done,1'b0,credits,irq,full,available,busy};
            9:result=available ? completion[31:0] : 0;
            10:result=available ? completion[63:32] : 0;
            11:result=available ? completion[95:64] : 0;
            12:result=available ? completion[127:96] : 0;
            13:result=available ? completion[159:128] : 0;
            15:result=available ? completion[191:160] : 0;
            default:bad=1;
        endcase
    end
    always @(posedge clk)begin
        if(flush || release_owner || abandon)begin
            remote<=0;local_addr<=0;width_bytes<=0;height<=1;
            remote_pitch<=0;local_pitch<=0;dirty<=0;pattern<=0;
        end else if(action && regno<=7)begin
            dirty<=!push;
            case(regno)
                0:remote<=payload;
                1:local_addr<=payload;
                2:width_bytes<=payload;
                3:height<=payload;
                4:remote_pitch<=payload;
                5:local_pitch<=payload;
                6:pattern<=payload;
                default:;
            endcase
        end
        if(flush || release_owner)begin owned<=0;owner<=0;end
        else if(action && regno<=7)begin owned<=1;owner<=host;end
        if(flush)credits<=0;
        else if(push!=pop)credits<=push ? credits+3'd1 : credits-3'd1;
    end

    bf_fifo4 #(.WIDTH(256)) descriptors(
        .clk(clk),.reset(flush),.push(push),.pop(finish),
        .din({payload,COPY!=0 ? pattern : 32'd0,local_pitch,remote_pitch,height,width_bytes,local_addr,remote}),
        .front(command),.level(queued)
    );
    bf_fifo4 #(.WIDTH(192)) results(
        .clk(clk),.reset(flush),.push(finish),.pop(pop),
        .din(record),.front(completion),.level(done)
    );
endmodule
