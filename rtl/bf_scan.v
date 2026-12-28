// 25.2 MHz pixel clock. 640x480/60. Sync and coordinates follow the
// synchronous RAM read by the same one cycle. There is no async clock crossing.
module bf_scan(
    input wire clk,reset,valid,input wire [8:0] wx,input wire [7:0] wy,
    input wire [15:0] pixel,input wire lines,hold,
    output wire boundary, output reg front,pending,live,output reg fault,
    output reg [9:0] sx,sy,output reg hs,vs,de,output wire [15:0] rgb,
    input wire shadow
);
    reg [9:0] h,v;
    reg [15:0] addr;
    reg [15:0] read_color;
    reg inside_q,shade_q,shade_back,shade_front,hidden,hide_next;
    (* ram_style="block" *) reg [15:0] pages[0:122879];
    wire inside_now=(h<640 && v>=48 && v<432);
    wire [8:0] row=v[9:1]-9'd24;
    wire [16:0] rd=(front?17'd61440:17'd0)+{row,8'b0}+{2'b0,row,6'b0}+{8'd0,h[9:1]};
    wire [16:0] wr=(front?17'd0:17'd61440)+{1'b0,addr};
    wire [16:0] expected={1'b0,wy,8'b0}+{3'b0,wy,6'b0}+{8'b0,wx};
    wire good=!pending&&wx<320&&wy<192&&expected=={1'b0,addr};
    assign boundary=(h==799&&v==524);
    wire [15:0] dim=(read_color>>1)&16'h7bef;
    assign rgb=inside_q?(shade_q?dim:read_color):16'd0;
    always @(posedge clk)begin
        if(inside_now)read_color<=pages[rd];
        if(!reset&&valid&&good)pages[wr]<=pixel;
        if(reset)begin
            h<=0;v<=0;sx<=0;sy<=0;hs<=1;vs<=1;de<=0;
            pending<=0;front<=0;live<=0;addr<=0;fault<=0;
            inside_q<=0;shade_q<=0;shade_front<=0;shade_back<=0;hidden<=0;hide_next<=0;
        end else begin
            sx<=h;sy<=v;
            hs<=!(h>=656&&h<752);vs<=!(v>=490&&v<492);
            de<=h<640&&v<480;
            inside_q<=inside_now&&live&&!hidden;
            shade_q<=shade_front&&v[0];
            if(h==799)begin h<=0;v<=(v==524)?10'd0:v+1'b1;end
            else h<=h+1'b1;
            // A V6-exclusive frame leaves both narrow engines idle. Mark
            // their page as black and retire at the shared boundary.
            if(shadow)begin
                if(valid||pending||addr!=0)fault<=1;
                else begin pending<=1;hide_next<=1;end
            end else if(valid)begin
                if(!good)fault<=1;
                else if(addr==61439)begin pending<=1;addr<=0;shade_back<=lines;hide_next<=0;end
                else addr<=addr+1'b1;
            end
            if(boundary&&pending&&!hold)begin
                front<=!front;pending<=0;live<=1;shade_front<=shade_back;hidden<=hide_next;
            end
        end
    end
endmodule
