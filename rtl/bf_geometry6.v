// Signed plane derivative, Q8.8. Shift two quotient bits per clock.
// For an in-viewport triangle abs(numerator) < 2^18. No combinational
// division or per-pixel reciprocal lies on the eight-lane coverage path.
module bf_ratio6(
    input wire clk,load,run,input wire [21:0] numerator,denominator,
    output wire [31:0] slope
);
    reg sign_bit;
    reg [19:0] rem,divisor;
    reg [25:0] bits;
    wire [19:0] first={rem[18:0],bits[25]};
    wire high=first>=divisor;
    wire [19:0] partial=high?first-divisor:first;
    wire [19:0] second={partial[18:0],bits[24]};
    wire low=second>=divisor;
    wire [21:0] magnitude=numerator[21]?-numerator:numerator;
    always @(posedge clk)begin
        if(load)begin
            divisor<=denominator[21]?-denominator:denominator;
            bits<={magnitude[17:0],8'd0};rem<=0;
            sign_bit<=numerator[21]^denominator[21];
        end else if(run)begin
            rem<=low?second-divisor:second;
            bits<={bits[23:0],high,low};
        end
    end
    assign slope=sign_bit ? -{6'd0,bits} : {6'd0,bits};
endmodule

// Fixed-point 3D front end. Mesh packets contain three signed XYZ vertices
// with one normal component per high byte and one RGB565 material word.
// The camera is at +Z. Larger reciprocal depths are closer.
// The next triangle is prepared concurrently with rasterization.
module bf_geometry6 #(parameter COURSE_ONLY=0)(
    input wire clk,reset,start,ready,
    input wire mesh_we,input wire [9:0] mesh_addr,
    input wire [31:0] mesh_data,mesh_control,
    output wire active,issue,output wire [31:0] command,
    output wire [17:0] a,b,c,output wire [7:0] base_z,
    output wire [31:0] dzdx,dzdy,output wire disable_z,show_depth,
    output reg [8:0] triangles,output wire [11:0] guard_bits,
    input wire course,we,input wire [7:0] wa,wd
);
    localparam IDLE=0,INIT=1,YAW=2,PITCH=3,SCALE=4,STORE=5,
               SETUP=6,DIVIDE=7,EMIT=8,FINAL=9;
    reg [3:0] state,iteration;
    reg [31:0] ctl;
    reg [8:0] index;
    reg [7:0] count;
    reg in_race;
    wire driving=COURSE_ONLY||in_race;
    reg [1:0] vertex;
    reg rejected;
    reg [31:0] v0[0:255],v1[0:255],v2[0:255],material[0:255];
    always @(posedge clk)if(mesh_we)case(mesh_addr[1:0])
        0:v0[mesh_addr[9:2]]<=mesh_data;
        1:v1[mesh_addr[9:2]]<=mesh_data;
        2:v2[mesh_addr[9:2]]<=mesh_data;
        3:material[mesh_addr[9:2]]<=mesh_data;
    endcase
    wire [31:0] p=v0[index[7:0]],q=v1[index[7:0]],r=v2[index[7:0]],mat=material[index[7:0]];
    wire signed [10:0] course_x,course_y;
    wire [7:0] course_z,pan;
    wire [15:0] course_color;
    wire hidden,finish;
    wire project=driving&&(state==YAW||state==PITCH||state==SCALE);
    bf_course6 stage(clk,reset,we,project,wa,wd,index,vertex,course_x,course_y,
        course_z,course_color,hidden,finish,pan);
    wire [23:0] vec=vertex==0?p[23:0]:vertex==1?q[23:0]:vertex==2?r[23:0]:
        {r[31:24],q[31:24],p[31:24]};
    wire signed [7:0] vx=vec[7:0],vy=vec[15:8],vz=vec[23:16];
    reg [9:0] sine[0:255];
    reg [15:0] reciprocal[0:511];
    initial begin $readmemh("rot6.mem",sine);$readmemh("inv6.mem",reciprocal);end
    wire [7:0] yaw_cos=ctl[15:8]+8'd64,pitch_cos=ctl[23:16]+8'd64;
    wire signed [9:0] sn=sine[ctl[15:8]],cs=sine[yaw_cos];
    wire signed [9:0] sp=sine[ctl[23:16]],cp=sine[pitch_cos];
    wire signed [20:0] ax=vx*cs+vz*sn+21'sd128,az=vz*cs-vx*sn+21'sd128;
    reg signed [10:0] rx,ry,rz,tz;
    wire signed [21:0] by=vy*cp-tz*sp+22'sd128,bz=tz*cp+vy*sp+22'sd128;
    wire [15:0] inv=reciprocal[{~rz[8],rz[7:0]}];
    wire [23:0] scale=inv*ctl[7:0]+24'd128;
    reg [15:0] gain;
    reg [7:0] depth,illum;
    wire signed [27:0] px=rx*$signed({1'b0,gain})+28'sd128;
    wire signed [27:0] py=ry*$signed({1'b0,gain})+28'sd128;
    wire signed [19:0] screen_x=20'sd160+$signed(px[27:8]);
    wire signed [19:0] screen_y=20'sd96-$signed(py[27:8]);
    wire outside_view=screen_x<0||screen_y<0||screen_x>=320||screen_y>=192;
    wire signed [12:0] lighting=13'sd132+rz+$signed(ry[10:1])-$signed(rx[10:1]);
    wire [12:0] red=mat[15:11]*illum+13'd128,blue=mat[4:0]*illum+13'd128;
    wire [13:0] green=mat[10:5]*illum+14'd128;
    wire [15:0] albedo=ctl[27]?mat[15:0]:{red[12:8],green[13:8],blue[12:8]};
    reg signed [10:0] x0,x1,x2,y0,y1,y2;
    wire signed [10:0] projected_x=driving?course_x:screen_x[10:0];
    wire signed [10:0] projected_y=driving?course_y:screen_y[10:0];
    wire [7:0] projected_z=driving?course_z:depth;
    wire offscreen=(x0<0&&x1<0&&x2<0)||(x0>=320&&x1>=320&&x2>=320)||
                   (y0<0&&y1<0&&y2<0)||(y0>=192&&y1>=192&&y2>=192);
    reg [7:0] z0,z1,z2;
    wire signed [11:0] u1=x1-x0,u2=x2-x0,w1=y1-y0,w2=y2-y0,
                        d1=$signed({1'b0,z1})-$signed({1'b0,z0}),
                        d2=$signed({1'b0,z2})-$signed({1'b0,z0});
    wire signed [21:0] area=u1*w2-u2*w1;
    wire signed [21:0] nx=d1*w2-d2*w1,ny=u1*d2-u2*d1;
    bf_ratio6 slope_x(clk,state==SETUP,state==DIVIDE,nx,area,dzdx);
    bf_ratio6 slope_y(clk,state==SETUP,state==DIVIDE,ny,area,dzdy);
    assign a={y0[8:0],x0[8:0]};assign b={y1[8:0],x1[8:0]};assign c={y2[8:0],x2[8:0]};
    assign guard_bits={y2[10:9],x2[10:9],y1[10:9],x1[10:9],y0[10:9],x0[10:9]};
    assign base_z=z0;
    assign disable_z=ctl[30];assign show_depth=ctl[29];
    assign active=state!=IDLE;
    assign issue=ready && (state==INIT || state==FINAL || (state==EMIT && !rejected));
    assign command=state==INIT ? (ctl[29]?32'h00010000:
        driving?{16'd2,pan,8'd9}:32'h00020008) :
        state==FINAL ? 32'd0 : {12'd0,4'd7,driving?course_color:albedo};
    always @(posedge clk)begin
        if(reset)begin state<=IDLE;triangles<=0;index<=0;vertex<=0;in_race<=0;end
        else case(state)
            IDLE:if(start)begin
                ctl<=mesh_control;in_race<=course;count<=mesh_addr[9:2];index<=0;
                triangles<=0;state<=INIT;
            end
            INIT:if(ready)begin
                vertex<=0;rejected<=0;
                state<=!driving&&count==0?FINAL:YAW;
            end
            YAW:begin rx<=ax[18:8];tz<=az[18:8];state<=PITCH;end
            PITCH:begin ry<=by[18:8];rz<=bz[18:8];state<=SCALE;end
            SCALE:begin
                gain<=scale[23:8];
                depth<=inv<128?0:inv>383?255:inv-16'd128;
                if(vertex==3)begin
                    illum<=lighting<64?64:lighting>255?255:lighting[7:0];
                    state<=SETUP;
                end else state<=STORE;
            end
            STORE:begin
                if(driving?hidden:outside_view)rejected<=1;
                case(vertex)
                    0:begin x0<=projected_x;y0<=projected_y;z0<=projected_z;end
                    1:begin x1<=projected_x;y1<=projected_y;z1<=projected_z;end
                    default:begin x2<=projected_x;y2<=projected_y;z2<=projected_z;end
                endcase
                vertex<=vertex+1'b1;state<=YAW;
            end
            SETUP:begin
                iteration<=0;
                if(rejected||area==0||offscreen)begin rejected<=1;state<=EMIT;end
                else state<=DIVIDE;
            end
            DIVIDE:if(iteration==12)state<=EMIT;else iteration<=iteration+1'b1;
            EMIT:if(ready || rejected)begin
                if(!rejected)triangles<=triangles+1'b1;
                index<=index+1'b1;vertex<=0;rejected<=0;
                state<=(driving?finish:index+1==count)?FINAL:YAW;
            end
            FINAL:if(ready)state<=IDLE;
            default:state<=IDLE;
        endcase
    end
endmodule
