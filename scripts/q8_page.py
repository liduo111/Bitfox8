"""Deterministically assemble the self-contained Q8 lab without network requests."""
import argparse
import base64
import json
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
SITE=ROOT/'site'
GEN=ROOT/'generated'
PUBLIC=ROOT/'docs/q8.html'
NAME='Bitfox8-V8.1-quad.html'
LIBS='fox-parse b32 b32-host fox2-check fox2-regs fox2-loops fox2-link fox2 fox4 xmem fabric-runs m76-pins q8-host q8-runs q8-plan'.split()
PROGRAMS='classify fractal handoff latency panels signal stripes team'.split()
MODELS=['q8-0p','q8-1p','q8-2p','q8-3p','q8','q8-h1','q8-h2','q8-h3']


def read(p):
    return p.read_text(encoding='utf8')


def b64(path):
    return base64.b64encode(path.read_bytes()).decode('ascii')


def make():
    programs=[SITE/(key+'.fox4') for key in PROGRAMS]+sorted((SITE/'lib').glob('*.fox2'))
    data=dict(files={p.relative_to(SITE).as_posix():read(p) for p in programs},
              models=[b64(GEN/(key+'.wasm')) for key in MODELS],
              test=b64(ROOT/'experiments/digits/test.bin'),
              model=json.loads((ROOT/'experiments/digits/model.json').read_bytes()),
              bench=json.loads((ROOT/'reports/q8-bench.json').read_bytes()),
              tables={k:read(ROOT/('reports/q8-'+k+'.csv')) for k in ['design','bench','compiler','area','scale']},
              logs={k:read(ROOT/('reports/q8-'+k+'.log')) for k in ['proof','native','pins']})
    packed=json.dumps(data,ensure_ascii=False,separators=(',',':')).replace('<',r'\u003c')
    logic='\n'.join(read(SITE/(key+'.js')) for key in LIBS)
    view='\n'.join(read(SITE/('q8-'+key+'.js')) for key in ['screen','view'])
    out=read(SITE/'q8.html')
    for marker,value in [('<!--FOX-->',read(SITE/'fox.svg')),('/*STYLE*/',read(SITE/'q8.css')),
                         ('/*LOGIC*/',logic),('/*WORKER*/',read(SITE/'q8-worker.js')),
                         ('/*VIEW*/',view),('/*DATA*/',packed)]:
        if out.count(marker)!=1 or '</script' in value.lower():
            raise ValueError('Q8 template marker or escaped script error '+marker)
        out=out.replace(marker,value)
    return out


def build():
    page=make()
    GEN.mkdir(exist_ok=True)
    (GEN/NAME).write_bytes(page.encode())
    return page


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--publish-copy',action='store_true')
    parser.add_argument('--check',action='store_true')
    a=parser.parse_args()
    content=build().encode()
    if a.publish_copy:
        PUBLIC.write_bytes(content)
    if a.check and PUBLIC.read_bytes()!=content:
        raise SystemExit('Review Q8 and refresh the Pages copy')
    print('Q8',NAME,len(content),'bytes')
