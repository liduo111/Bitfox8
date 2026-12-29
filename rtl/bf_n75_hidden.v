// The fused epilogue accepts four rows x eight columns per clock.
// Ping-pong buffers let the array process the next batch while the last
// hidden tile is rounded, clamped and written. No hidden XMEM traffic.
module bf_n75_hidden #(parameter integer LG=4,R=1<<LG)(
    input wire clk,live,valid,final_group,
    input wire [12:0] start,input wire [2:0] group_id,
    input wire [R-1:0] nonzero,input wire [R*192-1:0] sums,
    input wire [255:0] offsets,input wire [4:0] shift,input wire [6:0] h,
    input wire slot,input wire [2:0] step,input wire release_slot,
    output wire ready,output wire [R*64-1:0] left,output wire [R-1:0] bitmap,
    output reg quant,output reg [12:0] qbase,output reg [2:0] qgroup,
    output wire [255:0] hidden
);
    reg active,terminal;
    reg [12:0] base;
    reg [2:0] col;
    reg [255:0] bias;
    reg [R-1:0] bits;
    reg [R-1:0] nz0,nz1;
    reg [1:0] full;
    wire emitting=live && active;
    wire last=base[LG-1:0]=={LG{1'b1}}-{{(LG-2){1'b0}},2'd3};
    reg complete;
    wire [31:0] round_up=shift==0 ? 0 : 32'd1<<(shift-5'd1);
    always @(posedge clk)begin
        if(!live)begin active<=0;quant<=0;full<=0;end
        else begin
            quant<=active;
            if(active)begin
                base<=base+13'd4;bits<=bits>>4;
                qbase<=base;qgroup<=col;complete<=last && terminal;
                if(last)active<=0;
            end
            if(valid)begin
                active<=1;base<=start;col<=group_id;terminal<=final_group;
                bias<=offsets;bits<=nonzero;
                if(final_group)begin
                    if(start[LG])nz1<=nonzero;
                    else nz0<=nonzero;
                end
            end
            if(quant && complete)full<=full | (qbase[LG] ? 2'b10 : 2'b01);
            if(release_slot)full<=(full | (quant && complete ?
                (qbase[LG] ? 2'b10 : 2'b01) : 2'b00)) & (slot ? 2'b01 : 2'b10);
        end
    end
    assign ready=slot ? full[1] : full[0];
    assign bitmap=slot ? nz1 : nz0;
    wire [191:0] queue[0:R+3];
    genvar i,j;
    generate
        for(i=R;i<R+4;i=i+1)begin: padding
            assign queue[i]=0;
        end
        for(i=0;i<R;i=i+1)begin: row
            reg [191:0] stage;
            reg [63:0] memory[0:15];
            always @(posedge clk)begin
                if(valid)stage<=sums[i*192+:192];
                else if(emitting)stage<=queue[i+4];
                if(live && quant && qbase[LG-1:0]==(i[LG-1:0] & ({{(LG-2){1'b0}},2'd3}^{LG{1'b1}})))
                    memory[{qbase[LG],qgroup}]<=hidden[(i%4)*64+:64];
            end
            assign queue[i]=stage;
            assign left[i*64+:64]=memory[{slot,step}];
        end
        for(i=0;i<4;i=i+1)begin: slice
            for(j=0;j<8;j=j+1)begin: channel
                wire [23:0] dot=queue[i][24*j+:24];
                wire [31:0] biased={{8{dot[23]}},dot}+bias[j*32+:32]+round_up;
                wire signed [31:0] rounded=$signed(biased) >>> shift;
                reg [7:0] value;
                always @(posedge clk)if(emitting)
                    value<=!bits[i] || {1'b0,col,j[2:0]}>=h || rounded[31] ? 8'd0 :
                           |rounded[30:7] ? 8'd127 : rounded[7:0];
                assign hidden[i*64+j*8+:8]=value;
            end
        end
    endgenerate
endmodule
