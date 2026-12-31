// One independent V6.9 transfer queue. Four credits cover pending,
// executing AND unconsumed completions. Snapshot all fields on SUBMIT.
// Rows start on 16-byte lines. A short final beat uses byte enables.
`include "bf_map.vh"
module bf_xdma #(parameter integer LOCAL_ACCESS=0)(
    input wire clk,reset,relaunch,
    input wire pair_push,input wire [15:0] pair_command,output wire pair_ready,
    input wire cs,wr,host,input wire [5:0] regno,input wire [31:0] payload,
    input wire [3:0] lanes,output reg [31:0] result,output reg bad,
    output wire busy,irq,
    output wire read_req,write_req,output wire [13:0] read_line,write_line,
    output reg read_local,write_local,output wire [15:0] write_be,
    input wire read_grant,write_grant,input wire [127:0] read_data,
    output wire [127:0] write_data
);
    reg [31:0] src,dst,width_bytes,rows,src_pitch,dst_pitch,pattern;
    reg owned,owner,dirty,running;
    reg [2:0] credits;
    wire [2:0] queued,done;
    wire [255:0] desc;
    wire [159:0] completion;
    wire full=credits==4;
    wire available=done!=0;
    assign busy=running || queued!=0;
    assign irq=available && completion[1];
    wire flush=reset || (relaunch && owned && !owner);
    wire action=cs && wr && |lanes && !bad && !flush;
    // A paired submission reserves both idle engines on the same edge.
    // Geometry checks and completions still belong to each descriptor.
    assign pair_ready=owned && owner==host && dirty && !full && !busy && !flush;
    wire push=(action && regno==7) || (pair_push && pair_ready);
    wire [31:0] command=pair_push ?
        {2'd0,pair_command[15:2],14'd0,pair_command[1:0]} : payload;
    wire retire=action && regno==14 && payload==1;
    wire abandon=action && regno==14 && payload==2;
    wire launch=!running && queued!=0;
    // The owner can stage the next descriptor while this engine runs.
    // An accepted final POP returns a clean channel to the free pool.
    always @* begin
        result=0;bad=0;
        if(wr)begin
            if(|lanes)begin
                if(lanes!=15 || (owned && owner!=host))bad=1;
                else case(regno)
                    0,1,2,3,4,5,6:bad=0;
                    7:bad=full || |payload[15:2];
                    14:bad=payload==1 ? !available : payload!=2;
                    default:bad=1;
                endcase
            end
        end else case(regno)
            0:result=src;
            1:result=dst;
            2:result=width_bytes;
            3:result=rows;
            4:result=src_pitch;
            5:result=dst_pitch;
            6:result=pattern;
            8:result={17'd0,running,owner,owned,dirty,done,1'b0,credits,irq,full,available,busy};
            9:result=available ? completion[31:0] : 0;
            10:result=available ? completion[63:32] : 0;
            11:result=available ? completion[95:64] : 0;
            12:result=available ? completion[127:96] : 0;
            13:result=available ? completion[159:128] : 0;
            default:bad=1;
        endcase
    end
    wire release_owner=(retire && credits==1 && !dirty) || (abandon && credits==0);
    always @(posedge clk)begin
        if(flush || release_owner || abandon)begin
            src<=0;dst<=0;width_bytes<=0;rows<=1;src_pitch<=0;dst_pitch<=0;
            pattern<=0;dirty<=0;
        end else if(push)dirty<=0;
        else if(action && regno<=7)begin
            dirty<=!push;
            case(regno)
                0:src<=payload;
                1:dst<=payload;
                2:width_bytes<=payload;
                3:rows<=payload;
                4:src_pitch<=payload;
                5:dst_pitch<=payload;
                6:pattern<=payload;
                default:;
            endcase
        end
        if(flush || release_owner)begin owned<=0;owner<=0;end
        else if(action && regno<=7)begin owned<=1;owner<=host;end
        if(flush)credits<=0;
        else if(push!=retire)credits<=push ? credits+3'd1 : credits-3'd1;
    end
    bf_fifo4 #(.WIDTH(256)) commands(
        .clk(clk),.reset(flush),.push(push),.pop(launch),
        .din({command,pattern,dst_pitch,src_pitch,rows,width_bytes,dst,src}),
        .front(desc),.level(queued)
    );

    // Validate BEFORE generating any request. Cap each pitch before the
    // extent multiply to keep even malformed high bits from wrapping.
    wire [31:0] from=desc[31:0],to=desc[63:32],size=desc[95:64],height=desc[127:96];
    wire [31:0] step_r=desc[159:128],step_w=desc[191:160],control=desc[255:224];
    wire fill=control[0];
    wire can_local=LOCAL_ACCESS!=0 && !owner;
    wire local_src=from<16384 && can_local;
    wire local_dst=to<16384 && can_local;
    wire shared_src=(from & `BF_XMASK)==`BF_XRAM;
    wire shared_dst=(to & `BF_XMASK)==`BF_XRAM;
    wire [11:0] skip=height[11:0]-12'd1;
    wire [31:0] r_end={14'd0,from[17:0]}+size+skip*step_r[17:0];
    wire [31:0] w_end={14'd0,to[17:0]}+size+skip*step_w[17:0];
    wire bad_shape=size==0 || size>262144 || height==0 || height>4096;
    wire bad_pitch=height!=1 && (step_w<size || step_w>=262144 || |step_w[3:0] ||
                         (!fill && (step_r<size || step_r>=262144 || |step_r[3:0])));
    wire bad_addr=(!local_dst && !shared_dst) || |to[3:0] ||
                    (!fill && ((!local_src && !shared_src) || |from[3:0] || (local_src && local_dst)));
    wire bad_end=w_end>(local_dst ? 16384 : 262144) ||
                 (!fill && r_end>(local_src ? 16384 : 262144));
    // Deliberately conservative for interleaved rows. Use separate tiles.
    wire overlap=!fill && shared_src && shared_dst &&
                 r_end>{14'd0,to[17:0]} && w_end>{14'd0,from[17:0]};
    wire [3:0] error=bad_shape ? 1 : bad_addr ? 2 : bad_pitch ? 3 : bad_end ? 4 : overlap ? 5 : 0;
    wire rejected=launch && error!=0;
    wire [31:0] meta={control[31:16],8'd0,error,local_src && !fill,local_dst,control[1:0]};

    reg [31:0] token,fill_word;
    reg [13:0] rbase,wbase,ra,wa,rstep,wstep;
    reg [18:0] length,read_left,write_left;
    reg [12:0] rrows,wrows;
    reg [31:0] moved,clocks,read_wait,write_wait;
    reg returning;
    wire [127:0] buffered;
    wire [2:0] count;
    wire painting=token[0];
    wire can_issue=count+{2'd0,returning}<4;
    assign read_req=!reset && running && !painting && rrows!=0 && can_issue;
    assign write_req=!reset && running && (painting || count!=0);
    assign read_line=ra;
    assign write_line=wa;
    assign write_be=write_left>=16 ? 16'hffff : (16'd1<<write_left[3:0])-16'd1;
    assign write_data=painting ? {4{fill_word}} : buffered;
    wire take_r=read_req && read_grant;
    wire take_w=write_req && write_grant;
    wire last=take_w && write_left<=16 && wrows==1;
    wire [31:0] total=moved+(write_left>=16 ? 32'd16 : {13'd0,write_left});
    bf_fifo4 payloads(
        .clk(clk),.reset(flush || launch),.push(returning),.pop(take_w && !painting),
        .din(read_data),.front(buffered),.level(count)
    );
    bf_fifo4 #(.WIDTH(160)) results(
        .clk(clk),.reset(flush),.push(last || rejected),.pop(retire),
        .din(rejected ? {64'd0,32'd1,32'd0,meta} :
                        {write_wait,read_wait,clocks+32'd1,total,token}),
        .front(completion),.level(done)
    );
    always @(posedge clk)begin
        if(flush)begin
            running<=0;returning<=0;read_local<=0;write_local<=0;
            read_wait<=0;write_wait<=0;clocks<=0;moved<=0;
        end else if(launch)begin
            running<=error==0;returning<=0;token<=meta;fill_word<=desc[223:192];
            read_local<=local_src && !fill;write_local<=local_dst;
            length<=size[18:0];read_left<=size[18:0];write_left<=size[18:0];
            ra<=from[17:4];rbase<=from[17:4];wa<=to[17:4];wbase<=to[17:4];
            rstep<=step_r[17:4];wstep<=step_w[17:4];
            rrows<=height[12:0];wrows<=height[12:0];
            read_wait<=0;write_wait<=0;clocks<=0;moved<=0;
        end else if(running)begin
            clocks<=clocks+1;
            returning<=take_r;
            if(read_req && !read_grant)read_wait<=read_wait+1;
            if(write_req && !write_grant)write_wait<=write_wait+1;
            if(take_r)begin
                if(read_left<=16)begin
                    read_left<=length;ra<=rbase+rstep;rbase<=rbase+rstep;rrows<=rrows-1'b1;
                end else begin read_left<=read_left-19'd16;ra<=ra+1'b1;end
            end
            if(take_w)begin
                moved<=total;
                if(write_left<=16)begin
                    write_left<=length;wa<=wbase+wstep;wbase<=wbase+wstep;wrows<=wrows-1'b1;
                end else begin write_left<=write_left-19'd16;wa<=wa+1'b1;end
                if(last)running<=0;
            end
        end
    end
endmodule
