// Mono 24 kHz mechanical sound effects. The enable is a clock-enable,
// not a divided clock. The signed PCM word is sampled before each update.
module bf_motor6(
    input wire clk,reset,ce,
    input wire [3:0] speed,input wire boost,input wire [4:0] impact,
    input wire [7:0] gap,steer,output wire signed [15:0] sample
);
    reg [22:0] crank,noise;
    reg [20:0] rpm;
    reg signed [17:0] rumble,exhaust;
    // Smooth RPM over about 21 ms. Each complete revolution has two
    // firing events. The small jitter comes from the air noise sequence.
    wire [20:0] target=21'd229376+{1'b0,speed,16'd0};
    wire signed [21:0] error=$signed({1'b0,target})-$signed({1'b0,rpm});
    wire signed [12:0] slew=error[21:9];
    wire signed [17:0] fundamental=$signed(crank[21:14]);
    wire signed [17:0] half_rate=$signed(crank[22:15]);
    wire signed [17:0] second=$signed(crank[20:13]);
    wire signed [17:0] knock=$signed(crank[19:12]);
    wire signed [17:0] air=$signed(noise[22:15]);
    // Air turbulence at high load, tyre noise in a skid, a passing car
    // and a short burst of broad-band noise for a barrier or rival hit.
    wire skid=steer<=125||steer>=131;
    wire signed [17:0] wind=impact>=20?air*80:impact>=16?air*40:
        boost?air*18:(speed<6||skid)?air*10:air*4;
    wire signed [17:0] wake=gap>=231?air*16:gap>=209?air*8:18'sd0;
    wire signed [17:0] motor=fundamental*28+half_rate*12+second*12+knock*6;
    wire signed [17:0] low_diff=air*64-rumble;
    wire signed [17:0] combustion=motor+$signed(rumble[17:1])-exhaust;
    wire signed [17:0] mixed=exhaust+wind+wake;
    assign sample=mixed[15:0];
    always @(posedge clk)begin
        if(reset)begin
            crank<=0;noise<=23'h59b46d;rpm<=21'd352256;
            rumble<=0;exhaust<=0;
        end else if(ce)begin
            rpm<=rpm+{{8{slew[12]}},slew};
            crank<=crank+rpm[20:5]+noise[12:8];
            noise<={noise[21:0],noise[22]^noise[17]};
            rumble<=rumble+$signed(low_diff[17:5]);
            exhaust<=exhaust+$signed(combustion[17:3]);
        end
    end
endmodule

// Latch the firmware's state on the same shared swap as the video.
// 25,200,000 / 1,050 = 24,000 samples/s, exactly 400 per video raster.
module bf_audio6(
    input wire clk,reset,init,swap,selected,paused,we,input wire [7:0] wa,wd,
    output reg audio_valid,output reg signed [15:0] audio_pcm
);
    reg [3:0] speed,live_speed;
    reg boost,live_boost,ended,active;
    reg [4:0] impact,live_impact;
    reg [7:0] gap,steer,live_gap,live_steer;
    reg [10:0] divider;
    // BANK clears paused immediately. Gate the old visible frame too,
    // or B from pause briefly restarts the motor during the return to menu.
    wire play=active&&selected&&!paused&&!init;
    wire send_word=play&&divider==0;
    wire signed [15:0] wave;
    bf_motor6 voice(clk,reset||!play,send_word,live_speed,live_boost,live_impact,
                    live_gap,live_steer,wave);
    always @(posedge clk)begin
        if(reset)begin
            speed<=0;boost<=0;impact<=0;gap<=0;steer<=128;ended<=0;
            live_speed<=0;live_boost<=0;live_impact<=0;live_gap<=0;live_steer<=128;
            active<=0;divider<=0;audio_valid<=0;audio_pcm<=0;
        end else begin
            if(init)begin
                speed<=0;boost<=0;impact<=0;gap<=0;steer<=128;ended<=0;
            end else if(we)case(wa)
                3:gap<=wd;6:impact<=wd[4:0];7:speed<=wd[3:0];8:steer<=wd;
                11:boost<=wd[0];14:ended<=|wd;
                default:;
            endcase
            if(swap)begin
                active<=selected&&!ended;
                live_speed<=speed;live_boost<=boost;live_impact<=impact;
                live_gap<=gap;live_steer<=steer;
            end
            divider<=!play||divider==1049?0:divider+1'b1;
            audio_valid<=send_word;
            if(send_word)audio_pcm<=wave;
            else if(!play)audio_pcm<=0;
        end
    end
endmodule
