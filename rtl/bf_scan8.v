// Third scanout. Accept eight contiguous pixels for V6 or one menu pixel.
// The eight banks each contain two 7,680-word pages. 25.2 MHz target. 640x480/60. Sync and coordinates follow the
// synchronous RAM read by the same one cycle. There is no async clock crossing.
module bf_scan8(
    input wire clk,reset,valid,input wire [8:0] wx,input wire [7:0] wy,
    input wire wide,input wire [31:0] rgb0,rgb1,rgb2,rgb3,input wire lines,hold,
    output wire boundary, output reg front,pending,live,output reg fault,
    output reg [9:0] sx,sy,output reg hs,vs,de,output wire [15:0] rgb
);
    reg [9:0] h,v;
    reg [15:0] addr;
    reg [2:0] select;
    wire [15:0] words[0:7];
    wire [15:0] read_color=select==0?words[0]:select==1?words[1]:
        select==2?words[2]:select==3?words[3]:select==4?words[4]:
        select==5?words[5]:select==6?words[6]:words[7];
    reg inside_q,shade_q,shade_back,shade_front;
    wire [127:0] pixels={rgb3,rgb2,rgb1,rgb0};
    wire inside_now=(h<640 && v>=48 && v<432);
    wire [8:0] row=v[9:1]-9'd24;
    wire [16:0] rd=(front?17'd61440:17'd0)+{row,8'b0}+{2'b0,row,6'b0}+{8'd0,h[9:1]};
    wire [16:0] wr=(front?17'd0:17'd61440)+{1'b0,addr};
    wire [16:0] expected={1'b0,wy,8'b0}+{3'b0,wy,6'b0}+{8'b0,wx};
    wire good=!pending && wx<320 && wy<192 && expected=={1'b0,addr} && (!wide || wx[2:0]==0);
    genvar n;
    generate for(n=0;n<8;n=n+1)begin: lane
        (* ram_style="block" *) reg [15:0] pages[0:15359];
        reg [15:0] q;
        always @(posedge clk)begin
            if(inside_now)q<=pages[rd[16:3]];
            if(!reset && valid && good && (wide || wx[2:0]==n))
                pages[wr[16:3]]<=wide?pixels[16*n+:16]:rgb0[15:0];
        end
        assign words[n]=q;
    end endgenerate
    assign boundary=(h==799&&v==524);
    wire [15:0] dim=(read_color>>1)&16'h7bef;
    assign rgb=inside_q?(shade_q?dim:read_color):16'd0;
    always @(posedge clk)begin
        if(inside_now)select<=rd[2:0];
        if(reset)begin
            h<=0;v<=0;sx<=0;sy<=0;hs<=1;vs<=1;de<=0;
            pending<=0;front<=0;live<=0;addr<=0;fault<=0;
            inside_q<=0;shade_q<=0;shade_front<=0;shade_back<=0;
        end else begin
            sx<=h;sy<=v;
            hs<=!(h>=656&&h<752);vs<=!(v>=490&&v<492);
            de<=h<640&&v<480;
            inside_q<=inside_now&&live;
            shade_q<=shade_front&&v[0];
            if(h==799)begin h<=0;v<=(v==524)?10'd0:v+1'b1;end
            else h<=h+1'b1;
            if(valid)begin
                if(!good)fault<=1;
                else if(addr==(wide?61432:61439))begin pending<=1;addr<=0;shade_back<=lines;end
                else addr<=addr+(wide?16'd8:16'd1);
            end
            if(boundary&&pending&&!hold)begin
                front<=!front;pending<=0;live<=1;shade_front<=shade_back;
            end
        end
    end
endmodule
