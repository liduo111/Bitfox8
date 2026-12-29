// G7 wavefront scheduler, register scoreboard and execution pipelines.
// Four resident 64-thread waves share an issue slot. A read or multiply
// sleeps only its issuing wave. Retiring the final wave drains all stores.
`include "g7_isa.vh"
module bf_g7_core(
    input wire clk,launch,live,
    input wire [2:0] waves,input wire [8:0] length,input wire [31:0] clocks,
    output wire [7:0] fetch,input wire [31:0] code,
    output wire [2:0] arg_addr,input wire [31:0] arg_data,
    output wire [1:0] request,read_op,output wire [31:0] word_addr,
    output wire [15:0] enables,output wire [31:0] operand,output wire [127:0] store_data,
    input wire [1:0] grant,input wire reply,input wire [127:0] line,
    output wire finished,output wire [3:0] exception,output wire [1:0] wave,
    output wire [127:0] event_bus,output wire [2047:0] wb_data,
    output wire [511:0] packed_bytes,output wire vector_we,pack_we,
    output wire [31:0] pc_set,output wire [3:0] eligible,
    output wire issued,mac_beat,vector_op,store_active,bar_release,
    output wire fp_feed,fp_wb,mixed_beat,
    output wire [7:0] issue_op
);
    reg [3:0] active,blocked,rotation;
    reg [8:0] pc[0:3];
    wire reading,writing,finish_read,scalar_result,vector_result,loading,loading_b;
    wire [3:0] fill_lo,fill_hi;
    wire [1:0] reader;
    wire [3:0] target;
    reg unpacking;
    reg [3:0] pending,queued_mm,fp_pending;
    wire fp_active=|fp_pending;
    wire fp_occupied,fp_tile_read,fp_computing,fp_last_beat;
    wire [4:0] fp_tile_index;
    wire [3:0] fp_group_a,fp_group_b;
    assign mixed_beat=fp_computing && fp_feed;
    wire [5:0] fp_dest;
    wire [2047:0] fp_a,fp_b,fp_data;
    reg [5:0] math_reg,mul_reg,add_reg;
    reg [5:0] remaining;
    reg [3:0] a_group,b_group;
    wire math_busy=|pending;
    wire dot_wb;
    wire [3:0] waiting_ld=reading ? 4'b1<<reader : 4'b0;
    assign eligible=active & ~(blocked | waiting_ld | pending | fp_pending);
    // When both operand ports become free, favor waves that have
    // already decoded an MM. The other issue slots remain available
    // to address arithmetic, stores, independent vector work and fences.
    wire [3:0] want_mm=eligible & queued_mm;
    wire [3:0] candidates=remaining==0 && !reading && |want_mm ? want_mm : eligible;
    wire [3:0] priority_set=|(candidates & rotation) ? candidates & rotation : candidates;
    assign wave=priority_set[0] ? 0 : priority_set[1] ? 1 : priority_set[2] ? 2 : 3;
    wire [3:0] bitwave=4'b1<<wave;
    wire [8:0] selected_pc=pc[wave];
    assign fetch=selected_pc[7:0];
    assign pc_set={pc[3][7:0],pc[2][7:0],pc[1][7:0],pc[0][7:0]};
    wire [7:0] op=code[31:24];
    assign issue_op=op;
    wire [3:0] id=code[23:20],ia=code[19:16],ib=code[15:12];
    wire [11:0] imm=code[11:0];
    assign arg_addr=imm[2:0];
    wire [5:0] ra={wave,ia},rb={wave,ib},rd={wave,id};

    // One physical write port per register file. A returning coalesced
    // load, a matrix result, or a tile unpack reserves its own edge.
    reg [31:0] sr[0:63];
    reg [63:0] flags[0:3];
    wire [15:0] svalid[0:3],vvalid[0:3];
    wire [3:0] pvalid;
    wire [15:0] sm=svalid[wave],vm=vvalid[wave];
    wire [31:0] a=|(sm & (16'd1<<ia)) ? sr[ra] : 0;
    wire [31:0] b=|(sm & (16'd1<<ib)) ? sr[rb] : 0;
    wire [31:0] d=|(sm & (16'd1<<id)) ? sr[rd] : 0;
    wire [63:0] pred=|(pvalid & bitwave) ? flags[wave] : 64'd0;
    wire [63:0] condition;
    wire mixed=op>=`G7_HMM && op<=`G7_BMMA;
    wire narrow=op==`G7_VPKH || op==`G7_VPKB;
    wire expand=op>=`G7_VLOH && op<=`G7_VHIB;
    wire fp_op=(op>=`G7_VFADD && op<=`G7_VFTOI) || narrow || expand || mixed;
    wire fp_start=issued && fp_op;
    wire scalar_op=op>=`G7_LI && op<=`G7_ANY;
    wire alu_op=(op>=`G7_VID && op<=`G7_VSEL) ||
                op==`G7_VANDI || op==`G7_VXORI || op==`G7_VRELU;
    wire predicate_op=op>=`G7_PEQ && op<=`G7_PLE;
    wire atomic=op==`G7_ATADD || op==`G7_SWAP;
    wire load_vec=op==`G7_VLD || op==`G7_VLD8;
    wire store_vec=op==`G7_STV || op==`G7_STP;
    wire fill=op==`G7_LDA || op==`G7_LDB;
    wire row_view=op==`G7_ROA || op==`G7_ROB;
    wire read_b=op==`G7_RDB || op==`G7_ROB;
    wire unpack=op==`G7_RDA || op==`G7_ROA || read_b;
    wire insert=op==`G7_PACKA || op==`G7_PACKB;
    wire mm=op==`G7_MM || op==`G7_MMA;
    wire dot=mm || op==`G7_VDOT;
    wire need_read=op==`G7_LD || atomic || load_vec || fill;
    wire need_store=op==`G7_ST || store_vec;
    wire tile_op=fill || insert || unpack || mm || mixed;
    wire reserved=(fp_wb && !fp_op) || (finish_read && !loading) || (dot_wb && op!=`G7_MM) || unpacking;
    wire try_wave=live && |eligible && !reserved;
    // Independent read and write ports in tile RAM enable a wave to
    // bring in the next panel during another wave's dot. Reserve every
    // group of the incoming rectangle until its last beat returns.
    wire [3:0] selected_group=(mm || mixed) && loading_b ? b[3:0] : a[3:0];
    wire collision=selected_group>=fill_lo && selected_group<=fill_hi;
    wire hits_fill=((mm || mixed) && collision) || (unpack && (loading_b==read_b) && collision) ||
                   (insert && (loading_b==(op==`G7_PACKB)));
    wire [3:0] in_use=op==`G7_LDA ? a_group : b_group;
    wire [7:0] last_row=b[7:0]-8'd1;
    wire overlap_fill=fill && (remaining==0 || in_use<d[3:0] ||
                      {1'b0,in_use}>={1'b0,d[3:0]}+last_row[7:3]+5'd1);
    // Stores use captured operands. FENCE waits for visibility at SRAM.
    // One architectural vector write port. Returning FP beats cannot
    // collide with a previous read, integer dot or tile extraction.
    // A transfer may overlap a mixed matrix multiply only if it targets
    // different operand groups. Arithmetic and stores remain independent.
    wire [3:0] fp_group=op==`G7_LDA ? fp_group_a : fp_group_b;
    wire fp_hit=fp_computing && fp_group>=d[3:0] &&
                {1'b0,fp_group}<{1'b0,d[3:0]}+last_row[7:3]+5'd1;
    wire fp_conflict=(fp_op && ((fp_occupied && !(mixed && fp_last_beat)) || (reading && (!loading || !mixed || hits_fill)) ||
                               math_busy || unpacking)) ||
                     (fp_active && ((need_read && (!fill || fp_hit)) || unpack || dot || insert));
    wire structural=fp_conflict || (reading && (need_read || ((tile_op || dot) && (!loading || hits_fill)))) ||
                    (math_busy && (need_read || tile_op || dot) && !overlap_fill && !(op==`G7_MM && remaining==0)) ||
                    (need_store && writing) || (op==`G7_FENCE && (reading || writing));

    wire [4:0] ca,cb;
    wire [3:0] ha,hb;
    wire [4:0] width8=imm[7:3];
    wire [12:0] parts=b[7:0]*width8;
    wire [31:0] pitch=b==0 ? 32'd32 : b;
    wire [31:0] span=fill ? {16'd0,parts,3'd0} : store_vec ? (pitch<<3)-pitch+32 :
                     op==`G7_VLD ? 32'd256 : op==`G7_VLD8 ? 32'd32 : 32'd4;
    wire [4:0] available=read_b || op==`G7_PACKB ? cb : ca;
    wire [3:0] num_rows=read_b || op==`G7_PACKB ? hb : ha;
    wire shift_op=(op>=`G7_SHL && op<=`G7_SAR) || (op>=`G7_VSHL && op<=`G7_VSAR);
    reg [3:0] error;
    always @* begin
        error=0;
        if(selected_pc>=length)error=1;
        else if(!(op<=`G7_NOP || fp_op || scalar_op || alu_op || predicate_op ||
                  need_read || need_store || insert || unpack || dot))error=2;
        else if((row_view && (id==0 || ib!=0 || imm!=0)) ||
                (fp_op && (id==0 || (!mixed && imm!=0) ||
                     ((op==`G7_VITOF || op==`G7_VFTOI || expand) && ib!=0))) ||
                (shift_op && imm>=32) || (op==`G7_ARG && imm>=8) ||
                (op==`G7_VSHX && !(imm==1 || imm==2 || imm==4 || imm==8 || imm==16 || imm==32)) ||
                (op>=`G7_JMP && op<=`G7_BGE && imm>=256))error=3;
        else if(op==`G7_TRAP)error=7;
        else if(need_read || need_store)begin
            if(|a[1:0] || ((fill || load_vec || store_vec) && |a[3:2]) ||
               (store_vec && |b[3:0]))error=4;
            else if(fill && (imm==0 || imm>128 || |imm[2:0] || b==0 || b>128 ||
                    d>=16 || (d<<3)+b>128 || parts[0]))error=6;
            else if(a>=262144 || (store_vec && (pitch<32 || pitch>=262144)) ||
                    a+span>262144)error=5;
        end else if(mm && (a>=16 || b>=16 || imm==0 || |imm[1:0] ||
                    imm>{4'd0,ca,3'd0} || imm>{4'd0,cb,3'd0}))error=6;
        else if(mixed && (a>=16 || b>=16 || imm==0 || imm>64 ||
                imm>{5'd0,ca,2'd0} || imm>{5'd0,cb,2'd0}))error=6;
        else if(unpack && (a>=16 || imm>15 || imm>={7'd0,available}))error=6;
        else if(insert && (a>=16 || imm>15 || (imm!=0 &&
                (imm!={7'd0,available} || num_rows!=8))))error=6;
    end
    assign exception=try_wave && !structural ? error : 0;
    assign issued=try_wave && !structural && error==0;
    assign vector_op=issued && (fp_op || alu_op || predicate_op || dot || insert || unpack);
    assign store_active=writing;
    wire branch=op==`G7_JMP || (op==`G7_BZ && a==0) || (op==`G7_BNZ && a!=0) ||
                (op==`G7_BLT && $signed(a)<$signed(b)) || (op==`G7_BGE && $signed(a)>=$signed(b));
    wire empty=!fp_active && !reading && !writing && !math_busy && !unpacking;
    assign finished=live && active==0 && empty;
    assign bar_release=live && active!=0 && blocked==active && empty;
    always @(posedge clk)begin
        if(launch)begin
            active<=waves==1 ? 4'h1 : waves==2 ? 4'h3 : waves==3 ? 4'h7 : 4'hf;
            blocked<=0;rotation<=15;
        end else if(live)begin
            if(try_wave)rotation<=~(bitwave | (bitwave-1'b1));
            if(issued && op==`G7_END)active<=active & ~bitwave;
            if(bar_release)blocked<=0;
            else if(issued && op==`G7_BAR)blocked<=blocked | bitwave;
        end
    end
    reg [31:0] alu;
    always @* begin
        case(op)
            `G7_LI:alu={12'd0,code[19:0]};
            `G7_ADDI:alu=a+{{20{imm[11]}},imm};
            `G7_ADD:alu=a+b;
            `G7_SUB:alu=a-b;
            `G7_MUL:alu=a*b;
            `G7_AND:alu=a&b;
            `G7_OR:alu=a|b;
            `G7_XOR:alu=a^b;
            `G7_SHL:alu=a<<imm[4:0];
            `G7_SHR:alu=a>>imm[4:0];
            `G7_SAR:alu=$signed(a)>>>imm[4:0];
            `G7_ARG:alu=arg_data;
            `G7_WID:alu={30'd0,wave};
            `G7_NWAVE:alu={29'd0,waves};
            `G7_CLOCK:alu=clocks;
            `G7_ANY:alu={31'd0,|pred};
            default:alu=0;
        endcase
    end
    wire [31:0] scalar_load;
    wire [2047:0] vector_load,snapshot;
    wire [5:0] load_reg={reader,target};
    wire [5:0] sw=scalar_result ? load_reg : rd;
    wire [5:0] vw=fp_wb ? fp_dest : vector_result ? load_reg : dot_wb ? add_reg : unpacking ? math_reg : rd;
    wire scalar_we=live && sw[3:0]!=0 && (scalar_result || (issued && scalar_op));
    assign vector_we=live && vw[3:0]!=0 &&
                     (fp_wb || vector_result || dot_wb || unpacking || (issued && alu_op));
    assign pack_we=issued && insert;
    always @(posedge clk)begin
        if(scalar_we)sr[sw]<=scalar_result ? scalar_load : alu;
        if(issued && predicate_op)flags[wave]<=condition;
    end
    genvar w;
    generate for(w=0;w<4;w=w+1)begin: scoreboard
        reg [15:0] vs,ss;
        reg pv;
        assign svalid[w]=ss;
        assign vvalid[w]=vs;
        assign pvalid[w]=pv;
        always @(posedge clk)begin
            if(launch)begin
                vs<=0;ss<=0;pv<=0;pc[w]<=0;
            end else begin
                if(scalar_we && sw[5:4]==w)ss<=ss | (16'd1<<sw[3:0]);
                if(vector_we && vw[5:4]==w)vs<=vs | (16'd1<<vw[3:0]);
                if(issued && wave==w)begin
                    if(predicate_op)pv<=1;
                    pc[w]<=branch ? {1'd0,imm[7:0]} : selected_pc+1'b1;
                end
            end
        end
    end endgenerate

    wire fill_a,fill_b,seal;
    wire [3:0] part0,part1;
    wire [6:0] row0,row1;
    wire [4:0] row_width;
    bf_g7_lsu streams(
        .clk(clk),.start(launch),.live(live),.issue_read(issued && need_read),
        .issue_store(issued && need_store),.op(op),.wave(wave),.dest(id),
        .a(a),.b(b),.d(d),.width8(width8),.lines(parts[11:1]),
        .predicate(pred),.vector_data(snapshot),.reading(reading),.writing(writing),
        .loading(loading),.loading_b(loading_b),.fill_lo(fill_lo),.fill_hi(fill_hi),
        .reader(reader),.target(target),.finish_read(finish_read),
        .scalar_result(scalar_result),.vector_result(vector_result),
        .scalar(scalar_load),.vector_out(vector_load),
        .fill_a(fill_a),.fill_b(fill_b),.seal(seal),.row_width(row_width),
        .row0(row0),.row1(row1),.part0(part0),.part1(part1),
        .request(request),.read_op(read_op),.word_addr(word_addr),.enables(enables),
        .operand(operand),.store_data(store_data),.grant(grant),.reply(reply),.line(line)
    );

    // The register to receive a dot remains reserved until its last sum.
    // Both VDOT and MM use the exact same multiply / reduce / add pipe.
    reg [4:0] cursor;
    reg from_b,fetch_valid,fetch_last,mul_valid,mul_last,add_valid,add_last;
    reg fetch_zero,mul_zero,add_zero;
    wire new_dot=issued && dot;
    wire first=issued && mm;
    wire tile_read=first || remaining!=0;
    wire vector_dot=issued && op==`G7_VDOT;
    wire feed=fetch_valid || vector_dot;
    assign dot_wb=add_valid && add_last;
    assign mac_beat=live && feed;
    always @(posedge clk)begin
        if(launch || !live)begin
            pending<=0;queued_mm<=0;unpacking<=0;remaining<=0;
            fetch_valid<=0;mul_valid<=0;add_valid<=0;
        end else begin
            if(issued && (dot || unpack))math_reg<=rd;
            // Different tags may enter and leave on the same edge.
            // An accumulator-dependent MMA/VDOT waits for a clear pipe.
            pending<=(pending & ~(dot_wb ? 4'b1<<add_reg[5:4] : 4'd0)) |
                     (new_dot ? bitwave : 4'd0);
            if(issued)queued_mm<=queued_mm & ~bitwave;
            else if(try_wave && op==`G7_MM && structural)queued_mm<=queued_mm | bitwave;
            unpacking<=issued && unpack;
            if(issued && unpack)from_b<=read_b;
            if(first)begin
                remaining<=imm[7:2]-1'b1;cursor<=1;
                a_group<=a[3:0];b_group<=b[3:0];
            end else if(remaining!=0)begin
                remaining<=remaining-1'b1;cursor<=cursor+1'b1;
            end
            fetch_valid<=tile_read;
            fetch_last<=first ? imm==4 : remaining==1;
            fetch_zero<=first && op==`G7_MM;
            mul_zero<=fetch_valid && fetch_zero;add_zero<=mul_zero;
            mul_reg<=vector_dot ? rd : math_reg;add_reg<=mul_reg;
            mul_valid<=feed;mul_last<=vector_dot || fetch_last;
            add_valid<=mul_valid;add_last<=mul_last;
        end
    end
    wire [4:0] k=fp_tile_read ? fp_tile_index : remaining!=0 ? cursor : mm ? 5'd0 : {imm[3:0],1'b0};
    wire [255:0] left,right;
    wire [511:0] block_a,block_b;
    bf_g7_tile sa(
        .clk(clk),.start(launch),.fill(fill_a),.seal(seal),.line(line),.width8(row_width),
        .row0(row0),.row1(row1),.part0(part0),.part1(part1),
        .insert(pack_we && op==`G7_PACKA),.packed_bytes(packed_bytes),
        .read(live && (tile_read || fp_tile_read || (issued && unpack && !read_b))),.row_view(row_view),
        .group(fp_computing && !fp_last_beat ? fp_group_a : remaining!=0 ? a_group : a[3:0]),.word_index(k),
        .columns8(ca),.height(ha),.column(left),.block8(block_a)
    );
    bf_g7_tile sb(
        .clk(clk),.start(launch),.fill(fill_b),.seal(seal),.line(line),.width8(row_width),
        .row0(row0),.row1(row1),.part0(part0),.part1(part1),
        .insert(pack_we && op==`G7_PACKB),.packed_bytes(packed_bytes),
        .read(live && (tile_read || fp_tile_read || (issued && read_b))),.row_view(row_view),
        .group(fp_computing && !fp_last_beat ? fp_group_b : remaining!=0 ? b_group : (mm || mixed) ? b[3:0] : a[3:0]),.word_index(k),
        .columns8(cb),.height(hb),.column(right),.block8(block_b)
    );
    always @(posedge clk)begin
        if(launch || !live)fp_pending<=0;
        else fp_pending<=(fp_pending & ~(fp_wb ? 4'b1<<fp_dest[5:4] : 4'd0)) |
                         (fp_start ? bitwave : 4'd0);
    end
    bf_g7_fp floating(
        .clk(clk),.live(live),.launch(launch),.start(fp_start),.op(op),.rd(rd),
        .matrix(mixed),.width(imm[6:0]),.left(left),.right(right),.group_a(a[3:0]),.group_b(b[3:0]),
        .held_a(fp_group_a),.held_b(fp_group_b),.tile_read(fp_tile_read),.tile_index(fp_tile_index),
        .computing(fp_computing),.va(fp_a),.vb(fp_b),.vc(snapshot),.occupied(fp_occupied),.last_beat(fp_last_beat),.feed(fp_feed),
        .retire(fp_wb),.dest(fp_dest),.data(fp_data)
    );
    bf_g7_lanes lanes(
        .clk(clk),.rd_a(ra),.rd_b(rb),.rd_d(rd),.wr_addr(vw),
        .use_a(|(vm & (16'd1<<ia))),.use_b(|(vm & (16'd1<<ib))),
        .use_d(|(vm & (16'd1<<id))),.write(vector_we),
        .op(op),.imm(imm),.scalar(a),.predicate(pred),.compare(condition),
        .seed(new_dot && op!=`G7_MM),.feed(mac_beat),.reduce(live && mul_valid),
        .accumulate(live && add_valid),.replace_sum(add_zero),
        .tile(fetch_valid),.write_dot(dot_wb),.write_load(vector_result),.write_unpack(unpacking),
        .left(left),.right(right),.load_data(vector_load),.unpack_data(from_b ? block_b : block_a),
        .operand_a(fp_a),.operand_b(fp_b),.fp_write(fp_wb),.fp_data(fp_data),
        .destination(snapshot),.write_data(wb_data),.packed_bytes(packed_bytes)
    );
    // Passive observation. Flags and the data write describe the current
    // edge, including tail cycles on which no instruction is issued.
    // VDOT feeds its operands on the issue edge. Tile reads feed the
    // pipeline one edge later and retain the previous issue's tag.
    wire [1:0] beat_wave=vector_dot ? wave : math_reg[5:4];
    assign event_bus={active,blocked,eligible,beat_wave,vw,fetch,exception,
                      1'b0,mixed_beat,fp_wb,fp_feed,wave,imm[3:0],read_op,op,bar_release,pack_we,vector_we,structural,
                      writing,reading,grant,math_busy,mac_beat,issued,live,
                      code,clocks};
endmodule
