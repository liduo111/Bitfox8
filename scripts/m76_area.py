"""Reproduce M76 memory variants and inclusive subsystem area on Xilinx 7-series."""
import argparse
from pathlib import Path
import re

from area import GEN, ROOT, SOURCES, measure

GRID='bf_m76_grid.v bf_m76_bank.v bf_m76_cache.v bf_m76_switch.v'
QUEUE='bf_m76_walk.v bf_fifo4.v bf_m76_queue.v'
M76=' '.join(sorted(f.name for f in (ROOT/'rtl').glob('bf_m76_*.v')))
CASES={
    'legacy-banks': ('bf_banks',SOURCES['bf_banks'],{}),
    'grid-raw': ('bf_m76_grid',GRID,{'CACHE_LEVEL':0,'HASH':0}),
    'grid-hash': ('bf_m76_grid',GRID,{'CACHE_LEVEL':0}),
    'grid-l1': ('bf_m76_grid',GRID,{'CACHE_LEVEL':1}),
    'grid': ('bf_m76_grid',GRID,{}),
    'copy': ('bf_m76_copy','bf_m76_copy.v '+QUEUE,{}),
    'ddr-sync': ('bf_m76_dma','bf_m76_dma.v bf_m76_cdc.v bf_m76_channel.v '+QUEUE,{'ASYNC_DDR':0}),
    'ddr': ('bf_m76_dma','bf_m76_dma.v bf_m76_cdc.v bf_m76_channel.v '+QUEUE,{}),
    'flow': ('bf_m76_flow','bf_m76_flow.v',{}),
    'monitor': ('bf_m76_perf','bf_m76_perf.v',{}),
    'soc-legacy': ('bf_b32_soc',SOURCES['bf_b32_soc'],{}),
    'soc': ('bf_b32_soc',SOURCES['bf_b32_soc']+' '+M76,{'M76':1}),
    'soc-r32': ('bf_b32_soc',SOURCES['bf_b32_soc']+' '+M76,{'M76':1,'NPU_LG':5}),
}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--yosys',default='yosys')
    p.add_argument('--from-logs',action='store_true')
    p.add_argument('--only',nargs='+',choices=CASES,help='map selected cases and retain existing tables')
    args=p.parse_args()
    GEN.mkdir(exist_ok=True)
    blocks=[]
    table=['design,estimated_lc,lut1_to_6,ff,ramb36,ramb18,dsp48']
    for name in args.only or CASES:
        top,sources,params=CASES[name]
        label='m76-'+name
        block=measure(top,sources,args.yosys,args.from_logs,label=label,params=params)
        blocks.append(block)
        cells={k:int(v) for k,v in re.findall(r'^  (\w+)\s+(\d+)$',block,re.M)}
        lc=int(block.splitlines()[3].split()[-1])
        total=lambda regex:sum(v for k,v in cells.items() if re.fullmatch(regex,k))
        row=[name,lc,total(r'LUT[1-6]'),total('FD.*'),total('RAMB36.*'),total('RAMB18.*'),total('DSP48.*')]
        table.append(','.join(map(str,row)))
        print(table[-1],flush=True)
    if not args.only:
        header=('Xilinx 7-series out-of-context mapping with ABC9. No placement, routing, Fmax or power.\n'
                'Use recursive totals. The inclusive SoC already contains the other blocks.\n'
                'Legacy and M76 include one B32, a G7 and an N75. No video or external controller IP.\n\n')
        (GEN/'xc7-m76.txt').write_bytes((header+'\n\n'.join(blocks)+'\n').encode())
        (GEN/'m76-area.csv').write_bytes(('\n'.join(table)+'\n').encode())

if __name__=='__main__':
    main()
