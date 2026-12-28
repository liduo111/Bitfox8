// Ridgeline vertex stream. One immutable scene ROM holds local-space
// triangles, not screen coordinates or frames. The seven-bit sub-tile
// phase, lateral offset and opponents are sampled from the 8-bit program.
// The YAW/PITCH/SCALE slots of bf_geometry6 clock these three stages.
module bf_course6(
    input wire clk,reset,we,project,input wire [7:0] wa,wd,
    input wire [8:0] index,input wire [1:0] corner,
    output wire signed [10:0] sx,sy,output reg [7:0] depth,
    output wire [15:0] ink,output wire hidden,last,output wire [7:0] pan
);
    reg [7:0] travel,lap,player,gap,rival,passes,velocity,steering,curve,jet,finish;
    always @(posedge clk) begin
        if(reset)begin
            travel<=0;lap<=0;player<=0;gap<=0;rival<=0;passes<=0;
            velocity<=0;steering<=0;curve<=0;jet<=0;finish<=0;
        end else if(we)case(wa)
            0:travel<=wd;1:lap<=wd;2:player<=wd;3:gap<=wd;4:rival<=wd;5:passes<=wd;
            7:velocity<=wd;8:steering<=wd;9:curve<=wd;11:jet<=wd;18:finish<=wd;
            default:;
        endcase
    end
    reg [31:0] scene[0:2047];
    reg [31:0] projection[0:2047];
    reg [15:0] palette[0:63];
    initial begin
        $readmemh("course6.mem",scene);
        $readmemh("lens6.mem",projection);
        $readmemh("paint6.mem",palette);
    end
    // World axes are right, up, and forward. Positive distance points
    // away from the chase camera. The origin is under the camera.
    wire [31:0] point=scene[{index,corner}],material=scene[{index,2'd3}];
    wire signed [9:0] vx=point[9:0],vy=point[19:10];
    wire [11:0] vz=point[31:20];
    wire [3:0] kind=material[30:27],bias=material[23:20];
    wire [2:0] style=material[26:24];
    wire [1:0] id=passes[1:0]+(kind==5);
    wire [1:0] target_id=passes[1:0]+2'd1;
    wire signed [9:0] next_lane=target_id==0?10'sd0:target_id==2?-10'sd40:10'sd40;
    wire signed [8:0] car=$signed({1'b0,player})-9'sd128;
    wire signed [8:0] other=$signed({1'b0,rival})-9'sd128;
    wire signed [8:0] turn=$signed({1'b0,curve})-9'sd128;
    wire signed [8:0] steer=$signed({1'b0,steering})-9'sd128;
    wire signed [9:0] steer_arm=$signed({1'b0,vz[8:0]})-10'sd79;
    wire signed [18:0] yaw=steer*steer_arm;
    wire signed [10:0] driver=car+$signed(yaw[13:3]);
    wire signed [9:0] camera=$signed(car[8:1]);
    wire signed [10:0] offset=kind==4?other:kind==5?next_lane:
        (kind==3||kind==6||kind==8)?driver:11'sd0;
    wire [8:0] phase={lap[0],travel};
    wire [11:0] advance=kind==0?{6'd0,travel[5:0]}:kind==1?{4'd0,travel}:
                          kind==2?{3'd0,phase}:12'd0;
    wire [11:0] distance=kind==4||kind==5?vz+{3'd0,~gap,1'b0}+(kind==5?12'd512:12'd0):
                         kind==7?vz+finish*12'd6:
                         vz<advance+12'd56 ? 12'd56:vz-advance;
    assign pan=8'd96+{turn[8],turn[8:2]}+{car[8],car[8:2]};
    assign last=material[31]||index==511;
    assign hidden=((kind==1||kind==2)&&vz<advance+12'd48)||
                  (kind==4&&passes>=8)||(kind==5&&passes>=7)||
                  (kind==6&&!jet)||(kind==7&&(finish==0&&passes<8))||
                  (kind==8&&velocity>=6);
    // A material may swap every tile, use a rival livery, or pulse.
    wire [15:0] tone=palette[{id,material[19:16]}];
    assign ink=style==1&&travel[6]?tone:style==2?tone:
               style==3&&travel[4]?tone:material[15:0];

    // ROM contains reciprocal focal gain, reciprocal Z, and a sampled
    // quadratic bend coefficient. Pixel projection is still per vertex.
    reg signed [11:0] lx,ly;
    reg [31:0] coeff;
    wire signed [11:0] bend_weight=$signed({1'b0,coeff[30:20]});
    wire signed [21:0] shift=turn*bend_weight+22'sd128;
    reg signed [12:0] world_x,world_y;
    reg signed [12:0] scale;
    reg [7:0] forward_z;
    reg signed [26:0] px,py;
    wire [8:0] sample_z={1'b0,coeff[19:12]}+bias;
    // Three enabled edges per corner. Hold this arithmetic pipeline
    // during setup, division, raster backpressure and final resolve.
    always @(posedge clk) if(project)begin
        lx<=vx+offset-camera;
        ly<=12'sd45-vy;
        coeff<=projection[distance[10:0]];
        world_x<=lx+$signed(shift[20:8]);
        world_y<=ly;
        scale<=$signed({1'b0,coeff[11:0]});
        forward_z<=sample_z[8]?8'd255:sample_z[7:0];
        px<=world_x*scale+27'sd128;
        py<=world_y*scale+27'sd128;
        depth<=forward_z;
    end
    assign sx=11'sd160+$signed(px[18:8]);
    assign sy=11'sd54+$signed(py[18:8]);
endmodule
