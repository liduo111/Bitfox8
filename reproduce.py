"""Rebuild and test Bitfox V6. See README.md for the command-line prerequisites."""
import argparse,os,subprocess,sys,shutil
from pathlib import Path
root=Path(__file__).resolve().parent
os.chdir(root)
gen=root/'generated'
gen.mkdir(exist_ok=True)
rtl=root/'rtl'
p=argparse.ArgumentParser()
p.add_argument('--rebuild',action='store_true',help='assemble cartridges and regenerate the WebAssembly model')
p.add_argument('--rtl',action='store_true',help='Verilator full simulation and Icarus unit tests')
p.add_argument('--browser',action='store_true',help='local Chrome UI test')
args=p.parse_args()
def run(*cmd,cwd=root,log=None):
    print('>',cmd[0],cmd[1],flush=True)
    if not log:
        subprocess.run(cmd,cwd=cwd,check=True)
        return
    r=subprocess.run(cmd,cwd=cwd,stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
    (gen/log).write_bytes(r.stdout)
    print(r.stdout.decode('utf8',errors='replace')[-(1800 if r.returncode else 305):],flush=True)
    r.check_returncode()
if args.rebuild:
    run('node','sim/carts.cjs')
    for top in ['bf_soc','bf_ppu','bf_gpu','bf_gpu6','bf_fragment','bf_scan8','bf_scan','bf_tmds','bf_serial','bitfox_system']:
        run('node','sim/synth.mjs',top,log=top+'.log')
        if b'Found and reported 0 problems.' not in (gen/(top+'.log')).read_bytes():
            raise RuntimeError('Yosys did not finish '+top)
    run(sys.executable,'sim/emit.py')
    run('zig','cc','-target','wasm32-freestanding','-fno-builtin','-fwrapv','-O3','-g0','-nostdlib',
        '-Wl,--strip-all','-Wl,--no-entry','-Wl,--export-dynamic','-Wl,--export-memory','generated/engine.c','-o','generated/bitfox.wasm')
run(sys.executable,'build.py')
if args.rtl:
    sources=[p.name for p in sorted(rtl.glob('*.v'))]
    run('node','sim/fragment-ref.cjs')
    for n in ['serial','edges','bus','gameplay','raster','wide','depth','shader']:
        run('iverilog','-g2012','-s',n,'-o',gen/(n+'.vvp'),*sources,'../sim/'+n+'.sv',cwd=rtl)
        run('vvp',gen/(n+'.vvp'),cwd=rtl,log=n+'.log')
    # A fresh output directory prevents stale translation units from older
    # Verilator partitioning decisions being linked into the test executable.
    from tempfile import TemporaryDirectory
    with TemporaryDirectory(prefix='rtl-',dir=gen) as temp:
        obj=Path(temp)
        ver=shutil.which('verilator_bin') or shutil.which('verilator')
        if not ver or not os.getenv('VERILATOR_ROOT'):
            raise RuntimeError('Add Verilator to PATH and set VERILATOR_ROOT to its share directory')
        inc=Path(os.environ['VERILATOR_ROOT'])/'include'
        run(ver,'--cc','-Wno-WIDTHEXPAND','-Wno-WIDTHTRUNC','--top-module','bitfox_system','--Mdir','../generated/'+obj.name,'../sim/verilator.vlt',*sources,cwd=rtl,log='verilator.log')
        exe=gen/('native.exe' if os.name=='nt' else 'native')
        run('zig','c++','-std=c++20','-O2','-DNDEBUG','-Igenerated/'+obj.name,'-I'+str(inc),'-I'+str(inc/'vltstd'),
            *sorted(obj.glob('Vbitfox_system*.cpp')),inc/'verilated.cpp',inc/'verilated_threads.cpp','sim/native.cpp','-o',exe,log='native.log')
    run(exe,'--test',cwd=rtl,log='native-test.log')
run('node','sim/shader-check.cjs',log='shader-check.log')
run('node','sim/mesh-check.cjs',log='mesh-check.log')
run('node','sim/compare.cjs',log='comparison.log')
if args.browser:run(sys.executable,'sim/ui.py',log='ui.log')
print('PASS  generated/Bitfox8-V6.html')
