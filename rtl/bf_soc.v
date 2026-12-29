// The fourth ROM bank is a bare-metal launcher. The CPU changes banks with
// an ordinary store to F3. Preferences survive a bank switch, not reset.
`include "bf_map.vh"
`include "ridge65.vh"
module bf_soc(
    input wire clk, reset, fire,
    input wire [5:0] buttons, pressed,
    output reg [2:0] cart,output reg [2:0] prefs,
    output reg paused, output wire auto_mode,
    output reg running, output wire ready,show,commit,we,
    output wire [11:0] pc, output wire [7:0] a,x,addr,din,dout,
    output wire extended,halted,output wire [1:0] program_mode,flags,
    output reg [3:0] fault_code, output wire [4:0] stack_depth,
    output reg [31:0] retired,exec_clocks,private_ops,wait_clocks,
    output wire [15:0] insn,output wire [2:0] cursor,output wire settings,
    output wire [7:0] scene_addr, output reg cpu_fault,
    input wire [31:0] video_status,output reg [7:0] frame_id,
    output wire mesh_we,output wire [9:0] mesh_addr,
    output wire [31:0] mesh_data,mesh_control,
    input wire [31:0] v6_cycles,v6_writes,
    output wire [3:0] shader_length, output wire [31:0] code0,code1,code2,code3,code4,code5,code6,code7,
    input wire [31:0] s_axi_awaddr, input wire [2:0] s_axi_awprot, input wire s_axi_awvalid,
    input wire [31:0] s_axi_wdata, input wire [3:0] s_axi_wstrb, input wire s_axi_wvalid,
    input wire s_axi_bready, input wire [31:0] s_axi_araddr, input wire [2:0] s_axi_arprot,
    input wire s_axi_arvalid, input wire s_axi_rready, output wire s_axi_awready,
    output wire s_axi_wready, output wire s_axi_bvalid, output wire [1:0] s_axi_bresp,
    output wire s_axi_arready, output wire s_axi_rvalid, output wire [31:0] s_axi_rdata,
    output wire [1:0] s_axi_rresp,
    // External synchronous peripheral window, 0x5000_0000 .. 0x5000_FFFF.
    input wire dev_present, dev_ready, dev_error, input wire [31:0] dev_rdata,
    output wire dev_valid, dev_write, output wire [15:0] dev_addr,
    output wire [31:0] dev_wdata, output wire [3:0] dev_strb, output wire [2:0] dev_prot,
    output wire dma_busy, dma_irq,
    output wire tx_valid, tx_write, output wire [1:0] tx_owner, tx_resp,
    output wire [31:0] tx_addr, tx_data, output wire [3:0] tx_strb,
    output wire [4:0] tx_wait
);
    reg [15:0] rom[0:1791];
    reg [15:0] compiled_rom[0:(1<<`BF_RIDGE_BITS)-1];
    reg [15:0] compiled_insn;
    reg [7:0] sine[0:255];
    (* ram_style="distributed" *) reg [7:0] mem[0:255];
    initial begin
        $readmemh("cart.mem",rom);
        $readmemh("sin.mem",sine);
        $readmemh("ridge65.mem",compiled_rom);
    end
    reg [8:0] init_pos;
    reg [2:0] last_cart;
    reg [3:0] key;
    reg ended;
    reg [3:0] events;
    reg manual;
    reg [2:0] menu_row;
    reg menu_tab;
    assign cursor=menu_row;
    assign settings=menu_tab;
    assign ready=init_pos[8]&&!reset;
    wire cpu_we,cpu_show,cpu_halt,cpu_read,z,c,fast;
    assign flags={c,z};
    wire [11:0] next_pc,program_entry;
    wire [12:0] program_length;
    wire [3:0] trap;
    wire [2:0] target;
    wire [15:0] loaded_insn;
    wire [31:0] program_rd,program_data;
    wire program_bad,program_cs,request;
    wire idle=ready && !running && !cpu_fault;
    wire launch=idle && fire && cart==3 && request;
    wire downloaded=program_mode==2 && cart==target;
    wire compiled=program_mode==1 && cart==6;
    assign extended=downloaded || compiled;
    wire [11:0] entry=downloaded ? program_entry : 12'd0;
    wire [12:0] length=downloaded ? program_length : compiled ? `BF_RIDGE_WORDS : 13'd256;
    wire data_op=(!fast && cpu_we) || cpu_show || cpu_read;
    wire executing=ready && running && !cpu_fault;
    wire active=executing && !cpu_halt && trap==0;
    wire cpu_done;
    wire [1:0] cpu_status;
    wire [31:0] cpu_result;
    assign commit=active && (!data_op || (cpu_done && cpu_status==0));
    assign halted=ready && cpu_halt && trap==0;
    // The synchronous store follows the next retired PC, including taken
    // branches, returns and page crossings. Bus stalls re-fetch the same PC.
    wire [11:0] fetch_pc=!ready ? entry : commit ? next_pc : pc;
    always @(posedge clk)compiled_insn<=compiled_rom[fetch_pc[`BF_RIDGE_BITS-1:0]];
    assign insn=downloaded ? loaded_insn : compiled ? compiled_insn : rom[{cart,pc[7:0]}];
    assign auto_mode=prefs[0]&&!manual;
    bf_program #(.BUILTIN(1)) programs(
        .clk(clk),.reset(reset),.cs(program_cs),.wr(tx_write),.regno(tx_addr[11:2]),
        .payload(program_data),.lanes(tx_strb),.result(program_rd),.bad(program_bad),
        .safe(idle && cart==3 && !fire),.launch(launch),.halted(halted),.extended(extended),
        .fetch_pc(fetch_pc),.current_pc(pc),.cart(cart),.fault(fault_code),.depth(stack_depth),
        .retired(retired),.clocks(exec_clocks),.visits(private_ops),.stalls(wait_clocks),
        .instruction(loaded_insn),.mode(program_mode),.request(request),.target(target),
        .entry(program_entry),.length(program_length)
    );

    // F8..FB are four bytes of a word pointer. FC..FF are its data lanes.
    // Legacy slots retain one byte per word. SHOW is an ordered doorbell.
    reg [31:0] pointer;
    wire indirect=addr>=8'hfc && !cpu_show;
    wire [1:0] lane=(!cpu_show && addr>=8'hf8) ? addr[1:0] : 2'd0;
    wire [3:0] lanes=lane==0?4'b0001:lane==1?4'b0010:lane==2?4'b0100:4'b1000;
    wire [31:0] cpu_addr=cpu_show ? `BF_SHOW :
        indirect ? pointer : addr>=8'hf8 ? `BF_PTR :
        addr>=8'hf0 ? (`BF_CONTROL | {27'd0,addr[2:0],2'd0}) : {22'd0,addr,2'd0};
    wire [31:0] cpu_data=cpu_show ? 32'd1 : lane==0 ? {24'd0,dout} :
        lane==1 ? {16'd0,dout,8'd0} : lane==2 ? {8'd0,dout,16'd0} : {dout,24'd0};
    assign din=fast ? mem[addr] : lane==0 ? cpu_result[7:0] : lane==1 ? cpu_result[15:8] :
               lane==2 ? cpu_result[23:16] : cpu_result[31:24];
    wire [7:0] slot=tx_addr[30] ? {4'hf,tx_addr[5:2]} : tx_addr[9:2];
    wire [7:0] local_byte=(slot==8'hf0)?{4'd0,key}:
               (slot==8'hf1)?{7'd0,auto_mode}:
               (slot==8'hf2)?sine[x]:
               (slot==8'hf3)?{5'd0,cart}:
               (slot==8'hf4)?{5'd0,prefs}:
               (slot==8'hf5)?{4'd0,events}:
               (slot==8'hf6)?{5'd0,last_cart}:mem[slot];
    wire [31:0] local_rd=tx_addr==`BF_PTR ? pointer : {24'd0,local_byte};
    bf_fabric fabric(
        .x_cs(),.x_data(),.x_ready(1'b0),.x_bad(1'b0),.x_rd(32'd0),
        .clk(clk),.reset(reset),.cpu_req(active && data_op),.cpu_write(cpu_we || cpu_show),
        .cpu_indirect(indirect),.cpu_addr(cpu_addr),.cpu_data(cpu_data),.cpu_strb(lanes),
        .cpu_done(cpu_done),.cpu_status(cpu_status),.cpu_result(cpu_result),
        .mesh_we(mesh_we),.mesh_addr(mesh_addr),.mesh_data(mesh_data),.mesh_control(mesh_control),
        .v6_cycles(v6_cycles),.v6_writes(v6_writes),.shader_length(shader_length),
        .code0(code0),.code1(code1),.code2(code2),.code3(code3),
        .code4(code4),.code5(code5),.code6(code6),.code7(code7),
        .local_rd(local_rd),.video_status(video_status),
        .program_cs(program_cs),.program_data(program_data),.program_rd(program_rd),.program_bad(program_bad),
        .s_axi_awaddr(s_axi_awaddr), .s_axi_awprot(s_axi_awprot), .s_axi_awvalid(s_axi_awvalid),
        .s_axi_wdata(s_axi_wdata), .s_axi_wstrb(s_axi_wstrb), .s_axi_wvalid(s_axi_wvalid),
        .s_axi_bready(s_axi_bready), .s_axi_araddr(s_axi_araddr), .s_axi_arprot(s_axi_arprot),
        .s_axi_arvalid(s_axi_arvalid), .s_axi_rready(s_axi_rready), .s_axi_awready(s_axi_awready),
        .s_axi_wready(s_axi_wready), .s_axi_bvalid(s_axi_bvalid), .s_axi_bresp(s_axi_bresp),
        .s_axi_arready(s_axi_arready), .s_axi_rvalid(s_axi_rvalid), .s_axi_rdata(s_axi_rdata),
        .s_axi_rresp(s_axi_rresp),
        .dev_present(dev_present), .dev_ready(dev_ready), .dev_error(dev_error), .dev_rdata(dev_rdata),
        .dev_valid(dev_valid), .dev_write(dev_write), .dev_addr(dev_addr), .dev_wdata(dev_wdata),
        .dev_strb(dev_strb), .dev_prot(dev_prot), .dma_busy(dma_busy), .dma_irq(dma_irq),
        .tx_valid(tx_valid), .tx_write(tx_write), .tx_owner(tx_owner), .tx_resp(tx_resp),
        .tx_addr(tx_addr), .tx_data(tx_data), .tx_strb(tx_strb), .tx_wait(tx_wait)
    );
    // Private state and mirrors change exactly once on successful retirement.
    // No external port may access these slots during the response interval.
    wire store=commit && cpu_we;
    wire leave_halt=fire && idle && extended && halted && pressed[3];
    wire switch_bank=(store && addr==8'hf3) || launch || leave_halt;
    wire [7:0] bank_to=launch ? {5'd0,target} : leave_halt ? 8'd3 : dout;
    assign we=store && (addr<8'hf0 || addr==8'hf7);
    assign show=commit && cpu_show;
    wire [7:0] wa=ready?addr:init_pos[7:0];
    wire [7:0] wd=ready?dout:8'd0;
    assign scene_addr=wa;
    wire retry=fire&&!running&&ended&&pressed[2]&&!pressed[3];
    wire toggle_pause=!ended&&pressed[2]&&!pressed[3]&&cart!=3;
    always @(posedge clk)begin
        if(reset || switch_bank || retry)frame_id<=0;
        else if(show && cart!=3)frame_id<=frame_id+1'b1;
        if(reset || switch_bank || retry)pointer<=0;
        else if(store)case(addr)
            8'hf8:pointer[7:0]<={dout[7:2],2'd0};
            8'hf9:pointer[15:8]<=dout;
            8'hfa:pointer[23:16]<=dout;
            8'hfb:pointer[31:24]<=dout;
            default:;
        endcase
        if(reset)begin cpu_fault<=0;fault_code<=0;end
        else if(executing && trap!=0)begin cpu_fault<=1;fault_code<=trap;end
        else if(cpu_done && cpu_status!=0)begin cpu_fault<=1;fault_code<=8;end
    end
    // Measured dispatch-to-SHOW work only. Exclude bank clear, idle display
    // intervals and the launcher instructions before a cartridge switch.
    always @(posedge clk)begin
        if(reset || switch_bank || retry || (fire && idle && !ended && !(paused^toggle_pause)))begin
            retired<=0;exec_clocks<=0;private_ops<=0;wait_clocks<=0;
        end else if(active)begin
            exec_clocks<=exec_clocks+1'b1;
            if(commit)begin
                retired<=retired+1'b1;
                if(fast)private_ops<=private_ops+1'b1;
            end else wait_clocks<=wait_clocks+1'b1;
        end
    end
    always @(posedge clk)begin
        if(!reset&&(!ready||we))mem[wa]<=wd;
        if(reset)begin
            init_pos<=0;cart<=3;prefs<=1;events<=0;key<=0;running<=0;
            ended<=0;manual<=0;paused<=0;last_cart<=0;menu_row<=0;menu_tab<=0;
        end else if(switch_bank||retry)begin
            if(switch_bank)begin
                cart<=(bank_to<7)?bank_to[2:0]:3'd3;
                if(bank_to<7&&bank_to!=3)last_cart<=bank_to[2:0];
            end
            init_pos<=0;running<=1;ended<=0;manual<=0;paused<=0;events<=0;key<=0;
            menu_row<=0;menu_tab<=0;
        end else begin
            if(!ready)init_pos<=init_pos+1'b1;
            if(fire&&!running&&!cpu_fault)begin
                events<=pressed[3:0];
                key<={cart==6?(buttons[5:4]|pressed[5:4]):2'b00,buttons[1:0]|pressed[1:0]};
                if(toggle_pause)paused<=!paused;
                if(pressed[3]||(!ended&&!(paused^toggle_pause)))begin
                    running<=1;
                    if((cart!=3&&|pressed[1:0])||(cart==6&&|pressed[5:4]))manual<=1;
                end
            end
            if(show || halted || (executing && trap!=0) || (cpu_done && cpu_status!=0))running<=0;
            if(store&&addr==8'hf4)prefs<=dout[2:0];
            if(we&&cart!=3&&addr==14)ended<=|dout;
            if(we&&cart==3&&addr==0)menu_row<=dout[2:0];
            if(we&&cart==3&&addr==1)menu_tab<=dout[0];
        end
    end
    bitfox8 core(.clk(clk),.ce(commit),.reset(!ready),.insn(insn),.din(din),
        .wide(extended),.entry(entry),.length(length),.next_pc(next_pc),
        .pc(pc),.a(a),.x(x),.z(z),.c(c),.addr(addr),.dout(dout),
        .trap(trap),.depth(stack_depth),.fast(fast),
        .we(cpu_we),.show(cpu_show),.halt(cpu_halt),.mem_read(cpu_read));
endmodule
