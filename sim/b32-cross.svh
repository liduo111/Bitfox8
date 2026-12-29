// Included by b32.sv. node sim/b32-cross.cjs prepares the observations.
// Compare every active clock on directed programs and every SHOW on the
// entire race. Case inequality makes any unexpected X or Z a hard error.
integer stream,cross_case,cross_row,cross_field,cross_clocks=0,cross_frames=0;
reg [7:0] observed[0:255];
always @(posedge clk)if(we)observed[out_addr]<=out_data;

task read_u32(output reg [31:0] v);begin
    if($fscanf(stream,"%h",v)!=1)$fatal(1,"truncated B32 reference at case %0d row %0d",cross_case,cross_row);
end endtask
task verify_u32(input [31:0] v);
    reg [31:0] expected;
    begin
        read_u32(expected);
        if(v!==expected)$fatal(1,"B32 case %0d row %0d field %0d got %h expected %h pc %h",
                              cross_case,cross_row,cross_field,v,expected,pc);
        cross_field=cross_field+1;
    end
endtask
function [31:0] local_word(input integer idx);
    integer row;
    begin
        row=idx>>2;
        case(idx%4)
            0:local_word=dut.ram.store.lane[0].words[row];
            1:local_word=dut.ram.store.lane[1].words[row];
            2:local_word=dut.ram.store.lane[2].words[row];
            3:local_word=dut.ram.store.lane[3].words[row];
        endcase
    end
endfunction
task verify_ram(input integer idx);begin
    verify_u32(local_word(idx));
end endtask
task compare_programs;
    reg [31:0] cases,race,meta,n,value;
    integer j,halt_cases;
    reg fox,runtime,expect_halt;
    begin
        fox=$test$plusargs("fox2");
        runtime=$test$plusargs("runtime");
        halt_cases=0;
        if(runtime)stream=$fopen("../generated/runtime-cross.txt","r");
        else if(fox)stream=$fopen("../generated/fox2-cross.txt","r");
        else stream=$fopen("../generated/b32-cross.txt","r");
        if(!stream)$fatal(1,"Prepare the B32 or Fox 2 reference first");
        read_u32(cases);
        for(cross_case=0;cross_case<cases;cross_case=cross_case+1)begin
            reset=1;repeat(2)tick;reset=0;
            for(j=0;j<256;j=j+1)observed[j]=0;
            read_u32(race);read_u32(meta);read_u32(n);
            if(runtime!=(race==3))$fatal(1,"B32 cross mode mismatch");
            keys=0;
            header(meta);
            for(j=0;j<meta[15:0];j=j+1)begin read_u32(value);send(value);end
            publish(0);launch;
            for(cross_row=0;cross_row<n;cross_row=cross_row+1)begin
                if(runtime)begin
                    read_u32(value);
                    if(value>63)$fatal(1,"B32 KEY width");
                    keys=value[5:0];
                end
                if(!running)next_frame;
                if(race)begin
                    while(running)tick;
                    expect_halt=race==2 || (runtime && cross_row+1==n);
                    if(halted!==expect_halt || reason!==0)$fatal(1,"B32 stopped unexpectedly");
                    if(expect_halt)halt_cases=halt_cases+1;
                    else cross_frames=cross_frames+1;
                end else begin tick;cross_clocks=cross_clocks+1;end
                cross_field=0;
                verify_u32(dut.cycles);verify_u32(pc);
                verify_u32({8'd0,dut.frame_id,dut.cause,dut.irq_status,reason,dut.irq_take,
                            dut.req,dut.waiting,halted,running,dut.valid});
                verify_u32(dut.retired);verify_u32(dut.stalls);verify_u32(dut.redirects);
                verify_u32(dut.timer);verify_u32(dut.vector_pc);verify_u32(dut.epc);
                for(j=0;j<16;j=j+1)verify_u32(dut.core.regs[j]);
                if(dut.valid)verify_u32(dut.insn);
                if(dut.req)begin
                    verify_u32(dut.address);verify_u32(dut.wr);verify_u32(dut.lanes);verify_u32(dut.ack);
                    if(dut.wr)verify_u32(dut.wdata);
                    else if(dut.ack)verify_u32(dut.rdata);
                end
                if(race==2 || runtime)begin
                    for(j=0;j<4096;j=j+1)verify_ram(j);
                end else if(race)begin
                    for(j=0;j<10;j=j+1)verify_ram(j);
                    for(j=132;j<142;j=j+1)verify_ram(j);
                    for(j=0;j<19;j=j+1)verify_u32(observed[j]);
                    if(fox)verify_u32(observed[247]);
                end
            end
        end
        if($fscanf(stream,"%h",value)==1)$fatal(1,"extra data in B32 reference");
        $fclose(stream);
        if(runtime)begin
            if(cases!=4 || halt_cases!=4 || cross_frames!=210)$fatal(1,"Fox runtime cross coverage");
            $display("PASS Fox runtime Icarus vs WebAssembly, 210 SHOWs, 4 halts, KEY input, all GPRs, counters and 214 full SRAM images");
        end else if(fox)begin
            if(cases!=4 || halt_cases!=3 || cross_frames!=476)$fatal(1,"Fox 2 cross coverage");
            $display("PASS Fox 2 Icarus vs WebAssembly, 476 race updates, all GPRs, scores and scene writes, 3 full SRAM images");
        end else begin
            if(cases!=8 || cross_clocks<10000 || cross_frames!=476)$fatal(1,"B32 cross coverage");
            $display("PASS B32 Icarus vs WebAssembly, %0d cycles, %0d race updates, all GPRs, counters, IRQ, SRAM, scores and scene writes",
                     cross_clocks,cross_frames);
        end
    end
endtask
