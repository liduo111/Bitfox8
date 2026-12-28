// Four-state check of synchronous Z reads and adjacent bank addresses.
// Two coincident faces have different slopes. A third reaches the last
// bank of the last row. Repeating after CLEAR must ignore stale depths.
module depth;
    reg clk=0,reset=1,issue=0;
    always #1 clk=~clk;
    reg [3:0] op=0;
    reg [15:0] ink=0;
    reg [17:0] a=0,b=0,c=0;
    reg [7:0] z=0;
    reg [11:0] guards=0;
    reg depth_view=0;
    reg [15:0] reference_z;
    reg [31:0] dx=0,dy=0;
    wire ready,busy,fault,valid;
    wire [1:0] phase;
    wire [8:0] ox;
    wire [7:0] oy,mask,fg,killed;
    wire [127:0] words;
    bf_raster8 dut(clk,reset,issue,op,ink,a,b,c,ready,busy,fault,mask,phase,
        1'b1,valid,ox,oy,words,fg,z,dx,dy,1'b0,depth_view,killed,guards);
    integer seen=0,cycles=0,pass,n,x,y,got=0,expected=0;
    reg [15:0] color;
    always @(posedge clk)if(!reset)begin
        cycles=cycles+1;
        if(cycles>60000||fault)$fatal(1,"depth timeout or fault");
        if(phase==2 && (^killed===1'bx || ^mask===1'bx))$fatal(1,"unknown write enable");
        for(n=0;n<8;n=n+1)begin
            if(killed[n])got=got+1;
            if(valid)begin
                x=seen%320;y=seen/320;color=16'h2222;
                if(pass<2 && x>=3 && y>=7 && 14*(x-3)+27*(y-7)<=378)begin
                    if(pass==0 && 140-2*(x-3)+(y-7)>120)begin
                        color=16'hf800;
                        expected=expected+1;
                    end else color=pass==0?16'h07e0:16'h001f;
                end
                if(pass<2 && x>=313 && y>=190 && (x-313)+6*(y-190)<=6)begin
                    color=16'hffff;
                    expected=expected+1;
                end
                if(pass>=2 && x+2*y<=496)begin
                    reference_z=2560+128*(x+32)+64*(y+24);
                    color={reference_z[15:11],reference_z[15:10],reference_z[15:11]};
                end
                if(ox+n!==x || oy!==y || words[n*16+:16]!==color || fg[n]!==(color!=16'h2222))
                    $fatal(1,"pass %0d x=%0d y=%0d got %h expected %h",pass,x,y,words[n*16+:16],color);
                seen=seen+1;
            end
        end
    end
    task send(input [3:0] opcode,input [15:0] arg,input [7:0] base_z,
              input [31:0] dzdx,dzdy);
        begin
            while(!ready)@(negedge clk);
            op=opcode;ink=arg;z=base_z;dx=dzdx;dy=dzdy;
            issue=1;@(negedge clk);issue=0;
        end
    endtask
    initial begin
        repeat(3)@(negedge clk);reset=0;
        for(pass=0;pass<2;pass=pass+1)begin
            seen=0;
            send(1,16'h2222,0,0,0);
            a={9'd7,9'd3};b={9'd7,9'd30};c={9'd21,9'd3};
            if(pass==0)begin
                send(7,16'hf800,140,-512,256);
                send(7,16'h07e0,120,0,0);
            end else send(7,16'h001f,1,0,0);
            while(!ready)@(negedge clk);
            a={9'd190,9'd313};b={9'd190,9'd319};c={9'd191,9'd313};
            send(7,16'hffff,255,0,0);
            send(7,16'h1234,11,0,0);
            send(0,0,0,0,0);
            while(busy)@(negedge clk);
            if(seen!=61440)$fatal(1,"incomplete depth frame");
        end
        // (-32,-24), (544,-24), (-32,264) cross all four edges.
        // Both windings must preserve the original affine Z plane.
        depth_view=1;
        for(pass=2;pass<4;pass=pass+1)begin
            seen=0;
            send(1,16'h2222,0,0,0);
            while(!ready)@(negedge clk);
            a={9'd488,9'd480};
            b=pass==2?{9'd488,9'd32}:{9'd264,9'd480};
            c=pass==2?{9'd264,9'd480}:{9'd488,9'd32};
            guards=pass==2?12'h3df:12'hd3f;
            send(7,16'hf800,10,128,64);
            send(0,0,0,0,0);
            while(busy)@(negedge clk);
            if(seen!=61440)$fatal(1,"incomplete clipped frame");
        end
        if(got!=expected || !expected)$fatal(1,"Z rejects %0d expected %0d",got,expected);
        $display("PASS 245760 pixels, four-edge clipping, both windings, %0d Z rejects, slopes, equality, row prefetch, final bank and stale-depth clear",got);
        $finish;
    end
endmodule
