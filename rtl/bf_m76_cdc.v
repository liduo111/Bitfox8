// A registered-output elastic queue. ASYNC=1 crosses binary data in
// distributed dual-port RAM, and only Gray pointers through synchronizers.
// The common system reset must flush BOTH endpoints and the AXI target.
// See guides/m76.md for physical clock-crossing constraints.
module bf_m76_cdc #(parameter integer WIDTH=32,LG=3,ASYNC=1)(
    input wire s_clk,s_reset,input wire [WIDTH-1:0] s_data,input wire s_valid,
    output wire s_ready,input wire m_clk,m_reset,output reg [WIDTH-1:0] m_data,
    output wire m_valid,input wire m_ready
);
    // The direct profile needs no pointer synchronizers or deep queue.
    localparam integer A=ASYNC!=0 ? LG : 2;
    (* ram_style="distributed" *) reg [WIDTH-1:0] mem[0:(1<<A)-1];
    reg [A:0] tail,head;
    reg present;
    wire full,empty;
    wire push=s_valid && s_ready;
    wire prefetch=!empty && (!present || m_ready);
    wire [A:0] wnext=tail+{{A{1'b0}},push};
    wire [A:0] rnext=head+{{A{1'b0}},prefetch};
    assign s_ready=!s_reset && !full;
    assign m_valid=!m_reset && present;
    always @(posedge s_clk)begin
        if(s_reset)tail<=0;
        else tail<=wnext;
        if(push)mem[tail[A-1:0]]<=s_data;
    end
    always @(posedge m_clk)begin
        if(m_reset)begin head<=0;present<=0;end
        else begin
            head<=rnext;
            if(!present || m_ready)present<=!empty;
            if(prefetch)m_data<=mem[head[A-1:0]];
        end
    end
    generate if(ASYNC!=0)begin: crossing
        reg [A:0] write_gray,read_gray;
        (* ASYNC_REG="TRUE", SHREG_EXTRACT="NO" *) reg [A:0] read_meta,read_sync;
        (* ASYNC_REG="TRUE", SHREG_EXTRACT="NO" *) reg [A:0] write_meta,write_sync;
        always @(posedge s_clk)begin
            if(s_reset)begin write_gray<=0;read_meta<=0;read_sync<=0;end
            else begin
                write_gray<=wnext^(wnext>>1);
                read_meta<=read_gray;
                read_sync<=read_meta;
            end
        end
        always @(posedge m_clk)begin
            if(m_reset)begin read_gray<=0;write_meta<=0;write_sync<=0;end
            else begin
                read_gray<=rnext^(rnext>>1);
                write_meta<=write_gray;
                write_sync<=write_meta;
            end
        end
        assign empty=read_gray==write_sync;
        assign full=write_gray=={~read_sync[A:A-1],read_sync[A-2:0]};
    end else begin: common_clock
        assign empty=head==tail;
        assign full=tail=={~head[A],head[A-1:0]};
    end endgenerate
endmodule

// Common active-high assertion and synchronized release on the DDR UI
// clock. The synchronous simulation profile uses only the system clock.
module bf_m76_reset #(parameter integer ASYNC=1)(
    input wire clk,reset,ddr_clk,output wire ui_clk,ui_reset
);
    generate if(ASYNC!=0)begin: independent
        (* ASYNC_REG="TRUE", SHREG_EXTRACT="NO" *) reg [2:0] stages;
        always @(posedge ddr_clk or posedge reset)begin
            if(reset)stages<=3'b111;
            else stages<={stages[1:0],1'b0};
        end
        assign ui_clk=ddr_clk;
        assign ui_reset=stages[2];
    end else begin: common_clock
        assign ui_clk=clk;
        assign ui_reset=reset;
    end endgenerate
endmodule
