// Moon atlas is a static background. Everything that moves is a hardware layer.
module bf_orbit(
    input wire clk, input wire [8:0] px,input wire [7:0] py,
    input wire [7:0] bx,by,dx,dy,lbat,rbat,flash,
    output reg [15:0] color
);
    reg [15:0] moon[0:61439];
    initial $readmemh("moon.mem",moon);
    integer x,y,b;
    reg signed [9:0] u,v;
    reg signed [20:0] r2;
    reg [15:0] front;
    always @* begin
        x=px;y=py;
        u=x-32-$signed({1'b0,bx}); v=y-$signed({1'b0,by});
        r2=u*u+v*v;
        front=0;
        if(x>=33&&x<38&&y+13>=lbat&&y<=lbat+13)front=(x==34||x==35)?16'hfffc:16'h57dd;
        if(x>=282&&x<287&&y+13>=rbat&&y<=rbat+13)front=(x==283||x==284)?16'hfffc:16'hfcaa;
        for(b=5;b>0;b=b-1)begin
            if(u+(dx[7]?-2:2)*b>=-1&&u+(dx[7]?-2:2)*b<=1&&
               v+(dy[7]?-2:2)*b>=-1&&v+(dy[7]?-2:2)*b<=1)
                front=(b<=2)?16'hbc91:16'h73ae;
        end
        if(r2<=12)front=16'hfff8;
        if(flash!=0&&((u==0||v==0||u==v||u==-v)&&r2>20&&r2<100))front=16'hffba;
    end
    wire [15:0] index=py*16'd320+{7'd0,px};
    reg [15:0] tex,fg;
    always @(posedge clk)begin tex<=moon[index];fg<=front;end
    always @* color=(fg!=0)?fg:tex;
endmodule
