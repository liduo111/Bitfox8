// 64 connected segments, integer DDA at 64 positions each. A single synchronous
// read port and a single write port for a persistent hue/lifetime buffer.
module bf_garden(
    input wire clk,reset,start,scan,input wire [8:0] px,input wire [7:0] py,
    input wire we,input wire [7:0] wa,wd,freq,phase,
    output wire drawing, output reg [15:0] color
);
    reg [7:0] xv[0:63],yv[0:63];
    reg [15:0] phosphor[0:255];
    initial $readmemh("phosphor.mem",phosphor);
    always @(posedge clk)begin
        if(we&&wa>=32&&wa<96)xv[wa-8'd32]<=wd;
        if(we&&wa>=96&&wa<160)yv[wa-8'd96]<=wd;
    end
    reg [7:0] oldfreq;
    reg [15:0] pos;
    reg [1:0] state;
    localparam REST=0,CLEAR=1,TRACE=2;
    assign drawing=(state!=REST);
    always @(posedge clk)begin
        if(reset)begin state<=REST;pos<=0;oldfreq<=0;end
        else if(start)begin
            state<=(oldfreq!=freq||oldfreq==0)?CLEAR:TRACE;oldfreq<=freq;pos<=0;
        end else if(state==CLEAR)begin
            if(pos==61439)begin pos<=0;state<=TRACE;end else pos<=pos+1'b1;
        end else if(state==TRACE)begin
            if(pos==4095)begin pos<=0;state<=REST;end else pos<=pos+1'b1;
        end
    end
    wire [5:0] i=pos[11:6],j=i+6'd1;
    wire [6:0] a={1'b0,pos[5:0]},b=7'd64-a;
    wire [14:0] xp=(xv[i]*b+xv[j]*a),yp=(yv[i]*b+yv[j]*a);
    wire [8:0] u=40+((xp*24'd241+8192)>>14);
    wire [7:0] v=23+((yp*24'd146+8192)>>14);
    wire [15:0] xy=v*16'd320+{7'd0,u};
    wire [15:0] rd=py*16'd320+{7'd0,px};
    reg [15:0] last;
    reg [8:0] sample;
    reg pending,grid;
    reg grid_x[0:511],grid_y[0:255];
    integer gx,gy;
    initial begin
        for(gx=0;gx<512;gx=gx+1)grid_x[gx]=(gx%10==0);
        for(gy=0;gy<256;gy=gy+1)grid_y[gy]=(gy%10==6);
    end
    wire [3:0] hue=4'd7+phase[7:4]+{1'b0,i[5:3]};
    (* ram_style="block" *) reg [8:0] trail[0:61439];
    wire [15:0] dest=(state==CLEAR)?pos:((state==TRACE)?xy:last);
    wire [8:0] fade=(sample[3:0]==0)?9'd0:{1'b0,sample[7:4],sample[3:0]-1'b1};
    wire [8:0] wr=(state==CLEAR)?9'd0:((state==TRACE)?{a==0,hue,4'hf}:fade);
    always @(posedge clk)begin
        if(scan) sample<=trail[rd];
        if(!reset && (drawing||pending))trail[dest]<=wr;
        pending<=scan && !reset;
        last<=rd;
        grid<=grid_x[px] && grid_y[py];
    end
    always @* begin
        color=grid?16'h2188:16'h0863;
        if(sample[3:0]!=0)color=phosphor[sample[7:0]];
        if(sample[8])color=16'hdfff;
    end
endmodule
