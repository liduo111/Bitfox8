"""Test Q8 and Fox 4. Default uses checked-in Wasm, --all also rebuilds and checks RTL."""
import argparse
from pathlib import Path
import subprocess
import sys
from m76_grid import ROOT, GEN, model, run

PY=sys.executable
PROFILES=['q8','q8-0p','q8-1p','q8-2p','q8-3p','q8-h1','q8-h2','q8-h3']


def reference(key,*cmd):
    # Keep fixture-independent PASS lines only. Tool diagnostics, temporary
    # paths and machine-specific timing stay in the build directory.
    result=subprocess.run(cmd,cwd=ROOT,capture_output=True)
    print(result.stdout.decode('utf8',errors='replace'),end='',flush=True)
    if result.returncode:
        print(result.stderr.decode('utf8',errors='replace')[-3000:])
        result.check_returncode()
    text=b''.join(row+b'\n' for row in result.stdout.splitlines() if row.startswith(b'PASS '))
    path=Path('q8-'+key+'.log')
    (GEN/path).write_bytes(text)
    if not text or text!=(ROOT/'reports'/path).read_bytes().replace(b'\r\n',b'\n'):
        raise ValueError('check the observed output for '+key)


def main():
    p=argparse.ArgumentParser(description=__doc__)
    for name,help_text in [
        ('rebuild','regenerate the eight Wasm circuits from Verilog'),
        ('stress','longer instruction streams, dispatches and boundary inputs'),
        ('design','check physical scaling and repeat the P/E and scheduling search'),
        ('numpy','compare every output to the NumPy reference'),
        ('pins','Icarus pre-edge traces for all eight configurations'),
        ('proof','Yosys SAT for the loader, barriers and interprocessor signals'),
        ('native','independent full-SoC Verilator comparison, including GPU and NPU'),
        ('browser','exercise offline main and standalone Q8 pages in Chromium'),
        ('kit','pack and replay the standalone SDK'),
        ('all','enable every test and rebuild all Q8 circuits')]:
        p.add_argument('--'+name,action='store_true',help=help_text)
    p.add_argument('--yosys',default='yosys')
    p.add_argument('--jobs',type=int,default=2)
    p.add_argument('--reuse',action='store_true',help='use matching native object cache')
    args=p.parse_args()
    if args.jobs<1:p.error('--jobs must be positive')
    GEN.mkdir(exist_ok=True)
    active=lambda key:args.all or getattr(args,key)
    stress=['--stress'] if active('stress') else []
    if active('rebuild'):
        for name in PROFILES:
            model('bf_q8_lab','quad',name)
    for check in ['q8-check','q8-order','q8-relaunch','fox4-check','q8-bench']:
        run('node','sim/'+check+'.cjs',*stress)
    run('node','sim/fox4-cli.cjs')
    if active('numpy'):run(PY,'scripts/q8_reference.py','--reuse')
    if active('design'):
        run('node','sim/q8-scale.cjs')
        run('node','sim/q8-design.cjs')
        run('node','sim/q8-fit.cjs')
    if active('proof'):reference('proof',PY,'scripts/q8_proof.py','--yosys',args.yosys)
    if active('pins'):reference('pins',PY,'scripts/q8_pins.py')
    if active('native'):
        reference('native',PY,'scripts/q8_native.py','--stress','--jobs',str(args.jobs),
                  *(['--reuse'] if args.reuse else []))
    if active('browser'):
        run(PY,'build.py')
        run(PY,'sim/q8-ui.py')
    if active('kit'):run(PY,'scripts/q8_kit.py')
    print('PASS Q8 verification')


if __name__=='__main__':
    main()
