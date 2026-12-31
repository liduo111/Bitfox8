"""FoxOS and FoxRT cost at equal physical sizes. XC7 out-of-context only."""
import argparse
import re

from area import GEN, measure
from q8_area import CONFIGS as Q8

CONFIGS = {'timeline': ('bf_rt81', 'bf_rt81.v', {})}
for label, block in [('core', 'core-p'), ('cluster', 'cluster-4p'), ('soc', 'soc-4p')]:
    top, sources, base = Q8[block]
    for profile in [0, 1]:
        params = {**base, 'SYSTEM': profile}
        CONFIGS[label+('-os' if profile else '-base')] = top, sources, params
# The interactive lab has no external DDR peer. The main pair above
# includes both clock domains and the CDC block on both sides.
CONFIGS['soc-lab'] = Q8['soc-4p'][:2] + ({'SYSTEM': 1, 'ASYNC_DDR': 0},)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--yosys', default='yosys')
    p.add_argument('--from-logs', action='store_true')
    p.add_argument('--only', choices=CONFIGS, nargs='+')
    args = p.parse_args()
    GEN.mkdir(exist_ok=True)
    table = ['design,estimated_lc,lut1_to_6,ff,ramb36,ramb18,dsp48']
    logs = []
    for name in args.only or CONFIGS:
        top, sources, params = CONFIGS[name]
        block = measure(top, sources, args.yosys, args.from_logs, label='os81-'+name, params=params)
        logs.append(block)
        cells = re.findall(r'^  (\w+)\s+(\d+)$', block, re.M)
        row = [name, block.splitlines()[3].split()[-1]]
        for pattern in ('LUT[1-6]', 'FD.*', 'RAMB36.*', 'RAMB18.*', 'DSP48.*'):
            row.append(str(sum(int(v) for k, v in cells if re.fullmatch(pattern, k))))
        table.append(','.join(row))
        print(table[-1], flush=True)
    if not args.only:
        (GEN/'os81-area.csv').write_bytes(('\n'.join(table)+'\n').encode())
        note = 'XC7 ABC9 estimates. Each row is inclusive. No placement, routing, I/O or clock buffers.'
        (GEN/'xc7-os81.txt').write_bytes(('\n\n'.join([note]+logs)+'\n').encode())


if __name__ == '__main__':
    main()
