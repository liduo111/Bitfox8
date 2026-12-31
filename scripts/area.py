"""Measure separate blocks with native Yosys and ABC9. No board or pin model."""
import argparse
import os
from pathlib import Path
import re
import subprocess

ROOT=Path(__file__).resolve().parents[1]
GEN=ROOT/'generated'
G7='bf_g7.v bf_g7_core.v bf_g7_fp.v bf_g7_fp_lane.v bf_g7_convert.v bf_g7_lanes.v bf_g7_lsu.v bf_g7_tile.v'
N75='bf_n75.v bf_n75_core.v bf_n75_store.v bf_n75_sink.v bf_n75_hidden.v bf_n75_array.v bf_n75_ports.v'
XMEM='bf_xmem.v bf_rt81.v bf_xdma.v bf_axi128.v bf_banks.v bf_line_ram.v bf_fifo4.v bf_g7_ports.v '+G7+' '+N75
SOURCES={
    'bitfox8':'bitfox8.v',
    'bitfox32':'bitfox32.v b32_math.v',
    'b32_program':'b32_program.v',
    'b32_sram':'b32_sram.v bf_line_ram.v',
    'bf_banks':'bf_banks.v bf_line_ram.v',
    'bf_g7_fp_lane':'bf_g7_fp_lane.v bf_g7_convert.v',
    'bf_g7':G7,
    'bf_n75':N75,
    'bf_xmem':XMEM,
    'bf_b32_soc':'bf_b32_soc.v bitfox32.v b32_math.v b32_program.v b32_sram.v bf_fabric.v bf_axil.v bf_dma.v bf_shader_regs.v '+XMEM,
    'bf_program':'bf_program.v',
    'bf_shader8':'bf_fragment.v bf_shader8.v',
    'bf_geometry6':'bf_course6.v bf_geometry6.v',
    'bf_dash6':'bf_dash6.v',
    'bf_raster8':'bf_raster8.v',
    'bf_scan8':'bf_scan8.v',
}

def measure(top, source, tool, reuse, lg=None, *, label=None, params=None):
    label=label or (top if lg is None else f'{top}-r{1<<lg}')
    configure='' if lg is None else f'chparam -set LG {lg} {top}; '
    if params:
        configure='chparam '+''.join(f'-set {k} {v} ' for k,v in params.items())+top+'; '
    log=GEN/('area-'+label+'.log')
    script=(f'read_verilog -sv {source}; {configure}'
            f'synth_xilinx -family xc7 -top {top} -noiopad -noclkbuf; '
            'check -assert; stat -tech xilinx')
    if not reuse:
        print('Mapping',label,flush=True)
        # Match the Windows proof drivers. An explicit Yosys installation
        # must resolve its own DLLs, even when Icarus is first on PATH.
        # Keep the caller's PATH unchanged for subsequent Icarus checks.
        env=os.environ.copy()
        binary=Path(tool)
        libraries=binary.parent.parent/'lib'
        if os.name=='nt' and binary.is_absolute() and libraries.is_dir():
            env['PATH']=os.pathsep.join([str(libraries),str(binary.parent),env.get('PATH','')])
        with log.open('wb') as out:
            subprocess.run([tool,'-p',script],check=True,cwd=ROOT/'rtl',env=env,stdout=out,stderr=subprocess.STDOUT)
    doc=log.read_text(encoding='utf8',errors='replace')
    if 'Found and reported 0 problems.' not in doc or 'End of script.' not in doc:
        raise RuntimeError('Incomplete area log for '+top)
    # Use the recursive total for hierarchical modules, the final local
    # count for a leaf. Do not add the component instance tables together.
    stats=doc[doc.rindex('Printing statistics.'):]
    if '=== design hierarchy ===' in stats:
        stats=stats[stats.rindex('Count including submodules.'):]
    cells=dict((name,int(n)) for n,name in re.findall(r'^\s*(\d+)\s+([A-Z][A-Z0-9_]+)\s*$',stats,re.M))
    lc=re.findall(r'Estimated number of LCs:\s*(\d+)',stats)
    if not cells or not lc or 'FDRE' not in cells:
        raise RuntimeError('Unexpected area report for '+top)
    version=re.findall(r'^Yosys (.+)$',doc,re.M)[-1].split(',')[0].replace(' (git sha1 ',' / ')
    lines=[label,script,'Yosys '+version,'Estimated logic cells '+lc[-1]]
    lines.extend('  '+name.ljust(14)+str(n) for name,n in sorted(cells.items()))
    return '\n'.join(lines)

if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--yosys',default='yosys',help='native Yosys executable with ABC9 available')
    p.add_argument('--from-logs',action='store_true',help='format existing generated/area-*.log only')
    p.add_argument('--floating',action='store_true',help='FP lane, G7 and inclusive memory/CPU subsystem estimates')
    p.add_argument('--npu',action='store_true',help='B32, G7, all N75 sizes, and the inclusive default SoC')
    args=p.parse_args()
    if args.npu and args.floating:
        p.error('choose either --floating or --npu')
    if args.floating:
        SOURCES={n:SOURCES[n] for n in ['bf_g7_fp_lane','bf_g7','bf_xmem','bf_b32_soc']}
    GEN.mkdir(exist_ok=True)
    if args.npu:
        selection=[('bitfox32',None),('bf_g7',None)]+[('bf_n75',lg) for lg in range(2,6)]
        selection+=[('bf_b32_soc',None)]
        blocks=[measure(n,SOURCES[n],args.yosys,args.from_logs,lg) for n,lg in selection]
    else:
        blocks=[measure(n,s,args.yosys,args.from_logs) for n,s in SOURCES.items()]
    report=['Xilinx 7-series, individual modules synthesized out of context.',
            'No part selection, package I/O, clock tree, placement, routing or timing.',
            'bf_xmem includes G7 and N75. bf_b32_soc also includes bf_xmem. The V6 renderer and scanout are separate.',
            '']
    text='\n'.join(report)+'\n'+'\n\n'.join(blocks)+'\n'
    if args.floating:
        text='Standalone Xilinx 7-series synthesis. No physical timing, placement, routing or power data.\n\n'+'\n\n'.join(blocks)+'\n'
    if args.npu:
        text=('Xilinx 7-series out-of-context mapping with ABC9. No placement, routing, Fmax or power.\n'
              'Kernels exclude shared XMEM. bf_b32_soc includes the controllers and R16 once.\n\n'
              +'\n\n'.join(blocks)+'\n')
    filename='xc7-npu.txt' if args.npu else 'xc7-floating.txt' if args.floating else 'xc7-blocks.txt'
    (GEN/filename).write_bytes(text.encode())
    print(text)
