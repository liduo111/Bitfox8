`timescale 1ns/1ps
// Passive probes only. The original testbench drives and checks every result.
// The example period is a simulation time unit, not a frequency claim.
module capture;
    wire clk=n75.clk,reset=n75.reset,cs=n75.cs,wr=n75.wr;
    wire [5:0] regno=n75.regno;
    wire [31:0] payload=n75.payload;
    wire [12:0] rows=n75.dut.m;
    wire [8:0] reduction=n75.dut.k;
    wire [7:0] outputs=n75.dut.n;
    wire [6:0] hidden_width=n75.dut.h;
    wire busy=n75.busy,irq=n75.irq,done=n75.dut.done;
    wire reused=n75.dut.reused,resident=n75.dut.resident;
    wire [3:0] fault=n75.dut.fault;
    wire [31:0] clocks=n75.dut.clocks,issues=n75.dut.issues;
    wire [31:0] reads=n75.dut.reads,writes=n75.dut.writes,quantized=n75.dut.quantized;
    wire [31:0] starvation=n75.dut.starvation,throttle=n75.dut.throttle;
    wire issue=n75.dut.issue,tile=n75.dut.tile;
    wire hidden_layer=n75.dut.engine.middle,second=n75.dut.engine.scoring;
    wire [12:0] first_row=n75.dut.engine.base;
    wire [3:0] group_index=n75.dut.engine.group_id;
    wire [4:0] k_index=n75.dut.engine.step;
    wire preload=n75.dut.preload,waiting=n75.dut.starved,blocked=n75.dut.blocked;
    wire [4:0] credits=n75.dut.credits;
    wire [3:0] request=n75.request,grant=n75.grant;
    wire [11:0] address=n75.row;
    wire store=n75.store,rfire=n75.dut.rfire,wfire=n75.dut.wfire;
    wire [31:0] write_word0=n75.wdata[31:0],write_word1=n75.wdata[63:32];
    wire [6:0] tokens=n75.dut.engine.array.token;
    wire [7:0] sample0=n75.dut.engine.samples[7:0];
    wire [7:0] weight0=n75.dut.engine.weights[7:0],weight1=n75.dut.engine.weights[71:64];
    wire [31:0] product=n75.dut.engine.array.row[0].pair[0].mac.product[0].q;
    wire [23:0] sum0=n75.dut.engine.sums[23:0],sum1=n75.dut.engine.sums[47:24];
    wire valid=n75.dut.engine.valid;
    wire quant=n75.quant;
    wire [12:0] quant_row=n75.dut.engine.qbase;
    wire [2:0] quant_group=n75.dut.engine.qgroup;
    wire [63:0] activation0=n75.hidden[63:0];
    wire finished=n75.dut.finished;
    reg [2047:0] filename;
    initial begin
        if(!$value$plusargs("waves=%s",filename))filename="n75.vcd";
        // The last two stimuli are the unthrottled matrix and image batch.
        wait(n75.total>=2 && n75.t==n75.total-2);
        $dumpfile(filename);
        $dumpvars(1,capture);
    end
endmodule
