// Independent decimal conversion. Check every output pixel of every
// speed digit, including the 255 -> 270 boundary and tuning past 300.
module dashboard;
    reg clk=0;
    reg [7:0] speed=0,y=0;
    reg [8:0] x=0;
    wire [127:0] pixels;
    reg [4:0] font[0:1023];
    bf_dash6 dut(clk,1'b1,x,y,8'd0,8'd0,speed,8'd0,8'd1,8'd3,8'd0,8'd0,pixels);
    integer v,digit,row,j,kmh,number;
    reg [7:0] expected;
    initial begin
        $readmemh("font.mem",font);
        for(v=0;v<256;v=v+1)begin
            speed=v;
            kmh=v*30;
            if(kmh>999)kmh=999;
            for(digit=0;digit<3;digit=digit+1)begin
                x=240+digit*8;
                number=digit==0?kmh/100:digit==1?(kmh/10)%10:kmh%10;
                for(row=0;row<7;row=row+1)begin
                    y=8+row;
                    expected={1'b0,font[(48+number)*8+row],2'b0};
                    if(!digit && kmh<100)expected=0;
                    #1 clk=1;#1 clk=0;
                    for(j=0;j<8;j=j+1)
                        if(pixels[j*16+:16] !== (expected[7-j]?16'h471f:16'h10a6))
                            $fatal(1,"speed %d expected %d km/h digit %d row %d pixel %d",v,kmh,digit,row,j);
                end
            end
        end
        $display("PASS dashboard, all 256 speed bytes, 43008 glyph pixels, 270/300/360 km/h and saturation");
        $finish;
    end
endmodule
