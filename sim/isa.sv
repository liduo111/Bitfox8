// Independent arithmetic, control-flow and structural checks for Bitfox 8.
module isa;
    reg clk=0,reset=1,ce=0,wide=1;
    reg [11:0] entry=0;
    reg [12:0] length=4096;
    reg [15:0] insn=0;
    reg [7:0] din=0;
    wire [11:0] pc,next_pc;
    wire [7:0] a,x,addr,dout;
    wire [4:0] depth;
    wire [3:0] trap;
    wire c,z,we,fast,mem_read,show,halt;
    bitfox8 dut(.*);
    task pulse;
        begin #1;clk=1;#1;clk=0;#1; end
    endtask
    task boot(input [11:0] at);
        begin ce=0;reset=1;insn=0;entry=at;pulse;reset=0;ce=1;end
    endtask
    task put(input [15:0] word);
        begin insn=word;#1;if(trap!==0)$fatal(1,"unexpected trap %d at %h (%h)",trap,pc,word);pulse;end
    endtask
    task blocked(input [15:0] word,input [3:0] why);
        reg [34:0] before_state;
        begin
            before_state={pc,a,x,c,z,depth};insn=word;#1;
            if(trap!==why)$fatal(1,"expected trap %d got %d for %h",why,trap,word);
            pulse;
            if({pc,a,x,c,z,depth}!==before_state)$fatal(1,"state changed on fault or stall");
        end
    endtask
    task check_alu(input [15:0] word,input integer result,input bit carry_out);
        begin
            insn=word;#1;
            if(dut.na!==result[7:0] || dut.nc!==carry_out || dut.nz!==(result[7:0]==0) || trap!==0)
                $fatal(1,"ALU word %h, input %d/%d C=%b, expected %d C=%b",insn,a,din,c,result[7:0],carry_out);
        end
    endtask
    integer i,j,h,u,total;
    initial begin
        boot(12'hfff);put(16'h8900);
        if(pc!==12'h900)$fatal(1,"jump out of final word");
        put(16'h9abc);put(16'ha123);
        if(pc!==12'habd)$fatal(1,"zero conditional across page");
        put(16'h0104);put(16'h1a03);put(16'he123);
        if(pc!==12'h123)$fatal(1,"unsigned high");
        put(16'h1a04);put(16'hfabc);put(16'hb222);
        if(pc!==12'h222)$fatal(1,"equality/no borrow");
        put(16'h1a05);put(16'hcfff);
        if(pc!==4095)$fatal(1,"unsigned low");
        blocked(16'h0000,7);blocked(16'hd000,7);put(16'h3100);
        boot(254);
        for(i=0;i<16;i=i+1)begin
            ce=0;blocked(16'hd000+(i+1)*181,0);ce=1;
            put(16'hd000+(i+1)*181);
            if(depth!==i+1 || pc!==(i+1)*181)$fatal(1,"push");
        end
        blocked(16'hd400,4);
        for(i=15;i>=0;i=i-1)begin
            ce=0;blocked(16'h3200,0);ce=1;put(16'h3200);
            if(depth!==i || pc!==(i?181*i+1:255))$fatal(1,"pop");
        end
        blocked(16'h3200,5);put(16'h0100);
        if(pc!==256)$fatal(1,"PC carry");
        length=256;blocked(16'h3000,1);length=4096;
        blocked(16'h3f00,2);blocked(16'h2508,2);blocked(16'h4ff0,3);
        put(16'h0aff);blocked(16'h5101,3);blocked(16'h50ff,3);
        put(16'h0108);blocked(16'h5908,6);put(16'h5909);blocked(16'h3300,6);
        put(16'h0a04);din=34;put(16'h5006);
        if(a!=34 || addr!=10 || !fast)$fatal(1,"indexed load");
        put(16'h51eb);if(!we || addr!=239 || dout!=34)$fatal(1,"indexed store");
        put(16'h6faa);if(!we || addr!=15 || dout!=170 || a!=34)$fatal(1,"set");
        insn=16'h7e02;din=254;#1;if(!we || addr!=14 || dout!=0)$fatal(1,"bump write");
        pulse;if(!z || !c || a!=0)$fatal(1,"bump flags");
        boot(0);wide=0;repeat(255)put(16'h0000);put(16'hd900);
        if(pc!=0 || depth!=0)$fatal(1,"classic wrap");
        put(16'h0104);put(16'h41f7);
        if(fast||we||a!=4)$fatal(1,"extension executed on legacy ROM");
        wide=1;total=0;
        // Check pre-retirement values, including the highest product byte.
        // Both carry inputs, all 65,536 byte pairs, no hidden test fixtures.
        for(i=0;i<256;i=i+1)begin
            boot(0);put(16'h0100+i);
            for(j=0;j<256;j=j+1)begin
                din=j;
                check_alu(16'h4201,i+j,i+j>=256);
                check_alu(16'h4301,i-j,i>=j);
                check_alu(16'h4d01,j-i,j>=i);
                check_alu(16'h4a01,i*j,i*j>=256);
                if(dut.nx!==(i*j>>8))$fatal(1,"multiply high");
                check_alu(16'h1e00+j,i*j,i*j>=256);
                if(dut.nx!==(i*j>>8))$fatal(1,"immediate multiply high");
                for(h=0;h<2;h=h+1)begin
                    put(16'h2b00+256*h);
                    check_alu(16'h4801,i+j+h,i+j+h>=256);
                    check_alu(16'h4901,i-j-1+h,i>=j+1-h);
                    check_alu(16'h1c00+j,i+j+h,i+j+h>=256);
                    check_alu(16'h1d00+j,i-j-1+h,i>=j+1-h);
                end
                total=total+1;
            end
            for(j=0;j<8;j=j+1)begin
                check_alu(16'h2500+j,i<<j,j?((i>>(8-j))&1):1);
                check_alu(16'h2600+j,i>>j,j?((i>>(j-1))&1):1);
                u=i>127?i-256:i;
                check_alu(16'h2700+j,$signed(u)>>>j,j?((i>>(j-1))&1):1);
            end
        end
        $display("PASS %0d byte pairs, unsigned multiply, both carries, borrow and all shift distances",total);
        $display("PASS legacy wrap, wide jumps, stalls, 16-deep calls, precise traps, indexed RAM and compact writes");
        $finish;
    end
endmodule
