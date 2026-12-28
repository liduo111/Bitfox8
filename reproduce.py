"""Command line entry point. No downloads. See README.md for prerequisites."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import os,subprocess,sys,argparse
root=Path(__file__).resolve().parent
os.chdir(root)
gen=root/'generated'
gen.mkdir(exist_ok=True)
rtl=root/'rtl'
parser=argparse.ArgumentParser()
parser.add_argument('--rebuild',action='store_true',help='compile ROM, RTL and browser model from source')
parser.add_argument('--rtl',action='store_true',help='run Icarus on both designs and compare pixels and CPU traces')
parser.add_argument('--browser',action='store_true',help='run Playwright with Chrome')
parser.add_argument('--trace',action='store_true',help='compare all browser CPU commits against V1')
args=parser.parse_args()
def run(*argv,cwd=root,log=None):
    print('+',*map(str,argv),flush=True)
    if log is None:
        subprocess.run(argv,cwd=cwd,check=True)
    else:
        out=subprocess.run(argv,cwd=cwd,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
        (gen/log).write_bytes(out.stdout)
        print(out.stdout.decode('utf8',errors='replace')[-900:],flush=True)
        out.check_returncode()
if args.rebuild:
    run('node','sim/carts.cjs')
    for top in ['bf_soc','bf_ppu','bitfox_system']:
        run('node','sim/synth.mjs',top,log=top+'.log')
    run(sys.executable,'sim/emit.py')
    run('zig','cc','-target','wasm32-freestanding','-fno-builtin','-fwrapv','-O3','-g0','-nostdlib','-Wl,--strip-all',
        '-Wl,--no-entry','-Wl,--export-dynamic','-Wl,--export-memory','generated/engine.c','-o','generated/bitfox.wasm')
run(sys.executable,'build.py')
if args.rtl or args.trace:run('node','sim/golden.cjs')
if args.rtl:
    for top in ['check_soc','check_system']:
        run('iverilog','-g2012','-s',top,'-o',gen/(top+'.vvp'),*[p.name for p in sorted(rtl.glob('*.v'))],
            '../sim/'+top+'.sv',cwd=rtl)
    run('vvp',gen/'check_soc.vvp',cwd=rtl,log='v2.log')
    def scenario(i):
        run('vvp',gen/'check_system.vvp','+ID='+str(i),'+N=6',cwd=rtl,log='v3-'+str(i)+'.log')
    with ThreadPoolExecutor(max_workers=3) as pool:list(pool.map(scenario,range(3)))
run('node','sim/compare.cjs',log='compare.log')
if args.trace:run('node','sim/trace.cjs',log='trace.log')
if args.browser:run(sys.executable,'sim/browser.py',log='app.log')
print('OK',gen/'Bitfox8-V3.html')
