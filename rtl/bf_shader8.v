// Four spatial stages, each with eight packed RGB arithmetic lanes.
// Up to four instructions sustain one group/clock. Longer programs reuse
// the same pipeline. Feedback has priority and applies backpressure to
// the resolver. Program and time are latched exactly once per SHOW.
module bf_shader8(
    input wire clk,reset,start,input wire [7:0] stamp,input wire [3:0] length,
    input wire [31:0] code0,code1,code2,code3,code4,code5,code6,code7,
    input wire in_valid,output wire accept,input wire [8:0] ix,input wire [7:0] iy,overlay,
    input wire [127:0] pixels,
    output wire busy,valid,output wire [8:0] ox,output wire [7:0] oy,
    output wire [127:0] colors,output wire recirculate
);
    reg [7:0] time_id;
    reg twice;
    reg [31:0] p0,p1,p2,p3,p4,p5,p6,p7;
    always @(posedge clk)begin
        if(reset)begin twice<=0;time_id<=0;end
        else if(start)begin
            time_id<=stamp;twice<=length>4;
            p0<=length>0?code0:0;
            p1<=length>1?code1:0;
            p2<=length>2?code2:0;
            p3<=length>3?code3:0;
            p4<=length>4?code4:0;
            p5<=length>5?code5:0;
            p6<=length>6?code6:0;
            p7<=length>7?code7:0;
        end
    end
    wire active[0:4],second[0:4];
    wire [8:0] x[0:4];
    wire [7:0] y[0:4],fg[0:4];
    wire [31:0] word[0:3];
    assign word[0]=second[0]?p4:p0;
    assign word[1]=second[1]?p5:p1;
    assign word[2]=second[2]?p6:p2;
    assign word[3]=second[3]?p7:p3;
    assign recirculate=twice && active[4] && !second[4];
    assign accept=!recirculate;
    assign active[0]=recirculate || in_valid;
    assign second[0]=recirculate;
    assign x[0]=recirculate ? x[4] : ix;
    assign y[0]=recirculate ? y[4] : iy;
    assign fg[0]=recirculate ? fg[4] : overlay;
    assign valid=active[4] && !recirculate;
    assign busy=active[1]||active[2]||active[3]||active[4];
    assign ox=x[4];
    assign oy=y[4];
    genvar s,n;
    generate for(s=0;s<4;s=s+1)begin: control
        reg v,pass;
        reg [8:0] col;
        reg [7:0] row,mask;
        always @(posedge clk)begin
            v<=active[s]&&!reset;
            if(active[s])begin pass<=second[s];col<=x[s];row<=y[s];mask<=fg[s];end
        end
        assign active[s+1]=v;
        assign second[s+1]=pass;
        assign x[s+1]=col;
        assign y[s+1]=row;
        assign fg[s+1]=mask;
    end endgenerate
    generate for(n=0;n<8;n=n+1)begin: lane
        wire [15:0] raw=pixels[16*n+:16];
        wire [23:0] src[0:4],a[0:4],b[0:4];
        wire [23:0] expanded={raw[15:11],raw[15:13],raw[10:5],raw[10:9],raw[4:0],raw[4:2]};
        wire [47:0] first_params,params[0:4];
        wire [8:0] input_x=ix+n;
        bf_inputs6 attr(input_x,iy,time_id,expanded,first_params);
        assign params[0]=recirculate?params[4]:first_params;
        assign src[0]=recirculate?src[4]:expanded;
        assign a[0]=recirculate?a[4]:expanded;
        assign b[0]=recirculate?b[4]:24'd0;
        for(s=0;s<4;s=s+1)begin: stage
            reg [23:0] original;
            reg [47:0] delayed;
            always @(posedge clk)if(active[s])begin
                original<=src[s];delayed<=params[s];
            end
            assign params[s+1]=delayed;
            assign src[s+1]=original;
            // The resolver aligns x to 8, so the low lane bits are constant.
            bf_operator6 unit(clk,active[s],word[s],n>=4,y[s][2],y[s][0],time_id,fg[s][n],
                src[s],params[s],a[s],b[s],a[s+1],b[s+1]);
        end
        assign colors[16*n+:16]={a[4][23:19],a[4][15:10],a[4][7:3]};
    end endgenerate
endmodule
