// Compile a constant-input copy of the real GPU for the identity race.
// Yosys folds NOPs, list decoding and unselected HUDs. No hand-coded
// replacement of a triangle, a shader stage or a display clock.
module bf_ride(
    input wire clk,reset,start,we,input wire [7:0] wa,wd,
    input wire [1:0] debug,
    output wire [7:0] kill,output wire [8:0] triangles,output wire [11:0] guard_bits,
    output wire busy,valid,output wire [31:0] rgb0,rgb1,rgb2,rgb3,
    output wire [8:0] out_x,output wire [7:0] out_y,
    output wire issue,output wire [31:0] command,output wire [17:0] xy0,xy1,xy2,
    output wire [3:0] depth,output wire [7:0] paint,output wire fault,
    output wire [1:0] phase,output wire recycle,
    output wire fetch,output wire [8:0] fx,output wire [7:0] fy,overlay,
    output wire [31:0] raw0,raw1,raw2,raw3,last_cycles,last_writes
);
    bf_gpu6 #(.COURSE_ONLY(1)) gpu(
        clk,reset,start,we,1'b0,wa,wd,3'd6,8'd0,4'd0,
        32'd0,32'd0,32'd0,32'd0,32'd0,32'd0,32'd0,32'd0,
        1'b0,10'd0,32'd0,{1'b0,debug,29'd0},
        kill,triangles,guard_bits,busy,valid,rgb0,rgb1,rgb2,rgb3,out_x,out_y,
        issue,command,xy0,xy1,xy2,depth,paint,fault,phase,recycle,
        fetch,fx,fy,overlay,raw0,raw1,raw2,raw3,last_cycles,last_writes);
endmodule
