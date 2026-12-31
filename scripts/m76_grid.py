"""Rebuild the switch model, exercise all clients and replay qualified pins in Icarus."""
import argparse
import json
from pathlib import Path
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[1]
GEN=ROOT/'generated'
RTL=ROOT/'rtl'
GRID='bf_m76_grid'
SOURCES=['bf_m76_'+n+'.v' for n in ('bank','cache','grid','switch')]

def run(*cmd, cwd=ROOT, log=None):
    print('>',*cmd[:4],flush=True)
    if not log:
        subprocess.run(cmd,cwd=cwd,check=True)
        return
    out=GEN/log
    with out.open('wb') as f:
        r=subprocess.run(cmd,cwd=cwd,stdout=f,stderr=subprocess.STDOUT)
    s=out.read_text(encoding='utf8',errors='replace')
    if r.returncode:
        print(s[-2000:])
        r.check_returncode()
    if 'Found and reported 0 problems.' not in s:
        raise ValueError(log+' missing check -assert')

def model(top,tag,name):
    GEN.mkdir(exist_ok=True)
    run('node','sim/synth.mjs',name,log=name+'.log')
    run(sys.executable,'sim/emit.py',top,tag,name)
    run('zig','cc','-target','wasm32-freestanding','-fno-builtin','-fwrapv','-O3','-g0','-nostdlib',
        '-Wl,--strip-all','-Wl,--no-entry','-Wl,--export-dynamic','-Wl,--export-memory',
        GEN/(name+'.c'),'-o',GEN/(name+'.wasm'))

def replay():
    ports=json.loads((GEN/(GRID+'.json')).read_bytes())['modules'][GRID]['ports']
    connections=[]
    pos=0
    for key,port in ports.items():
        size=len(port['bits'])
        bus='observed' if port['direction']=='output' else 'stim'
        expr='clk' if key=='clk' else f'{bus}[{pos}+:{size}]'
        connections.append(f'.{key}({expr})')
        pos+=(size+31)//32*32
    # Tie the ports directly to named RTL pins. The scoreboard emits two
    # vectors per sample, stimuli + expected results, then the care mask.
    tb=f"""module m76_replay;
        localparam W={pos};
        reg [2*W-1:0] frame;
        wire [W-1:0] stim=frame[W-1:0],care=frame[2*W-1:W];
        wire [W-1:0] observed;
        integer fd,n,count;
        reg clk;
        bf_m76_grid dut({','.join(connections)});
        initial begin
            clk=0;count=0;
            fd=$fopen("../generated/m76-grid.bin","rb");
            if(!fd)$fatal(1,"frame input");
            n=$fread(frame,fd);
            repeat(2)begin #2;clk=1;#2;clk=0;end
            while(n>0)begin
                if(n!=W/4)$fatal(1,"short frame");
                #2;
                if(((observed^stim)&care)!==0)$fatal(1,"pre-edge %0d mismatch %h",count,(observed^stim)&care);
                clk=1;#2;clk=0;count=count+1;
                n=$fread(frame,fd);
            end
            if(count<3600)$fatal(1,"short trace");
            $display("PASS four-state M76 pins, %0d clocks",count);
            $finish;
        end
    endmodule
"""
    path=GEN/'m76-replay.sv'
    path.write_bytes(tb.encode())
    run('iverilog','-g2012','-s','m76_replay','-o',GEN/'m76.vvp',*SOURCES,path,cwd=RTL)
    run('vvp',GEN/'m76.vvp',cwd=RTL)

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--reuse',action='store_true',help='use existing netlist and wasm')
    p.add_argument('--stress',action='store_true')
    p.add_argument('--variants',action='store_true')
    a=p.parse_args()
    cases=[(GRID,['--vectors'])]
    if a.variants:cases.extend([('m76-linear',['--linear']),('m76-l1',['--l1']),('m76-direct',['--no-cache'])])
    for name,options in cases:
        if not a.reuse:model(GRID,'grid',name)
        run('node','sim/m76-grid.cjs','generated/'+name+'.wasm',*options,*(['--stress'] if a.stress else []))
        if name==GRID:replay()
