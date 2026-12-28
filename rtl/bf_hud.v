// Shared 5x7 text generator, score conversion ROM and gem icon.
module bf_hud(
    input wire clk,input wire [1:0] cart,input wire [8:0] px,input wire [7:0] py,
    input wire [7:0] r1,r2,r5,r6,r7,
    output reg [15:0] color
);
    reg [4:0] font[0:1023];
    reg [11:0] bcd[0:255];
    initial begin $readmemh("font.mem",font);$readmemh("bcd.mem",bcd);end
    wire [11:0] num=bcd[r5],left=bcd[r6],right=bcd[r7];
    integer x,y,u,v,slot,du,dv;
    // All captions fit in 60 pixels. Decode the character and dot position
    // with a small table instead of division on the pixel path.
    reg [3:0] char_id[0:63];
    reg [2:0] dot_id[0:63];
    integer n;
    initial for(n=0;n<64;n=n+1)begin
        char_id[n]=n/6;
        dot_id[n]=n%6;
    end
    reg [6:0] ch;
    reg [15:0] ink;
    reg [4:0] bits;
    reg [15:0] hud;
    function [6:0] digit(input [3:0] value);
        begin digit=value<10?7'd48+value:7'd55+value;end
    endfunction
    always @* begin
        x=px;y=py; u=0;v=0;ch=0;ink=16'hff9a;hud=0;
        du=(x<15)?15-x:x-15;dv=(y<14)?14-y:y-14;
        case(cart)
          0:begin
            if(du*5+dv*4<22)hud=(du*5+dv*4<16)?16'h2ede:16'hdfff;
            if(y>=11&&y<18)begin
                v=y-11;
                if(x>=25&&x<43)begin
                    u=x-25;
                    ch=digit(u<6?num[11:8]:(u<12?num[7:4]:num[3:0]));
                end else if(x>=250&&x<310)begin
                    u=x-250;ink=16'hfe7a;
                    case(char_id[u[5:0]])
                        0,3:ch="S";1,8:ch="U";2,9:ch="N";4:ch="E";5:ch="T";7:ch="R";default:ch=0;
                    endcase
                end
            end
          end
          1:begin
            if(y>=21&&y<35)begin
                v=(y-21)>>1;
                if(x>=114&&x<138)begin
                    u=(x-114)>>1;ink=16'h57dd;ch=digit(u<6?left[7:4]:left[3:0]);
                end else if(x>=184&&x<208)begin
                    u=(x-184)>>1;ink=16'hfcaa;ch=digit(u<6?right[7:4]:right[3:0]);
                end
            end
          end
          2:begin
            ink=16'h9f1c;
            if(y>=10&&y<17)begin
                v=y-10;
                if(x>=10&&x<58)begin
                    u=x-10;
                    case(char_id[u[5:0]])
                        0:ch="P";1:ch="H";2:ch="A";3:ch="S";4:ch="E";
                        6:ch=digit(r2[7:4]);7:ch=digit(r2[3:0]);default:ch=0;
                    endcase
                end else if(x>=276&&x<306)begin
                    u=x-276;ink=16'hfeb5;
                    case(char_id[u[5:0]])
                        0:ch="1";2:ch="/";4:ch=digit(r1[5:2]);default:ch=0;
                    endcase
                end
            end
            if(y>=175&&y<182&&x>=10&&x<64)begin
                u=x-10;v=y-175;ink=16'h9578;
                case(char_id[u[5:0]])
                    0:ch="L";1:ch="I";2,3,8:ch="S";4:ch="A";5:ch="J";6:ch="O";7:ch="U";default:ch=0;
                endcase
            end
          end
          default: ;
        endcase
        slot=dot_id[u[5:0]];
        bits=font[{ch,v[2:0]}];
        if(slot<5 && ((bits>>(4-slot))&1)!=0)hud=ink;
    end
    always @(posedge clk)color<=hud;
endmodule
