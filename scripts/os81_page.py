"""Build the offline FoxOS workbench and its deterministic Pages copy."""
import argparse
import base64
import csv
import io
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT/'site'
GEN = ROOT/'generated'
PUBLIC = ROOT/'docs/os81.html'
NAME = 'Bitfox8-V8.1-system.html'
LIBS = ('fox-parse b32 fox2-check fox2-regs fox2-loops fox2-link fox2 fox4 '
        'g7 fox3-ir fox3 m76-pins q8-host foxos foxos-trace motion motion-net '
        'fox-transport fox-runtime pulse relay duet fox-bundle').split()
SOURCES = ('motion.fox4 temporal.g7 switch.fox4 relay.fox4 duet.fox4 pulse.fox4 pulse.fox3 foxos.b32 '
           'lib/hetero.fox4 lib/queues.fox4 lib/tasks.fox2 lib/math.fox2 lib/memory.fox2 lib/tensor.fox2 lib/fabric.fox2').split()


def read(path):
    return path.read_text(encoding='utf8')


def table(name):
    content = read(ROOT/'reports'/(name+'.csv'))
    return list(csv.DictReader(io.StringIO(content)))


def make():
    data = dict(files={s: read(SITE/s) for s in SOURCES},
                circuit=base64.b64encode((GEN/'os81.wasm').read_bytes()).decode('ascii'),
                model=json.loads((ROOT/'experiments/motion/model.json').read_bytes()),
                bench=table('os81-bench'), sweep=table('os81-search'), duet=table('os81-duet'),
                accuracy=table('motion-accuracy'), pulse=table('os81-pulse'))
    data['files']['bf_rt81.v'] = read(ROOT/'rtl/bf_rt81.v')
    code = '\n'.join(read(SITE/(s+'.js')) for s in LIBS+['os81-worker'])
    view = read(SITE/'duet.js')+'\n'+'\n'.join(read(SITE/('os81-'+s+'.js')) for s in ['trace','display','view'])
    page = read(SITE/'os81.html')
    packet = json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
    for marker, part in [('<!--FOX-->', read(SITE/'fox.svg')), ('/*STYLE*/', read(SITE/'os81.css')),
                         ('/*LOGIC*/', code), ('/*DATA*/', packet), ('/*VIEW*/', view)]:
        if page.count(marker) != 1 or '</script' in part.lower():
            raise ValueError('invalid marker or script end '+marker)
        page = page.replace(marker, part)
    return page


def build():
    page = make()
    GEN.mkdir(exist_ok=True)
    (GEN/NAME).write_bytes(page.encode())
    return page


if __name__ == '__main__':
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--publish-copy', action='store_true')
    p.add_argument('--check', action='store_true')
    args = p.parse_args()
    data = build().encode()
    if args.publish_copy:
        PUBLIC.write_bytes(data)
    if args.check and PUBLIC.read_bytes() != data:
        raise SystemExit('Review FoxOS and refresh its Pages copy')
    print('FoxOS', NAME, len(data), 'bytes')
