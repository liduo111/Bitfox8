"""Rebuild and test Bitfox V8.0. See README.md for the command-line prerequisites."""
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
p.add_argument('--b32-only',action='store_true',help='run the independent B32 top level only, with --rtl')
p.add_argument('--fabric-only',action='store_true',help='run V6.9 data-plane checks on the current model')
p.add_argument('--g7-only',action='store_true',help='run G7, B32 comparison and graphics coexistence checks')
p.add_argument('--cxx-jobs',type=int,metavar='N',help='limit concurrent C++ translation units for native RTL builds')
args=p.parse_args()
if args.g7_only:
    if args.fabric_only or args.b32_only:p.error('use --g7-only separately')
    args.rtl=True
if args.b32_only and not args.rtl:p.error('--b32-only requires --rtl')
if args.fabric_only:
    if args.b32_only or args.browser:p.error('use --fabric-only separately')
    args.rtl=True
if args.cxx_jobs is not None and (args.cxx_jobs<1 or not args.rtl):
    p.error('--cxx-jobs needs a positive count and a native RTL test')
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
    for top in ['bf_soc','bf_b32_soc','bf_ppu','bf_gpu','bf_gpu6','bf_ride','bf_motor6','bf_fragment','bf_scan8','bf_scan','bf_tmds','bf_serial','bitfox_system','bitfox_system_b32']:
        run('node','sim/synth.mjs',top,log=top+'.log')
        if b'Found and reported 0 problems.' not in (gen/(top+'.log')).read_bytes():
            raise RuntimeError('Yosys did not finish '+top)
    run(sys.executable,'sim/emit.py')
    run('zig','cc','-target','wasm32-freestanding','-fno-builtin','-fwrapv','-O3','-g0','-nostdlib',
        '-Wl,--strip-all','-Wl,--no-entry','-Wl,--export-dynamic','-Wl,--export-memory','generated/engine.c','-o','generated/bitfox.wasm')
full=not (args.b32_only or args.fabric_only or args.g7_only)
if full or args.browser:run(sys.executable,'build.py')
def compute(stress):
    run('node','sim/g7-check.cjs',*(['--stress'] if stress else []),log='g7-stress.log' if stress else 'g7-check.log')
    run('node','sim/g7-cli.cjs',log='g7-cli.log')
    run('node','sim/g7-offload.cjs',log='g7-offload.log')
    run('node','sim/g7-bench.cjs',*(['--native'] if stress else []),log='g7-bench.log' if stress else 'g7-sample.log')
if args.rtl:
    sources=[p.name for p in sorted(rtl.glob('*.v'))]
    benches=['b32'] if args.g7_only else ['b32','banks']
    if full:
        run('node','sim/fragment-ref.cjs')
        benches+=['serial','edges','isa','program65','dashboard','bus','gameplay','raster','wide','depth','shader','ridge','course','motor']
    for n in benches:
        run('iverilog','-g2012','-s',n,'-o',gen/(n+'.vvp'),*sources,'../sim/'+n+'.sv',cwd=rtl)
        if n=='b32':
            if full or args.g7_only:run('vvp',gen/'b32.vvp','+g7',cwd=rtl,log='g7.log')
            if args.g7_only:continue
            run('vvp',gen/'b32.vvp','+fabric',cwd=rtl,log='fabric.log')
            if args.fabric_only:continue
        run('vvp',gen/(n+'.vvp'),cwd=rtl,log=n+'.log')
        if n=='b32':
            run('node','sim/b32-cross.cjs',log='b32-vectors.log')
            run('vvp',gen/'b32.vvp','+cross',cwd=rtl,log='b32-cross.log')
            run('node','sim/fox2-vectors.cjs',log='fox2-vectors.log')
            run('vvp',gen/'b32.vvp','+cross','+fox2',cwd=rtl,log='fox2-cross.log')
            run('node','sim/fox2-vectors.cjs','--runtime',log='runtime-vectors.log')
            run('vvp',gen/'b32.vvp','+cross','+runtime',cwd=rtl,log='runtime-cross.log')
    # A fresh output directory prevents stale translation units from older
    # Verilator partitioning decisions being linked into the test executable.
    from tempfile import TemporaryDirectory
    def native(suffix=''):
        extra=['-GB32=1'] if suffix=='32' else []
        top='bf_b32_soc' if suffix in ('mem','g7') else 'bitfox_system'
        inputs=sources
        if suffix=='n75':
            top='bf_n75_array'
            extra=['-GR=1']
            inputs=['bf_n75_array.v']
        with TemporaryDirectory(prefix='rtl-',dir=gen) as temp:
            obj=Path(temp)
            ver=shutil.which('verilator_bin') or shutil.which('verilator')
            if not ver or not os.getenv('VERILATOR_ROOT'):
                raise RuntimeError('Add Verilator to PATH and set VERILATOR_ROOT to its share directory')
            inc=Path(os.environ['VERILATOR_ROOT'])/'include'
            run(ver,'--cc',*extra,'-Wno-WIDTHEXPAND','-Wno-WIDTHTRUNC','--top-module',top,'--Mdir','../generated/'+obj.name,'../sim/verilator.vlt',*inputs,cwd=rtl,log='verilator'+suffix+'.log')
            exe=gen/('native'+suffix+('.exe' if os.name=='nt' else ''))
            cxx=['zig','c++','-std=c++20','-O2','-DNDEBUG','-Igenerated/'+obj.name,'-I'+str(inc),'-I'+str(inc/'vltstd')]
            units=[*sorted(obj.glob('V'+top+'*.cpp')),inc/'verilated.cpp',inc/'verilated_threads.cpp',root/'sim'/('native'+suffix+'.cpp')]
            if args.cxx_jobs:
                # Zig's C++ driver can launch many compilers at once.
                # Use a separate output per source inside this build's
                # private directory and link only after all units pass.
                from concurrent.futures import ThreadPoolExecutor
                def compile_one(pair):
                    i,source=pair
                    out=obj/f'unit{i}.o'
                    result=subprocess.run([*cxx,'-c',source,'-o',out],stdout=subprocess.PIPE,stderr=subprocess.STDOUT)
                    return out,result
                print('Compiling',len(units),'units with at most',args.cxx_jobs,'concurrent jobs',flush=True)
                with ThreadPoolExecutor(max_workers=args.cxx_jobs) as pool:
                    compiled=list(pool.map(compile_one,enumerate(units)))
                (gen/('native'+suffix+'-compile.log')).write_bytes(b''.join(r.stdout for _,r in compiled))
                for _,r in compiled:
                    if r.returncode:
                        print(r.stdout.decode('utf8',errors='replace')[-1800:],flush=True)
                        r.check_returncode()
                units=[out for out,_ in compiled]
            run(*cxx,*units,'-o',exe,log='native'+suffix+'.log')
        run(exe,'--test',cwd=rtl,log='native'+suffix+'-test.log')
        if suffix=='32' and (full or args.g7_only):
            run(exe,'--g7',cwd=rtl,log='native32-g7.log')
    if full:native()
    if not args.fabric_only:native('32')
    if full or args.g7_only:
        native('n75')
        run('iverilog','-g2012','-s','n75_array','-o',gen/'n75-array.vvp',
            'rtl/bf_n75_array.v','sim/n75_array.sv')
        run('vvp',gen/'n75-array.vvp',log='n75-array.log')
        run('node','sim/n75-vectors.cjs')
        run('iverilog','-g2012','-s','n75','-o',gen/'n75.vvp',*sorted(rtl.glob('bf_n75*.v')),'sim/n75.sv')
        run('vvp',gen/'n75.vvp',log='n75-r4.log')
        run('node','sim/b32-capture.cjs','--g7',log='b32-g7.log')
        for name in ['panels','digits']:
            run('node','tools/fox3.cjs','build','site/'+name+'.fox3','-o','generated/g7-fox3-'+name)
        run('node','sim/mixed-vectors.cjs')
        run('iverilog','-g2012','-s','convert','-o',gen/'convert.vvp','bf_g7_convert.v','../sim/convert.sv',cwd=rtl)
        run('vvp',gen/'convert.vvp',cwd=rtl,log='convert.log')
        run('node','sim/mixed-check.cjs','--stress',log='mixed-check.log')
        run('node','sim/fp-vectors.cjs','--stress')
        run('iverilog','-g2012','-s','fp_lane','-o',gen/'fp_lane.vvp','bf_g7_fp_lane.v','bf_g7_convert.v','../sim/fp_lane.sv',cwd=rtl)
        run('vvp',gen/'fp_lane.vvp',cwd=rtl,log='fp-lane.log')
        run('node','sim/fp-check.cjs','--stress',log='fp-check.log')
        native('g7')
        run(gen/('nativeg7.exe' if os.name=='nt' else 'nativeg7'),'--replay','../generated/fp32-native.bin',cwd=rtl,log='fp-native.log')
        run(gen/('nativeg7.exe' if os.name=='nt' else 'nativeg7'),'--replay','../generated/mixed-native.bin',cwd=rtl,log='mixed-native.log')
        run('node','sim/library-check.cjs','--stress',log='library-check.log')
        run('node','sim/foxlab-cli.cjs',log='foxlab-cli.log')
        run('node','sim/library-host.cjs',log='library-host.log')
        run(gen/('nativeg7.exe' if os.name=='nt' else 'nativeg7'),'--replay','../generated/libraries-native.bin',cwd=rtl,log='libraries-native.log')
        run(gen/('nativeg7.exe' if os.name=='nt' else 'nativeg7'),'--fox',cwd=rtl,log='fox3-native.log')
        run('node','sim/fox3-check.cjs','--stress',log='fox3-check.log')
        run('node','sim/fox3-bench.cjs','--native',log='fox3-bench.log')
        compute(True)
        # The G7 native suite above has already replayed both long B32
        # fixtures. Repeat the accelerator comparisons and check native pins.
        run('node','sim/n75-check.cjs','--stress',log='n75-check.log')
        run('node','sim/n75-tensors.cjs','--stress',log='n75-tensors.log')
        run('node','sim/n75-vision.cjs','--stress',*(['--native'] if full else []),log='n75-vision.log')
        run('node','sim/n75-bench.cjs',log='n75-sample.log')
        run(gen/('nativeg7.exe' if os.name=='nt' else 'nativeg7'),'--npu','../generated/n75-native.bin',
            cwd=rtl,log='n75-native.log')
        if args.g7_only:
            if args.browser:
                run(sys.executable,'sim/n75-ui.py',log='n75-ui.log')
                run(sys.executable,'sim/fox3-ui.py',log='fox3-ui.log')
                run(sys.executable,'sim/g7-ui.py',log='g7-ui.log')
            sys.exit(0)
    native('mem')
    run('node','sim/xmem-axi.cjs','--stress',log='xmem-axi.log')
    if args.fabric_only:
        run('node','sim/xmem-check.cjs','--stress',log='xmem-stress.log')
        run('node','sim/xmem-workloads.cjs','--stress',log='xmem-workloads.log')
        sys.exit(0)
    run('node','sim/b32-capture.cjs',log='b32-capture.log')
    if args.b32_only:sys.exit(0)
if not args.rtl:
    compute(False)
    run('node','sim/n75-check.cjs',log='n75-quick.log')
    run('node','sim/n75-tensors.cjs',log='n75-tensor-quick.log')
    run('node','sim/n75-vision.cjs',log='n75-vision-quick.log')
    run('node','sim/n75-bench.cjs',log='n75-sample.log')
    run('node','sim/fp-check.cjs',log='fp-quick.log')
    run('node','sim/mixed-check.cjs',log='mixed-quick.log')
    run('node','sim/library-check.cjs',log='library-quick.log')
    run('node','sim/foxlab-cli.cjs',log='foxlab-cli.log')
    run('node','sim/library-host.cjs',log='library-host.log')
    run('node','sim/fox3-check.cjs',log='fox3-quick.log')
    run('node','sim/fox3-bench.cjs',log='fox3-sample.log')
    run('node','sim/xmem-axi.cjs',log='xmem-axi-sample.log')
run('node','sim/xmem-check.cjs',*(['--stress'] if args.rtl else []),log='xmem-stress.log' if args.rtl else 'xmem-check.log')
run('node','sim/xmem-workloads.cjs',*(['--stress'] if args.rtl else []),log='xmem-workloads.log' if args.rtl else 'xmem-sample.log')
run('node','sim/b32-check.cjs',*(['--stress'] if args.rtl else []),log='b32-stress.log' if args.rtl else 'b32-check.log')
run('node','sim/b32-cli.cjs',log='b32-cli.log')
run('node','sim/b32-race.cjs',*(['--video'] if args.rtl else []),log='b32-video.log' if args.rtl else 'b32-race.log')
run('node','sim/fox2-check.cjs',log='fox2-check.log')
run('node','sim/fox2-cli.cjs',log='fox2-cli.log')
run('node','sim/fox2-random.cjs',*(['--stress'] if args.rtl else []),log='fox2-stress.log' if args.rtl else 'fox2-random.log')
run('node','sim/fox2-bench.cjs',*(['--video'] if args.rtl else []),log='fox2-video.log' if args.rtl else 'fox2-bench.log')
run('node','sim/fox2-runtime.cjs',*(['--stress'] if args.rtl else []),log='runtime-stress.log' if args.rtl else 'runtime-check.log')
run('node','sim/fox2-runtime-replay.cjs',log='runtime-replay.log')
run('node','sim/fox2-digits.cjs',*(['--stress'] if args.rtl else []),log='runtime-digits.log' if args.rtl else 'runtime-sample.log')
run('node','sim/isa-check.cjs',log='isa-check.log')
run('node','sim/fox-check.cjs',log='fox-check.log')
run('node','sim/cli-check.cjs',log='cli-check.log')
run('node','sim/fox-random.cjs',*(['--stress'] if args.rtl else []),log='fox-stress.log' if args.rtl else 'fox-random.log')
run('node','sim/fox-race.cjs',*(['--video'] if args.rtl else []),log='fox-video.log' if args.rtl else 'fox-race.log')
run('node','sim/lab.cjs',log='lab.log')
run('node','sim/shader-check.cjs',log='shader-check.log')
run('node','sim/mesh-check.cjs',log='mesh-check.log')
run('node','sim/compare.cjs',log='comparison.log')
run('node','sim/dot-check.cjs',log='dot-check.log')
run('node','experiments/driver/check.cjs',*(['--race'] if args.rtl else []),log='inference.log' if args.rtl else 'driver.log')
run('node','sim/race-check.cjs',*(['--native','--all'] if args.rtl else []),log='race-regression.log' if args.rtl else 'race-check.log')
if args.rtl:
    run('node','sim/ridge-duel.cjs',log='duel.log')
if args.browser:
    run(sys.executable,'sim/m76-ui.py',log='m76-ui.log')
    run(sys.executable,'sim/m76-report-ui.py',log='m76-report-ui.log')
    run(sys.executable,'sim/n75-ui.py',log='n75-ui.log')
    run(sys.executable,'sim/fox3-ui.py',log='fox3-ui.log')
    run(sys.executable,'sim/ui.py',log='ui.log')
    run(sys.executable,'sim/ridge-ui.py',log='ridge-ui.log')
    run(sys.executable,'sim/fox-ui.py',log='fox-ui.log')
    run(sys.executable,'sim/b32-ui.py',log='b32-ui.log')
    run(sys.executable,'sim/fox2-ui.py',log='fox2-ui.log')
    run(sys.executable,'sim/runtime-ui.py',log='runtime-ui.log')
    run(sys.executable,'sim/soc-ui.py',log='soc-ui.log')
    run(sys.executable,'sim/g7-ui.py',log='g7-ui.log')
print('PASS  generated/Bitfox8-V8.0.html')
