// Four-state motor test. Check reset determinism, clock enables,
// throttle, and independent contributions from tyre, air and impact noise.
module motor;
    reg clk=0,reset=1,ce=0,boost=0;
    reg [3:0] speed=6;
    reg [4:0] impact=0;
    reg [7:0] gap=128,steer=128;
    wire signed [15:0] wave;
    bf_motor6 dut(clk,reset,ce,speed,boost,impact,gap,steer,wave);
    always #1 clk=~clk;
    reg [31:0] hash,baseline,coast;
    reg [15:0] stable;
    integer i,peak,vol,roughness,prev,base_noise,boost_noise;
    task run_voice;
        begin
            reset=1;ce=0;@(negedge clk);reset=0;
            if(impact==0&&boost==0&&speed==6&&steer==128&&gap==128)begin
                stable=wave;repeat(5)@(negedge clk);
                if(wave!==stable)$fatal(1,"clock gating");
            end
            hash=0;peak=0;roughness=0;prev=0;ce=1;
            for(i=0;i<2400;i=i+1)begin
                @(negedge clk);
                if(^wave===1'bx)$fatal(1,"undefined sample");
                vol=wave<0?-$signed(wave):$signed(wave);
                if(vol>peak)peak=vol;
                roughness=roughness+((wave>prev)?wave-prev:prev-wave);
                prev=wave;
                hash={hash[24:0],hash[31:25]}^{16'b0,wave};
            end
            if(peak<1000||peak>26500)$fatal(1,"unexpected amplitude %0d",peak);
            ce=0;stable=wave;repeat(12)@(negedge clk);
            if(wave!==stable)$fatal(1,"CE hold");
        end
    endtask
    initial begin
        run_voice();baseline=hash;base_noise=roughness;
        run_voice();if(hash!==baseline)$fatal(1,"reset sequence");
        speed=10;run_voice();coast=hash;
        if(coast===baseline)$fatal(1,"fixed pitch");
        speed=6;boost=1;run_voice();boost_noise=roughness;
        if(roughness<=base_noise)$fatal(1,"missing boost");
        boost=0;impact=23;run_voice();
        if(roughness<=boost_noise)$fatal(1,"missing impact");
        impact=0;steer=125;run_voice();
        if(hash===baseline)$fatal(1,"missing tyre noise");
        steer=128;gap=238;run_voice();
        if(hash===baseline)$fatal(1,"missing pass");
        $display("PASS 16800 signed PCM samples, enable, RPM, reset, boost, impact, skid and overtake");
        $finish;
    end
endmodule
