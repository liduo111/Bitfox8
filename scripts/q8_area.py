"""Out-of-context XC7 mapping for the Q8 design space. No timing claims."""
import argparse
import re
from area import GEN, SOURCES, measure
from m76_area import GRID, M76

CLUSTER = 'bitfox32.v b32_math.v b32_sram.v bf_line_ram.v bf_q8_vector.v bf_q8_sync.v bf_q8_program.v bf_q8_cluster.v'
CONFIGS = {
    'b32': ('bitfox32', SOURCES['bitfox32'], {}),
    'core-p': ('bitfox32', 'bitfox32.v b32_math.v bf_q8_vector.v', {'Q8': 1}),
    'core-e': ('bitfox32', 'bitfox32.v b32_math.v bf_q8_vector.v', {'Q8': 1, 'BIG': 0}),
    **{f'cluster-h{n}': ('bf_q8_cluster', CLUSTER, {'HARTS': n}) for n in (1,2,3)},
    **{f'cluster-{n}p': ('bf_q8_cluster', CLUSTER, {'BIG_MASK': (1<<n)-1}) for n in range(5)},
    **{f'memory-h{n}': ('bf_q8_lab', CLUSTER+' '+GRID+' bf_q8_lab.v', {'HARTS': n}) for n in (1,2,3)},
    'memory-4p': ('bf_q8_lab', CLUSTER+' '+GRID+' bf_q8_lab.v', {}),
    'soc-4p': ('bf_q8_soc', CLUSTER+' '+M76+' '+SOURCES['bf_xmem'].replace(' bf_line_ram.v','')+' bf_q8_soc.v', {}),
}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--yosys',default='yosys')
    p.add_argument('--from-logs',action='store_true')
    p.add_argument('--only',choices=CONFIGS,nargs='+')
    args=p.parse_args()
    GEN.mkdir(exist_ok=True)
    details=[]
    table=['design,estimated_lc,lut1_to_6,ff,ramb36,ramb18,dsp48']
    for name in args.only or CONFIGS:
        top,source,params=CONFIGS[name]
        block=measure(top,source,args.yosys,args.from_logs,label='q8-'+name,params=params)
        details.append(block)
        count=lambda pat:sum(int(n) for k,n in re.findall(r'^  (\w+)\s+(\d+)$',block,re.M) if re.fullmatch(pat,k))
        row=[name,block.splitlines()[3].split()[-1],*[count(k) for k in ('LUT[1-6]','FD.*','RAMB36.*','RAMB18.*','DSP48.*')]]
        table.append(','.join(map(str,row)))
        print(table[-1],flush=True)
    if not args.only:
        (GEN/'q8-area.csv').write_bytes(('\n'.join(table)+'\n').encode())
        header='XC7 ABC9 estimates, without placement, routing, I/O or clock buffers. Each row is inclusive.\n\n'
        (GEN/'xc7-q8.txt').write_bytes((header+'\n\n'.join(details)+'\n').encode())

if __name__=='__main__':
    main()
