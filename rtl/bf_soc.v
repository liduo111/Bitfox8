// BITFOX 8 v2. CPU, 4 x 256 words of ROM, 256 bytes RAM, memory mapped bus.
// cart/keys/auto_mode/step are synchronous inputs. Change cart at reset.
// Host reads the data RAM when step=0. F0..F2 bypass RAM on CPU reads only.
module bf_soc(
    input wire clk, reset, step, auto_mode,
    input wire [1:0] cart, keys,
    input wire [7:0] host_addr,
    output wire [7:0] host_data,
    output wire [7:0] pc, a, x, addr, dout, din,
    output wire [15:0] insn,
    output wire z, c, we, show, halt, ready, commit
);
    reg [15:0] rom[0:1023];
    reg [7:0] sine[0:255];
    (* ram_style="distributed" *) reg [7:0] mem[0:255];
    initial begin
        $readmemh("cart.mem",rom);
        $readmemh("sin.mem",sine);
    end
    reg [8:0] init_pos;
    assign ready = init_pos[8] && !reset;
    wire cpu_we, cpu_show, cpu_halt;
    assign commit = ready && step && !cpu_halt;
    assign insn = rom[{cart,pc}];
    wire [7:0] rd = mem[commit ? addr : host_addr];
    assign host_data = rd;
    assign din = (addr==8'hf0) ? {6'd0,keys} :
                 (addr==8'hf1) ? {7'd0,auto_mode} :
                 (addr==8'hf2) ? sine[x] : rd;
    wire io_hit = (addr>=8'hf0) && (addr<=8'hf2);
    assign we = commit && cpu_we && !io_hit;
    assign show = commit && cpu_show;
    assign halt = ready && cpu_halt;
    wire [7:0] wa = ready ? addr : init_pos[7:0];
    wire [7:0] wd = ready ? dout : 8'd0;
    always @(posedge clk) begin
        if(reset) init_pos<=0;
        else if(!ready) init_pos<=init_pos+1'b1;
        if(!reset && (!ready || we)) mem[wa]<=wd;
    end
    bitfox8 core(.clk(clk),.ce(commit),.reset(!ready),.insn(insn),.din(din),
        .pc(pc),.a(a),.x(x),.z(z),.c(c),.addr(addr),.dout(dout),
        .we(cpu_we),.show(cpu_show),.halt(cpu_halt));
endmodule
