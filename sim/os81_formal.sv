// Black-box transition checks. The registers are observed through normal
// status reads. All command, grant and error inputs remain unconstrained.
module timeline_proof(
    input clk,reset,relaunch,cs,wr,host,
    input [2:0] index,input [3:0] lanes,input [31:0] payload,
    input n_busy,g_busy,flow_busy,n_start,
    input [11:0] origin,wrow,input [18:0] bytes,
    input publish,input [3:0] n_error,
    input read_req,write_accept,input [11:0] read_block,
    input [13:0] write_line,input [3:0] write_enable,
    output safe,boundary,transition,admission,forwarding,
    output stalled,escaped,naive
);
    wire [31:0] result;
    wire bad,armed,tracking,poison,hold_read,notify;
    wire [12:0] published;
    bf_rt81 dut(.*);

    // Reconstruct the consumer's exact byte range and doorbell address
    // independently from the full descriptor or configuration write.
    wire valid= !host && !n_busy && !g_busy && !flow_busy && index==0 && lanes==15 &&
        (payload==0 || (!armed && payload<262144 && payload%16==1));
    assign admission=bad==(wr && !valid);
    wire cancel=reset || relaunch || (cs && wr && valid);
    wire begin_job=armed && !tracking && n_start;
    wire [20:0] end_byte=origin*64+bytes;
    wire [13:0] lines=(end_byte+63)>>6;
    wire [12:0] bound=result[18:6];
    wire [13:0] door=result[17:4];
    reg check_limit,check_door,saw_limit,saw_door;
    reg [12:0] expected_limit;
    reg [13:0] expected_door;
    reg past,cleared,armed_next,active_next,poison_next,signal_next;
    reg [12:0] cursor_next;
    wire [12:0] candidate={1'b0,wrow}+13'd1;
    wire within_row=wrow>=published && {1'b0,wrow}<bound;
    wire malformed=bytes==0 || end_byte>262144;
    always @(posedge clk)begin
        past<=1;
        cleared<=cancel;
        check_limit<=cancel || begin_job || index==6;
        check_door<=cancel || index==7;
        saw_limit<=index==6 || cancel || begin_job || !tracking;
        saw_door<=index==7 || cancel || !tracking;
        expected_limit<=cancel ? 0 : begin_job ? lines[12:0] : bound;
        expected_door<=cancel ? (cs && wr && valid ? payload[17:4] : 0) : door;
        armed_next<=cancel ? (!reset && !relaunch && payload!=0) : armed;
        active_next<=!cancel && (begin_job || tracking);
        cursor_next<=cancel ? 0 : begin_job ? origin :
            tracking && !poison && publish && within_row ? candidate : published;
        poison_next<=!cancel && (poison || (begin_job && malformed) ||
            (tracking && ((n_error!=0) || (!n_busy && published!=bound) || (publish && !within_row))));
        signal_next<=!cancel && tracking && !poison && write_accept &&
            write_line==door && write_enable==15;
    end
    wire [18:0] address={1'b0,read_block,6'd0};
    wire future=address>={published,6'd0} && address<{bound,6'd0};
    // index only controls the read mux on a read. Prove the bounds
    // through the actual status aperture, without hierarchical probes.
    assign safe=(!tracking || armed) && (!poison || tracking) &&
        (index!=6 || (result[31:19]==0 && result[5:0]==0)) &&
        (index!=7 || (result[31:18]==0 && result[3:0]==0)) &&
        (!past || !check_limit || index!=6 || expected_limit==bound) &&
        (!past || !check_door || index!=7 || expected_door==door);
    assign boundary=(index!=6 || hold_read==(read_req && tracking && future)) &&
        (!hold_read || (tracking && read_req && read_block>=published));
    assign transition=!past || (armed==armed_next && tracking==active_next &&
        (!saw_limit || (published==cursor_next && poison==poison_next)) &&
        (!saw_door || notify==signal_next) &&
        (!cleared || (!tracking && !poison && !notify && published==0)));
    assign forwarding=safe && boundary && admission && transition;
    assign stalled=hold_read && !poison && published==read_block;
    assign escaped=tracking && !poison && published>read_block && read_req && !hold_read && notify;
    // Intentionally false. A frontier is an exclusive end, not a row
    // index. A read of exactly that row can still need to wait.
    assign naive=!(tracking && !poison && read_req && published==read_block && hold_read);
endmodule
