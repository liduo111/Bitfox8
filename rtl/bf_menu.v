// The launcher composites two indexed background textures, setting-value
// sprites and a moving selection border. Each SHOW takes one scan.
module bf_menu(
    input wire clk,input wire [8:0] x,input wire [7:0] y,input wire [2:0] sel,
    input wire tab,input wire [2:0] prefs,input wire [7:0] phase,output wire [15:0] color
);
    reg [7:0] atlas[0:127103];
    reg [15:0] palette[0:255];
    initial begin $readmemh("menu.mem",atlas);$readmemh("colors.mem",palette);end
    reg [16:0] index;
    reg [7:0] tex;
    reg [15:0] ink,overlay;
    integer l,t,r,b,row,tile,dy;
    always @* begin
        index=(tab?17'd61440:17'd0)+y*17'd320+x;
        l=12+(sel>=3?sel-3:sel)*100;t=sel>=3?114:39;r=l+95;b=t+70;
        row=0;tile=0;dy=0;
        if(!tab && sel==6)begin l=216;t=4;r=310;b=31;end
        if(tab)begin
            l=12;r=307;t=41+sel*35;b=t+30;
            if(y>=111)row=2;else if(y>=76)row=1;
            dy=y-(48+row*35);
            case(row)
                0:tile=prefs[0]?1:0;
                1:tile=prefs[1]?3:2;
                default:tile=prefs[2]?5:4;
            endcase
            if(x>=247&&x<291&&dy>=0&&dy<16)index=122880+tile*704+dy*44+(x-247);
        end
        ink=0;
        if(x>=l&&x<=r&&y>=t&&y<=b)begin
            if(x<l+2||x>r-2||y<t+2||y>b-2)ink=16'hfe69;
            if((x<l+6||x>r-6)&&(y<t+3||y>b-3))ink=16'hff78;
            if((y==t||y==t+1)&&x-l>=phase[4:0]*3&&x-l<phase[4:0]*3+10)ink=16'hfffc;
        end
    end
    always @(posedge clk)begin tex<=atlas[index];overlay<=ink;end
    assign color=overlay!=0?overlay:palette[tex];
endmodule
