// The fourth ROM bank is a bare-metal launcher. The CPU changes banks with
// an ordinary store to F3. Preferences survive a bank switch, not reset.
module bf_soc(
    input wire clk, reset, fire,
    input wire [3:0] buttons, pressed,
    output reg [2:0] cart,output reg [2:0] prefs,
    output reg paused, output wire auto_mode,
    output reg running, output wire ready,show,commit,we,
    output wire [7:0] pc,a,x,addr,din,dout,
    output wire [15:0] insn,output wire [2:0] cursor,output wire settings,
    output wire [7:0] scene_addr
);
    reg [15:0] rom[0:1535];
    reg [7:0] sine[0:255];
    (* ram_style="distributed" *) reg [7:0] mem[0:255];
    initial begin
        $readmemh("cart.mem",rom);
        $readmemh("sin.mem",sine);
    end
    reg [8:0] init_pos;
    reg [2:0] last_cart;
    reg [1:0] key;
    reg ended;
    reg [3:0] events;
    reg manual;
    reg [2:0] menu_row;
    reg menu_tab;
    assign cursor=menu_row;
    assign settings=menu_tab;
    assign ready=init_pos[8]&&!reset;
    wire cpu_we, cpu_show, cpu_halt,z,c;
    assign commit=ready && running && !cpu_halt;
    assign insn=rom[{cart,pc}];
    assign auto_mode=prefs[0]&&!manual;
    assign din=(addr==8'hf0)?{6'd0,key}:
               (addr==8'hf1)?{7'd0,auto_mode}:
               (addr==8'hf2)?sine[x]:
               (addr==8'hf3)?{5'd0,cart}:
               (addr==8'hf4)?{5'd0,prefs}:
               (addr==8'hf5)?{4'd0,events}:
               (addr==8'hf6)?{5'd0,last_cart}:mem[addr];
    wire store=commit && cpu_we;
    wire switch_bank=store && (addr==8'hf3);
    assign we=store && !(addr>=8'hf0 && addr<=8'hf6);
    assign show=commit && cpu_show;
    wire [7:0] wa=ready?addr:init_pos[7:0];
    wire [7:0] wd=ready?dout:8'd0;
    assign scene_addr=wa;
    wire retry=fire&&!running&&ended&&pressed[2]&&!pressed[3];
    wire toggle_pause=!ended&&pressed[2]&&!pressed[3]&&cart!=3;
    always @(posedge clk)begin
        if(!reset&&(!ready||we))mem[wa]<=wd;
        if(reset)begin
            init_pos<=0;cart<=3;prefs<=1;events<=0;key<=0;running<=0;
            ended<=0;manual<=0;paused<=0;last_cart<=0;menu_row<=0;menu_tab<=0;
        end else if(switch_bank||retry)begin
            if(switch_bank)begin
                cart<=(dout<6)?dout[2:0]:3'd3;
                if(dout<6&&dout!=3)last_cart<=dout[2:0];
            end
            init_pos<=0;running<=1;ended<=0;manual<=0;paused<=0;events<=0;key<=0;
            menu_row<=0;menu_tab<=0;
        end else begin
            if(!ready)init_pos<=init_pos+1'b1;
            if(fire&&!running)begin
                events<=pressed;
                key<=buttons[1:0]|pressed[1:0];
                if(toggle_pause)paused<=!paused;
                if(pressed[3]||(!ended&&!(paused^toggle_pause)))begin
                    running<=1;
                    if(cart!=3&&|pressed[1:0])manual<=1;
                end
            end
            if(show||cpu_halt)running<=0;
            if(store&&addr==8'hf4)prefs<=dout[2:0];
            if(we&&cart!=3&&addr==14)ended<=|dout;
            if(we&&cart==3&&addr==0)menu_row<=dout[2:0];
            if(we&&cart==3&&addr==1)menu_tab<=dout[0];
        end
    end
    bitfox8 core(.clk(clk),.ce(commit),.reset(!ready),.insn(insn),.din(din),
        .pc(pc),.a(a),.x(x),.z(z),.c(c),.addr(addr),.dout(dout),
        .we(cpu_we),.show(cpu_show),.halt(cpu_halt));
endmodule
