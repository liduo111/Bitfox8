// V6: display-list raster + SIMD8 programmable fragments + protected HUD.
// Eight adjacent pixels cross the output on every valid beat, x aligned to 8.
// Pixel 0 occupies the low half of rgb0. No display timing is inferred here.
module bf_gpu6(
    input wire clk,reset,start,we,shared_art,input wire [7:0] wa,wd,input wire [2:0] cart,
    input wire [7:0] stamp,input wire [3:0] length,input wire [31:0] code0,code1,code2,code3,code4,code5,code6,code7,
    input wire mesh_we,input wire [9:0] mesh_addr,input wire [31:0] mesh_data,mesh_control,
    output wire [7:0] kill,triangles,
    output wire busy,output reg valid,output wire [31:0] rgb0,rgb1,rgb2,rgb3,
    output reg [8:0] out_x,output reg [7:0] out_y,
    output wire issue,output wire [31:0] command,output wire [17:0] xy0,xy1,xy2,
    output wire [3:0] depth,output wire [7:0] paint,output wire fault,
    output wire [1:0] phase,output wire recycle,
    output wire fetch,output wire [8:0] fx,output wire [7:0] fy,overlay,
    output wire [31:0] raw0,raw1,raw2,raw3,
    output reg [31:0] last_cycles, last_writes
);
    wire ready,rendering,invalid,list_busy,list_issue,geo_busy,geo_issue;
    wire [7:0] r1,r2,r5,r6,r7,r10,r11,r12,r13,r14;
    wire [31:0] list_op,geo_op;
    wire [17:0] la,lb,lc,ga,gb,gc;
    wire [7:0] base_z;
    wire [31:0] dzdx,dzdy;
    wire no_test,depth_view;
    reg mesh;
    always @(posedge clk)begin
        if(reset)mesh<=0;
        else if(start && !busy)mesh<=mesh_control[31];
    end
    bf_list commands(clk,reset,start&&!busy&&!mesh_control[31],we,shared_art,wa,wd,cart,
        ready,rendering,invalid,list_busy,list_issue,list_op,la,lb,lc,depth,fault,r1,r2,r5,r6,r7,r10,r11,r12,r13,r14);
    bf_geometry6 geometry(clk,reset,start&&!busy&&mesh_control[31],ready,
        mesh_we,mesh_addr,mesh_data,mesh_control,
        geo_busy,geo_issue,geo_op,ga,gb,gc,base_z,dzdx,dzdy,no_test,depth_view,triangles);
    assign issue=mesh?geo_issue:list_issue;
    assign command=mesh?geo_op:list_op;
    assign xy0=mesh?ga:la;assign xy1=mesh?gb:lb;assign xy2=mesh?gc:lc;
    wire [127:0] fragments,shaded,result;
    wire take,available,executing,complete;
    wire [8:0] sx;
    wire [7:0] sy;
    bf_raster8 engine(clk,reset,issue,command[19:16],command[15:0],xy0,xy1,xy2,
        ready,rendering,invalid,paint,phase,take,available,fx,fy,fragments,overlay,
        base_z,dzdx,dzdy,no_test,depth_view,kill);
    assign {raw3,raw2,raw1,raw0}=fragments;
    assign fetch=available && take;
    bf_shader8 shader(clk,reset,start&&!busy,stamp,length,
        code0,code1,code2,code3,code4,code5,code6,code7,
        available,take,fx,fy,overlay,fragments,executing,complete,sx,sy,shaded,recycle);
    assign busy=list_busy || geo_busy || executing || valid;
    // One-cycle synchronous HUD latency, aligned with the color registers.
    genvar n;
    generate for(n=0;n<8;n=n+1)begin: labels
        wire [15:0] hud;
        reg [15:0] color;
        wire [8:0] x=sx+n;
        bf_hud text(clk,cart,x,sy,r1,r2,r5,r6,r7,r10,r11,r12,r13,r14,hud);
        always @(posedge clk)if(complete)color<=shaded[n*16+:16];
        assign result[n*16+:16]=(!mesh && hud!=0) ? hud : color;
    end endgenerate
    assign {rgb3,rgb2,rgb1,rgb0}=result;
    wire [3:0] population={3'b0,paint[0]}+paint[1]+paint[2]+paint[3]+paint[4]+paint[5]+paint[6]+paint[7];
    reg [31:0] cycles,writes;
    always @(posedge clk)begin
        valid<=complete && !reset;
        if(complete)begin out_x<=sx;out_y<=sy;end
        if(reset)begin
            cycles<=0;writes<=0;last_cycles<=0;last_writes<=0;
        end else if(start&&!busy)begin
            cycles<=0;writes<=0;
        end else if(busy)begin
            cycles<=cycles+1'b1;
            writes<=writes+population;
            if(valid && out_x==312 && out_y==191)begin
                last_cycles<=cycles+1'b1;
                last_writes<=writes;
            end
        end
    end
endmodule
