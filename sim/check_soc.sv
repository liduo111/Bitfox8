`timescale 1ns/1ps
module check_soc;
 reg clk,reset,step,auto_mode;
 reg [1:0] cart,keys;
 reg [7:0] host_addr;
 wire [7:0] host_data,pc,a,x,addr,din,dout;
 wire [15:0] insn;
 wire z,c,we,show,halt,ready,commit;
 bf_soc dut(.*);
 task tick;begin #4; clk=1; #5; clk=0; #1; end endtask
 integer fp,n,frames,k,idx;
 reg [75:0] v;
 reg [7:0] mirror[0:255];
 initial begin
  clk=0;reset=1;step=0;keys=0;auto_mode=1;host_addr=0;
  for(idx=0;idx<3;idx=idx+1) begin
    cart=idx;reset=1;tick;reset=0;
    for(k=0;k<256;k=k+1) begin if(commit || show || we) $fatal(1,"boot activity");tick;mirror[k]=0;end
    if(ready!==1) $fatal(1,"boot failure");
    n=0;frames=0;fp=$fopen($sformatf("../generated/check%0d.txt",idx),"r");
    if(!fp) $fatal(1,"missing test data");
    while($fscanf(fp,"%h",v)==1) begin
      {auto_mode,keys}=v[74:72];step=1;#1;
      if(commit!==1||{pc,a,x,2'b00,c,z,insn,addr,din,dout,2'b00,we,show}!==v[71:0]) begin
        $display("observed=%h expected=%h",{pc,a,x,2'b00,c,z,insn,addr,din,dout,2'b00,we,show},v[71:0]);
        $fatal(1,"cart %0d tick %0d",idx,n);
      end
      if(we)mirror[addr]=dout;
      if(show)frames=frames+1;
      tick;n=n+1;
      if(v[0]) begin
        step=0;
        for(k=0;k<256;k=k+1)begin
          host_addr=k;#1;
          if(host_data!==mirror[k]||commit||we||show)$fatal(1,"read or hold failure");
        end
        tick;
      end
    end
    $fclose(fp);
    if(frames!=300)$fatal(1,"wrong frame count");
    $display("V2 PASS cart=%0d cycles=%0d frames=%0d ram_reads=%0d",idx,n,frames,frames*256);
  end
  $finish;
 end
endmodule
