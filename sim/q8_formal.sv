// All count, tag, send, consume and stop inputs remain symbolic. The
// hardware drives low contiguous teams, including the idle empty team.
module q8_sync_proof(
    input clk, reset, input [2:0] count, input [3:0] arrived, stopped, consume,
    input [63:0] tags, input [15:0] send,
    output safe, transition, posted_and_taken, mismatch, naive
);
    wire [3:0] team={count==4,count>=3,count>=2,count>=1};
    wire [3:0] pending;
    wire release_bar,broken;
    bf_q8_sync dut(clk,reset,team,arrived,stopped,consume,tags,send,
                   pending,release_bar,broken);
    reg [3:0] conflicting;
    reg [3:0] next_pending;
    integer i,j;
    always @* begin
        conflicting=0;
        next_pending=0;
        for(i=0;i<4;i=i+1)begin
            next_pending[i]=pending[i] && !consume[i];
            for(j=0;j<4;j=j+1)begin
                if(team[i] && team[j] && tags[16*i+:16]!=tags[16*j+:16])conflicting[i]=1;
                if(send[j*4+i])next_pending[i]=1;
            end
            if(!team[i] || reset)next_pending[i]=0;
        end
    end
    wire waiting=|(arrived & team);
    wire complete=waiting && !(|(team & ~arrived));
    wire abandoned=waiting && |(stopped & team);
    wire different=complete && |conflicting;
    assign safe=release_bar==(complete && !(|conflicting) && !abandoned) &&
        broken==(abandoned || different) && !(broken && release_bar);
    reg prior=0;
    reg [3:0] expected;
    always @(posedge clk)begin prior<=1; expected<=next_pending; end
    assign transition=!prior || pending==expected;
    assign posted_and_taken=consume[0] && send[4] && team[0] && !reset;
    assign mismatch=different && !abandoned;
    // Intentional false property to test the SAT harness.
    assign naive=!complete || release_bar;
endmodule

// Control only. ROM fetch data is checked by Icarus and Verilator.
module q8_loader_proof #(parameter integer HARTS=4)(
    input clk,reset,idle,cfg_valid,input [2:0] op,input [31:0] data,
    output safe,transition,launchable,naive
);
    wire error,start,abort,published,uploading;
    wire [14:0] received,words;
    wire [15:0] entry,checksum;
    bf_q8_program #(.HARTS(HARTS)) dut(.clk(clk),.reset(reset),.idle(idle),.cfg_valid(cfg_valid),
        .cfg_op(op),.cfg_data(data),.cfg_error(error),.start(start),.abort(abort),
        .published(published),.uploading(uploading),.received(received),.checksum(checksum),
        .entry(entry),.words(words),.fetch(4'b0),.fetch_word(56'd0),.insn());
    wire legal=data[15:0]>=1 && data[15:0]<=16384 && !data[16] && !data[17] &&
               data[31:16]<({2'b0,data[15:0]}<<2);
    wire begin_image=op==1 && idle && !uploading && legal;
    wire store=op==2 && idle && uploading && received<words;
    wire seal=op==3 && idle && uploading && received==words &&
              data[31:16]==16'hb166 && data[15:0]==checksum;
    wire launch=op==4 && idle && published && (data==1 || (data==2 && HARTS>=2) ||
              (data==3 && HARTS>=3) || (data==4 && HARTS==4));
    wire cancel=op==5 && idle;
    wire stop=op==6 && !idle;
    wire valid=cfg_valid && !reset;
    wire accepted=valid && (begin_image || store || seal || launch || cancel || stop);
    reg prior=0;
    reg pub,writing;
    reg [14:0] size,rx;
    reg [15:0] origin;
    always @(posedge clk)begin
        prior<=1;
        pub<=!reset && ((accepted && seal) || (published && !(accepted && begin_image)));
        writing<=!reset && ((accepted && begin_image) || (uploading && !(accepted && (cancel || seal))));
        size<=reset ? 0 : accepted && begin_image ? data[14:0] : words;
        origin<=reset ? 0 : accepted && begin_image ? data[31:16] : entry;
        rx<=reset || (accepted && begin_image) ? 0 : received+(accepted && store);
    end
    assign transition=!prior || {pub,writing,size,origin,rx}=={published,uploading,words,entry,received};
    assign safe=(error==(cfg_valid && !accepted)) && start==(valid && launch) &&
                abort==(valid && stop) && !(published && uploading) &&
                received<=words && words<=16384 &&
                (!(published || uploading) || (words!=0 && entry[1:0]==0 && entry[15:2]<words)) &&
                (!published || received==words);
    assign launchable=start && words==1 && data==HARTS;
    assign naive=!(valid && op==4 && idle && data==4) || start;
endmodule
