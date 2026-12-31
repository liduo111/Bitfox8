"""Replay complete Q8 transactions in four-state RTL, comparing every qualified pin."""
import argparse
import json
from m76_grid import ROOT, GEN, RTL, SOURCES, run
from q8_area import CLUSTER


def replay(wide,harts=4):
    GEN.mkdir(exist_ok=True)
    run('node','sim/q8-pins.cjs',str(wide),str(harts))
    schema=json.loads((GEN/'q8-pins.json').read_bytes())
    replay_pins(schema,'q8',f'Q8 {harts}H {wide}P',
                f"bf_q8_lab #(.BIG_MASK({schema['mask']}),.HARTS({harts}))",
                CLUSTER.split()+SOURCES+['bf_q8_lab.v'])


def replay_pins(schema,prefix,label,dut,sources):
    wires=[]
    errors=[]
    for key,(offset,bits,out) in schema['fields'].items():
        part=f'{32*offset}+:{bits}'
        pin='clk' if key=='clk' else ('observed' if out else 'stim')+f'[{part}]'
        wires.append(f'.{key}({pin})')
        if out:
            errors.append(f'if(diff[{part}]!==0)$display("{key} %h vs %h (mask %h)",observed[{part}],stim[{part}],care[{part}]);')
    # Keeping the public pin layout in the binary avoids a second handwritten
    # bus schema. The DUT itself comes directly from RTL.
    body=f"""module q8_replay;
    localparam W={schema['width']};
    reg [2*W-1:0] frame;
    wire [W-1:0] stim=frame[W-1:0],care=frame[2*W-1:W];
    wire [W-1:0] observed;
    wire [W-1:0] diff=(observed^stim)&care;
    reg clk;
    integer fd,n,count;
    {dut} dut({','.join(wires)});
    initial begin
        clk=0; count=0;
        fd=$fopen("../generated/{prefix}-pins.bin","rb");
        if(!fd)$fatal(1,"missing Q8 samples");
        n=$fread(frame,fd);
        while(n>0)begin
            if(n!=W/4)$fatal(1,"short frame");
            #2;
            if(diff!==0)begin
                {chr(10).join(errors)}
                $fatal(1,"{label} pre-edge mismatch at clock %0d",count);
            end
            clk=1; #2; clk=0; count=count+1;
            n=$fread(frame,fd);
        end
        if(count!={schema['clocks']} || count<7000)$fatal(1,"missing stimulus");
        $display("PASS four-state {label}, %0d clocks",count);
        $finish;
    end
endmodule
"""
    path=GEN/(prefix+'-replay.sv')
    path.write_bytes(body.encode())
    run('iverilog','-g2012','-s','q8_replay','-o',GEN/(prefix+'.vvp'),*sources,path,cwd=RTL)
    run('vvp',GEN/(prefix+'.vvp'),cwd=RTL)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--wide',type=int,nargs='+',choices=range(5))
    parser.add_argument('--physical',type=int,nargs='+',choices=range(1,4))
    opts=parser.parse_args()
    if not (opts.wide or opts.physical):
        opts.wide=[4,2,0,1,3]
        opts.physical=[1,2,3]
    for n in opts.wide or ():replay(n)
    for n in opts.physical or ():replay(n,n)
