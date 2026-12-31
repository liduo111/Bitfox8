"""Repackage the browser, verify ROM and reference frames, and check local doc links."""
import argparse
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
def run(*args):
    subprocess.run(args, cwd=ROOT, check=True)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--publish-copy', action='store_true', help='refresh local Pages copy after the tests pass')
    opts=parser.parse_args()
    run(sys.executable,"scripts/os81_page.py","--check",*(["--publish-copy"] if opts.publish_copy else []))
    run(sys.executable,"scripts/q8_page.py","--check",*(["--publish-copy"] if opts.publish_copy else []))
    run(sys.executable, "scripts/m76_report.py", *(["--publish-copy"] if opts.publish_copy else []))
    results=['rtl/cart.mem','rtl/sin.mem','generated/asm.json','generated/meshes.json','generated/dma_test.mem','generated/pixel_test.mem','generated/Bitfox8-V8.1.html']
    results+=['rtl/ridge65.mem','rtl/ridge65.vh','generated/ridge65.bfx','generated/ridge65.asm','generated/ridge65.map.json']
    results+=['rtl/'+n+'.mem' for n in ['draw','coord0','coord1','coord2','transform','sprites','backdrops','rot6','inv6','course6','lens6','paint6','tex6_0','tex6_1','tex6_2','tex6_3','spr6_0','spr6_1','spr6_2','spr6_3']]
    previous={n:(ROOT/n).read_bytes() for n in results}
    run('node','sim/carts.cjs')
    run(sys.executable,'reproduce.py')
    changed=[n for n in results if previous[n]!=(ROOT/n).read_bytes()]
    if any(not n.endswith('.html') for n in changed):
        raise SystemExit('Firmware changed. Rebuild the model and RTL fixtures before committing. '+str(changed))
    if changed and not opts.publish_copy:
        raise SystemExit('Stale output. Inspect changes to '+str(changed))
    demo=ROOT/'generated/Bitfox8-V8.1.html'
    public=ROOT/'docs/index.html'
    if opts.publish_copy:
        shutil.copyfile(demo,public)
    if demo.read_bytes()!=public.read_bytes():
        raise SystemExit('Update docs/index.html with python scripts/check.py --publish-copy')
    for md in list(ROOT.glob('*.md'))+list((ROOT/'guides').glob('*.md')):
        for link in re.findall(r'\]\(([^)]+)\)',md.read_text(encoding='utf8')):
            if link.startswith(('https://','http://','#','mailto:')):continue
            if not (md.parent/link.split('#')[0]).exists():
                raise SystemExit(f'Broken local link in {md.name}: {link}')
    print('PASS cartridge assembly, browser bundle, Pages copy and local documentation links')

if __name__=='__main__':
    main()
