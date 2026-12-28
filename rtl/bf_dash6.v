// Eight-pixel instrument strip aligned with the final V6 color stage.
// One character per group, one synchronous output register. Color zero
// means transparent. A shader cannot recolor the timing and result text.
module bf_dash6(
    input wire clk,enable,input wire [8:0] x,input wire [7:0] y,
    input wire [7:0] passed,flash,speed,fuel,boost,hp,result,seconds,
    output reg [127:0] pixels
);
    reg [4:0] font[0:1023];
    reg [11:0] bcd[0:255];
    initial begin $readmemh("font.mem",font);$readmemh("bcd.mem",bcd);end
    localparam PANEL=16'h10a6,WHITE=16'hfffc,GOLD=16'hfe89,
        CYAN=16'h471f,PINK=16'hfa4b,DIM=16'h5aee;
    wire [5:0] col=x[8:3];
    wire [7:0] remaining=seconds>=40?8'd0:8'd40-seconds;
    wire [11:0] time_bcd=bcd[remaining];
    // The decimal value is 30 * speed. Look up tens and append a
    // zero so 270, 300 and 360 cannot wrap a byte-sized ROM index.
    // The three-character instrument saturates above its display range.
    wire [7:0] tens=speed+{speed[6:0],1'b0};
    wire [11:0] speed_bcd=bcd[tens];
    wire [11:0] kph=speed>33 ? 12'h999 : {speed_bcd[7:0],4'b0};
    reg [6:0] ch;
    reg [15:0] paper,ink;
    reg [7:0] dots;
    reg [2:0] row;
    reg [15:0] color[0:7];
    reg [4:0] bits;
    integer j;
    always @*begin
        ink=WHITE;paper=0;dots=0;ch=0;row=y[2:0];bits=0;
        if(flash>=14 && (y<3||y>=189||col==0||col==39))paper=PINK;
        if(y>=4&&y<19)begin
            if(col>=1&&col<8)begin
                paper=PANEL;
                if(y==18)paper=GOLD;
                case(col)
                    2:ch="P";
                    3:begin ch=7'd57-passed[3:0];ink=GOLD;end
                    5:ch="/";6:ch="9";default:;
                endcase
            end
            if(col>=16&&col<24)begin
                paper=PANEL;ink=remaining<=8?PINK:WHITE;
                if(y==18)paper=ink;
                case(col)
                    17:ch="0";18:ch=":";
                    19:ch=7'd48+time_bcd[7:4];20:ch=7'd48+time_bcd[3:0];
                    22:ch="S";default:;
                endcase
            end
            if(col>=29&&col<39)begin
                paper=PANEL;ink=boost?CYAN:WHITE;
                if(y==18)paper=boost?CYAN:GOLD;
                case(col)
                    30:ch=speed<4?0:7'd48+kph[11:8];
                    31:ch=7'd48+kph[7:4];32:ch=7'd48+kph[3:0];
                    34:ch="K";35:ch="M";36:ch="/";37:ch="H";default:;
                endcase
            end
            if(y<8||y>=15)ch=0;
        end
        if(y>=173&&y<188)begin
            if(col>=1&&col<8)begin
                paper=PANEL;
                if(col==2)ch="H";
                if(col==3)ch="P";
                if(col>=4)begin
                    ink=col-4<hp?(flash>0?PINK:GOLD):DIM;
                    if(col<7&&y>=177&&y<=182)dots=8'b01111110;
                end
            end
            if(col>=26&&col<39)begin
                paper=PANEL;ink=boost?CYAN:WHITE;
                case(col)
                    27:ch="B";28,29:ch="O";30:ch="S";31:ch="T";default:;
                endcase
                if(col>=32&&col<38&&y>=177&&y<=182)begin
                    dots=8'b01111110;ink=CYAN;
                end
            end
            if(y<176||y>=183)ch=0;
        end
        if(result!=0&&col>=10&&col<30&&y>=70&&y<116)begin
            paper=PANEL;ink=result==1?GOLD:PINK;
            if(y==70||y==71||y==114||y==115)paper=ink;
            if(y>=80&&y<87)begin
                if(result==1)case(col)
                    15:ch="P";16:ch="1";18:ch="F";19,21:ch="I";20:ch="N";
                    22:ch="S";23:ch="H";default:;
                endcase
                else if(hp==0)case(col)
                    16:ch="C";17:ch="R";18:ch="A";19:ch="S";20:ch="H";
                    21:ch="E";22:ch="D";default:;
                endcase
                else case(col)
                    16,23:ch="T";17:ch="I";18:ch="M";19:ch="E";
                    21:ch="O";22:ch="U";default:;
                endcase
            end
            if(y>=96&&y<103)begin
                ink=WHITE;
                case(col)
                    12:ch="A";14,17:ch="R";15,24:ch="E";16:ch="T";18:ch="Y";
                    21:ch="B";23:ch="M";25:ch="N";26:ch="U";default:;
                endcase
            end
        end
        bits=font[{ch,row}];
        if(ch!=0)dots={1'b0,bits,2'b00};
        for(j=0;j<8;j=j+1)begin
            color[j]=dots[7-j]?ink:paper;
            if(col>=32&&col<38&&y>=177&&y<=182&&dots[7-j]&&{col[2:0],3'd0}+j>=fuel)
                color[j]=DIM;
        end
    end
    genvar n;
    generate for(n=0;n<8;n=n+1)begin: lane
        always @(posedge clk)if(enable)pixels[n*16+:16]<=color[n];
    end endgenerate
endmodule
