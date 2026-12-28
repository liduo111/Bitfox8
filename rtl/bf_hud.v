// Shared 5x7 text generator, score conversion ROM and gem icon.
module bf_hud(
    input wire clk,input wire [2:0] cart,input wire [8:0] px,input wire [7:0] py,
    input wire [7:0] r1,r2,r5,r6,r7,r10,r11,r12,r13,result,
    output reg [15:0] color
);
    reg [4:0] font[0:1023];
    reg [11:0] bcd[0:255];
    initial begin $readmemh("font.mem",font);$readmemh("bcd.mem",bcd);end
    wire [11:0] num=bcd[r5],left=bcd[r6],right=bcd[r7],rally=bcd[r12];
    integer x,y,u,v,slot,du,dv,i;
    reg [4:0] pos;
    // All captions fit in 126 pixels. Decode the character and dot position
    // with a small table instead of division on the pixel path.
    reg [4:0] char_id[0:127];
    reg [2:0] dot_id[0:127];
    integer n;
    initial for(n=0;n<128;n=n+1)begin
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
                    case(char_id[u[6:0]])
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
                    case(char_id[u[6:0]])
                        0:ch="P";1:ch="H";2:ch="A";3:ch="S";4:ch="E";
                        6:ch=digit(r2[7:4]);7:ch=digit(r2[3:0]);default:ch=0;
                    endcase
                end else if(x>=276&&x<306)begin
                    u=x-276;ink=16'hfeb5;
                    case(char_id[u[6:0]])
                        0:ch="1";2:ch="/";4:ch=digit(r1[5:2]);default:ch=0;
                    endcase
                end
            end
            if(y>=175&&y<182&&x>=10&&x<64)begin
                u=x-10;v=y-175;ink=16'h9578;
                case(char_id[u[6:0]])
                    0:ch="L";1:ch="I";2,3,8:ch="S";4:ch="A";5:ch="J";6:ch="O";7:ch="U";default:ch=0;
                endcase
            end
          end
          default: ;
        endcase
        // The top strip is also present on the board's RGB565 output.
        pos=0;i=0;
        if(y>=5&&y<=19&&x>=89&&x<231)begin
            hud=16'h10c6;ch=0;ink=16'hfffb;
            if(y>=9&&y<16&&x>=100&&x<220)begin
                u=x-100;v=y-9;pos=char_id[u[6:0]];
                case(cart)
                    0:case(pos)
                        0:ch="G";1:ch="O";2:ch="A";3:ch="L";5:ch="1";6:ch="2";8:ch="C";9:ch="H";10:ch="A";11:ch="I";12:ch="N";
                        14:ch=digit(r11[3:0]);default:ch=0;
                    endcase
                    1:case(pos)
                        0:ch="F";1:ch="I";2:ch="R";3:ch="S";4:ch="T";6:ch="3";10:ch="R";11:ch="A";12:ch="L";13:ch="L";14:ch="Y";
                        16:ch=digit(rally[7:4]);17:ch=digit(rally[3:0]);default:ch=0;
                    endcase
                    2:case(pos)
                        0:ch="T";1:ch="U";2:ch="N";3:ch="E";5:ch="1";6:ch="/";11:ch="L";12:ch="O";13:ch="C";14:ch="K";17:ch="/";18:ch="5";
                        7:begin ch=digit(r10[3:0]);ink=16'hfe67;end
                        16:ch=digit(r12[3:0]);default:ch=0;
                    endcase
                    default:case(pos)
                        0:ch=(cart==4)?"M":"H";1:ch=(cart==4)?"A":"I";
                        2:ch=(cart==4)?"I":"T";3:ch=(cart==4)?"L":"S";
                        5:ch=digit(num[7:4]);6:ch=digit(num[3:0]);
                        7:ch="/";8:ch="1";9:ch="2";default:ch=0;
                    endcase
                endcase
            end
            if(cart==0||cart>=4)begin
                for(i=0;i<3;i=i+1)
                    if(x>=201+i*8&&x<207+i*8&&y>=9&&y<=15)
                        hud=i<r13?16'hfaee:16'h422d;
            end
        end
        if(cart==2&&y>=181&&y<=186&&x>=92&&x<228)begin
            if(y<184)hud=(x-92)*3<r13*2?16'hfe49:16'h316c;
            else hud=(x-92)*3<r11*17?16'h4ff5:16'h1928;
        end
        if(result!=0&&x>=78&&x<242&&y>=69&&y<123)begin
            ch=0;ink=result==1?16'h57f5:16'hfc0c;
            hud=(x<80||x>=240||y<71||y>=121)?ink:16'h10c6;
            if(y>=81&&y<95&&x>=112&&x<208)begin
                u=(x-112)>>1;v=(y-81)>>1;
                if(result==1)case(char_id[u[6:0]])
                    0:ch="Y";1:ch="O";2:ch="U";4:ch="W";5:ch="I";6:ch="N";default:ch=0;
                endcase
                else case(char_id[u[6:0]])
                    0:ch="G";1:ch="A";2:ch="M";3:ch="E";5:ch="E";6:ch="N";7:ch="D";default:ch=0;
                endcase
            end
            if(y>=104&&y<111&&x>=103&&x<217)begin
                u=x-103;v=y-104;ink=16'hfffb;
                case(char_id[u[6:0]])
                    0:ch="A";2:ch="R";3:ch="E";4:ch="T";5:ch="R";6:ch="Y";11:ch="B";13:ch="M";14:ch="E";15:ch="N";16:ch="U";default:ch=0;
                endcase
            end
        end
        slot=dot_id[u[6:0]];
        bits=font[{ch,v[2:0]}];
        if(slot<5 && ((bits>>(4-slot))&1)!=0)hud=ink;
    end
    always @(posedge clk)color<=hud;
endmodule
