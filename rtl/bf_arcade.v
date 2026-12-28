// Cartridge 4 = Sky Courier, 5 = Aurora Guard. One registered pixel of
// latency. The CPU owns the object positions, scoring and collision tests.
module bf_arcade(
    input wire clk,night,input wire [8:0] px,input wire [7:0] py,
    input wire [7:0] tx,ty,player,phase,charge,flash,
    output wire [15:0] color
);
    reg [15:0] scenes[0:122879],actors[0:1535];
    initial begin
        $readmemh("scenes.mem",scenes);
        $readmemh("actors.mem",actors);
    end
    wire [16:0] index=(night?17'd61440:17'd0)+py*17'd320+px;
    function integer mag(input integer d);
        begin mag=d<0?-d:d;end
    endfunction
    integer x,y,u,v,dx,dy,w,h,tail,r;
    reg [10:0] addr;
    reg [15:0] ink;
    reg visible;
    always @* begin
        x=px;y=py;ink=0;addr=0;visible=0;
        dx=x-(night?32:60)-tx;dy=y-ty;
        w=mag(dx);h=mag(dy);
        tail=x+phase;
        r=0;
        if(!night)begin
            // Wind streaks and a striped pair of beacons framing the gate.
            if(y>22&&y<146&&y[3:0]==9&&((tail+y*3)&127)<13)ink=16'hefff;
            if(w<=4&&h>=22)begin
                ink=(w>=3)?16'h1251:(((dy+dx)&8)!=0?16'hfffc:16'hfa09);
            end
            if(h>=19&&h<=24&&w<=10)ink=(h==19||w==10)?16'h196d:16'hfe65;
            if(w==0&&h<18&&h[2])ink=16'hffff;
            if(w+h<=9)ink=(w+h>7)?16'hc384:16'hfe22;
            if(w<=6&&h<=4)ink=(h==4||w==6||w+dy==2)?16'hb300:16'hffff;
            u=x-36;v=y-player+13;
            if(x<43&&x>5&&mag(y-player)<2&&tail[3:0]<10)ink=16'hffff;
            if(flash!=0&&mag(mag(x-60)+mag(y-player)-(34-flash))<=1)
                ink=16'hffb1;
        end else begin
            // The bracket and the lock meter share the firmware's +/-13 window.
            u=x-32-player+24;v=y-154;
            if(mag(u-24)<=13&&y>=181&&y<=184)
                ink=(u-11<charge*3)?16'h67fb:16'h398e;
            if(mag(u-24)==13&&y>26&&y<151&&((y+phase)&7)<2)ink=16'h4d78;
            if(charge!=0&&flash==0)begin
                if((w==26&&h>=11&&h<=17)||(h==17&&w>=21&&w<=26))ink=16'hffa7;
                if(mag(u-24)<=1&&y>ty&&y<155)ink=16'h372d;
            end
            if(flash!=0)begin
                r=30-flash*2;
                if(w<=flash&&y>ty&&y<157)ink=(w*2<flash)?16'hffff:16'h37fe;
                if(w+h<=r&&w+h>=r-3)ink=16'hfe6a;
                if((w==h||w<=2||h<=2)&&w+h<r+9)ink=16'hfffe;
            end
        end
        if(u>=0&&u<52&&v>=0&&v<26)begin
            visible=1;
            addr={1'b0,night,v[4:1],u[5:1]};
        end else if(night&&flash==0&&w<24&&h<13)begin
            visible=1;
            addr=1024+((dy+13)>>1)*32+((dx+24)>>1);
        end
    end
    reg [15:0] bg,fg,sprite;
    reg on_sprite;
    always @(posedge clk)begin
        bg<=scenes[index];fg<=ink;
        sprite<=actors[addr];on_sprite<=visible;
    end
    assign color=(on_sprite&&sprite!=0)?sprite:(fg!=0?fg:bg);
endmodule
