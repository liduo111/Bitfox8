// Independent asynchronous, active-high switches. Independent debounce and edge capture.
module bf_button #(parameter integer STABLE=100800)(
    input wire clk, reset, raw, ack, output reg level, hit
);
    (* ASYNC_REG = "TRUE" *) reg meta,synced;
    reg [16:0] count;
    always @(posedge clk)begin
        if(reset)begin meta<=0;synced<=0;level<=0;hit<=0;count<=0;end
        else begin
            meta<=raw;synced<=meta;
            if(ack)hit<=0;
            if(level==synced)count<=0;
            else if(count==STABLE-1)begin
                level<=synced;count<=0;
                if(synced)hit<=1;
            end else count<=count+1'b1;
        end
    end
endmodule
module bf_buttons #(parameter integer STABLE=100800,WIDTH=4)(
    input wire clk,reset,ack,input wire [WIDTH-1:0] raw,
    output wire [WIDTH-1:0] level,hit
);
    genvar i;
    generate for(i=0;i<WIDTH;i=i+1)begin:button
        bf_button #(.STABLE(STABLE)) d(clk,reset,raw[i],ack,level[i],hit[i]);
    end endgenerate
endmodule
