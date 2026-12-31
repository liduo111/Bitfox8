// SAT miters for the actual N75/DMA arbitration and stripe gather RTL.
// No fixed test vectors. Inputs are free on every step, including data.
module n75_ports_proof(
    input clk,reset,store,input [3:0] dma_req,req,allow,
    input [63:0] dma_addr,input [31:0] dma_be,input [255:0] dma_data,
    input [11:0] row,input [511:0] wdata,
    output safe,witnessed
);
    wire [3:0] valid,dma_take,take;
    wire [3:0] accepted=valid & allow;
    wire [7:0] op;
    wire [63:0] addr,be;
    wire [511:0] data;
    bf_n75_ports dut(.*);
    wire [3:0] ok;
    reg [3:0] was_npu,was_dma,blocked;
    reg old_reset;
    reg [3:0] old_dma_req,old_req;
    reg [7:0] old_op;
    reg [63:0] old_addr,old_be;
    reg [511:0] old_data;
    reg old_store;
    reg [11:0] old_row;
    reg [63:0] old_dma_addr;
    reg [31:0] old_dma_be;
    reg [255:0] old_dma_data;
    reg [511:0] old_wdata;
    always @(posedge clk)begin
        old_reset<=reset;was_dma<=dma_take;was_npu<=take;blocked<=valid & ~allow;
        old_dma_req<=dma_req;old_req<=req;
        old_addr<=addr;old_op<=op;old_data<=data;old_be<=be;
        old_store<=store;old_row<=row;old_wdata<=wdata;
        old_dma_addr<=dma_addr;old_dma_be<=dma_be;old_dma_data<=dma_data;
    end
    wire stable=old_store==store && old_row==row && old_wdata==wdata &&
                old_dma_addr==dma_addr && old_dma_be==dma_be && old_dma_data==dma_data;
    genvar j;
    generate for(j=0;j<4;j=j+1)begin: port
        wire [15:0] mask=j%2==0 ? 16'd0 : dma_be[(j/2)*16+:16];
        wire [127:0] payload=j%2==0 ? 128'd0 : dma_data[(j/2)*128+:128];
        wire dma=op[2*j+:2]==(j%2) && addr[16*j+:16]==dma_addr[16*j+:16] &&
                 be[16*j+:16]==mask && data[128*j+:128]==payload;
        wire npu=op[2*j+:2]=={1'b0,store} && addr[16*j+:16]==row*16+j*4 &&
                 be[16*j+:16]==16'hffff && data[128*j+:128]==wdata[128*j+:128];
        wire same=op[2*j+:2]==old_op[2*j+:2] && addr[16*j+:16]==old_addr[16*j+:16] &&
                  be[16*j+:16]==old_be[16*j+:16] && data[128*j+:128]==old_data[128*j+:128];
        wire both=dma_req[j] && req[j];
        wire keep=stable && blocked[j] && !old_reset && (!old_req[j] || req[j]) &&
                  (!old_dma_req[j] || dma_req[j]);
        // A newly arrived competitor cannot displace a blocked master.
        // Given another grant and both requests, a previous winner must yield.
        assign ok[j]=(!take[j] || (req[j] && npu)) &&
                     (!dma_take[j] || (dma_req[j] && dma)) &&
                     (!keep || same) &&
                     (!both || !allow[j] ||
                       (old_reset ? dma_take[j] :
                         !((was_dma[j] && dma_take[j]) || (was_npu[j] && take[j]))));
    end endgenerate
    assign safe=valid==(dma_req | req) && !(|(take & dma_take)) &&
                ((take | dma_take)==accepted) && (&ok);
    assign witnessed=(&was_dma) && (&take) && (&dma_req) && !old_reset;
endmodule

module n75_bus_proof(
    input clk,enable,preload,input offer_read,offer_write,
    input [11:0] next_read,next_write,input [3:0] next_mask,allow,
    input [511:0] memory,noise,output safe,witnessed
);
    // Start idle. A pending source holds its address/mask until commit
    // or cancellation. Its competitor can arrive at any time. A returning
    // fragment is valid for one cycle only. Unused data pins are arbitrary.
    reg started=0;
    wire live=started && enable;
    reg pending_read,pending_write;
    reg [11:0] saved_read,saved_write;
    reg [3:0] saved_mask;
    wire read=pending_read || offer_read;
    wire write=pending_write || offer_write;
    wire [11:0] raddr=pending_read ? saved_read : next_read;
    wire [11:0] waddr=pending_write ? saved_write : next_write;
    wire [3:0] mask=pending_write ? saved_mask : (|next_mask ? next_mask : 4'hf);

    wire rfire,wfire,stall,reply,store;
    wire [511:0] rdata,values;
    wire [3:0] req;
    wire [3:0] take=req & allow;
    wire [2:0] lines;
    wire [11:0] row;
    // Yosys exposes these four wires as read-only induction lemmas.
    // No signal is cut, driven or constrained inside the actual module.
    wire [3:0] got,returning;
    wire held,kind;
    bf_n75_bus dut(.*);

    // Reference holds an explicit set of stripes still owed by the fabric.
    // Advance independently of all DUT outputs, including req and take.
    reg [3:0] owed,arriving;
    reg writing,expect_reply;
    wire busy=live && (read || write);
    wire put=|owed ? writing : preload ? !read : write;
    wire [3:0] need=busy ? (|owed ? owed : (put ? mask : 4'hf)) : 4'd0;
    wire [3:0] hit=need & allow;
    wire [3:0] left=need ^ hit;
    wire done=busy && !(|left);
    wire rd=done && !put,wr=done && put;
    wire [2:0] count={2'b0,hit[0]}+hit[1]+hit[2]+hit[3];
    reg [511:0] expected;
    wire [3:0] retained;
    genvar j;
    generate for(j=0;j<4;j=j+1)begin: lane
        always @(posedge clk)if(hit[j] && !put)
            expected[128*j+:128]<=memory[128*j+:128];
        assign values[128*j+:128]=arriving[j] ? expected[128*j+:128] : noise[128*j+:128];
        assign retained[j]=(!reply && (!(|owed) || writing || owed[j])) ||
            rdata[128*j+:128]==expected[128*j+:128];
    end endgenerate
    reg [2:0] fragments;
    reg seen_split;
    always @(posedge clk)begin
        started<=1;
        pending_read<=live && read && !rd;pending_write<=live && write && !wr;
        saved_read<=raddr;saved_write<=waddr;saved_mask<=mask;
        owed<=left;writing<=put;expect_reply<=rd;
        arriving<=put ? 4'd0 : hit;
        fragments<=!busy || done || put ? 3'd0 : fragments+{2'd0,|hit};
        if(!started)seen_split<=0;
        else if(rd && fragments==3)seen_split<=1;
    end
    // Strengthening makes the correspondence inductive even across
    // arbitrarily long stalls. A selected source remains pending until
    // its last grant. A cancelled transfer clears the entire stripe set.
    wire [3:0] target=writing ? saved_mask : 4'hf;
    wire state=held==(|owed) && returning==arriving && !(held && reply) &&
        (!pending_write || (|saved_mask)) &&
        (!held ? got==0 : (kind==writing && (writing ? pending_write : pending_read) &&
                           !(|(owed & ~target)) && got==(target ^ owed)));
    assign safe=!started || (state && (&retained) && req==need && (!busy || (store==put && row==(put ? waddr : raddr))) &&
                rfire==rd && wfire==wr && stall==(|left) && lines==count &&
                reply==expect_reply && (!reply || rdata==expected));
    // Reach a four-fragment read and a later short write in the same trace.
    assign witnessed=seen_split && wr && mask!=4'hf;
endmodule

// Abstract ONLY the outputs of the compute core. The real descriptor
// decoder, control and counters are retained. This allows completion on
// any edge, arbitrary fault codes, an arbitrarily slow engine and resets.
module n75_control_proof(
    input clk,rst,relaunch,cs,wr,host,input [5:0] regno,
    input [31:0] payload,input [3:0] lanes,
    output safe,layout_ok,endpoints_ok,witnessed
);
    reg started=0;
    wire reset=!started || rst;
    wire [31:0] result,clocks;
    wire bad,busy,irq,store,quant;
    wire [3:0] request,grant=0;
    // The historical single-port controller has no independent writer.
    wire [3:0] put,stream_error,put_grant=0;
    wire [11:0] put_row,output_row,first_panel,weight_row;
    wire [18:0] input_bytes,output_bytes;
    wire stream_ok,stream_commit;
    wire [11:0] row;
    wire [511:0] wdata,values=0;
    wire [127:0] events;
    wire [255:0] hidden;
    wire owned,owner,done,resident,reused,live,invalid,invalid_layout;
    wire launch,cancel,expired,finished,clear;
    wire [1:0] error;
    wire [3:0] fault;
    wire [12:0] flags,m;
    wire [8:0] k;
    wire [7:0] n;
    wire [6:0] h;
    wire [11:0] abase,wbase,bbase,ybase;
    wire [23:0] budget;
    bf_n75 dut(.*);

    // Independent byte intervals, wide products and inclusive last bytes.
    // Compare every legal register width, including offsets near 256 KiB.
    wire [22:0] a=abase*64,w=wbase*64,b=bbase*64,y=ybase*64;
    wire [22:0] kp=((k+63)/64)*64,hp=((h+7)/8)*8;
    wire [15:0] a_end,w_end,b_end,y_end;
    wire [22:0] last_a={1'b0,a_end,6'b0}-1;
    wire [22:0] last_w={1'b0,w_end,6'b0}-1;
    wire [22:0] last_b={1'b0,b_end,6'b0}-1;
    wire [22:0] last_y={1'b0,y_end,6'b0}-1;
    wire [22:0] size_a=m*kp;
    wire [22:0] size_w=h==0 ? n*kp : hp*kp+n*64;
    wire [22:0] size_b=((n+hp+15)/16)*64;
    wire [22:0] size_y=m*((n+15)/16)*64;
    wire clear_a=last_a<262144 && (last_a<w || last_w<a) && (last_a<y || last_y<a);
    wire clear_w=last_w<262144 && (last_w<y || last_y<w);
    wire clear_b=!flags[1] || (last_b<262144 && (last_b<a || last_a<b) &&
                     (last_b<w || last_w<b) && (last_b<y || last_y<b));
    wire fits=clear_a && clear_w && clear_b && last_y<262144;
    wire limits=m<=4096 && k<=256 && h<=64 && n<=128;
    wire valid_dims=m!=0 && k!=0 && n!=0 && hp+n<=128 && (h!=0 || flags[12:8]==0);
    wire fixed_job=flags[1] && !flags[2] && flags[12:8]==9 &&
                   k==64 && h==24 && n==10 && m<=2000 &&
                   a==2048 && w==0 && b==1792 && y==131072;
    // First prove the exact byte endpoints including all dimensions.
    // Then allow arbitrary nonempty intervals in the overlap check.
    wire nonempty=a_end>abase && w_end>wbase && b_end>bbase && y_end>ybase;
    assign endpoints_ok=!limits || !valid_dims || (nonempty &&
                    last_a+1==a+size_a && last_w+1==w+size_w &&
                    last_b+1==b+size_b && last_y+1==y+size_y);
    assign layout_ok=!limits || (valid_dims && !nonempty) ||
                     ((!invalid)==(valid_dims && (flags[0] ? fixed_job : fits)));

    wire [121:0] config_words={flags,m,k,n,h,abase,wbase,bbase,ybase,budget};
    wire attempt=cs && wr && (|lanes);
    wire accepted=attempt && !bad && !reset;
    wire command=accepted && regno==3;
    wire legal=!attempt || bad || (lanes==15 && (!owned || host==owner) &&
               (regno==3 || (owned && !busy && !done && regno>=6 && regno<=13)));
    wire safe_start=!launch || (owned && !busy && !done && !invalid && command &&
                          (payload==1 || (payload==32 && resident)));
    wire invariant=limits && budget!=0 && flags[12:8]<=30 && (!owner || owned) &&
                  (!busy || (owned && !done && !resident && clocks<=budget)) &&
                  (!resident || (owned && !busy && fault==0)) && (!done || owned) &&
                  (!fault || (done && !busy)) && (irq==(done && flags[3])) &&
                  (!live || (busy && clocks<budget && !cancel && !reset));
    reg check_hold,old_owner,check_done,check_launch,check_busy,check_stop,check_clear;
    reg [121:0] old_config;
    reg [31:0] next_clocks;
    reg [3:0] reason;
    always @(posedge clk)begin
        started<=1;
        old_owner<=owner;old_config<=config_words;
        check_hold<=!clear && (busy || launch || (done && !command));
        check_done<=done && !clear && !command;
        check_launch<=launch && !clear;
        check_clear<=clear;
        check_stop<=busy && !clear && (cancel || expired || (|error) || finished);
        check_busy<=busy && !clear && !cancel && !expired && !(|error) && !finished;
        next_clocks<=clocks+1;
        reason<=cancel ? 9 : expired ? 8 : {2'b0,error};
    end
    assign safe=!started || (invariant && legal && safe_start &&
        (!check_hold || (config_words==old_config && owner==old_owner)) &&
        (!check_done || done) && (!check_launch || (busy && clocks==0)) &&
        (!check_clear || (!busy && !done && !resident && clocks==0)) &&
        (!check_busy || (busy && clocks==next_clocks)) &&
        (!check_stop || (!busy && done && fault==reason && resident==(reason==0))));
    assign witnessed=started && done && irq && resident && reused;
endmodule
