"""Build and cross-check the M76 memory subsystem. Default mode needs only Python and Node."""
import argparse
import subprocess
import sys
from m76_grid import GEN, ROOT, RTL, model, run

PY = sys.executable


def external():
    """Run the AXI target independently of the Wasm system-clock models."""
    sources = ['bf_m76_'+name+'.v' for name in ('dma','cdc','channel','walk','queue')]
    for mode, periods in [(0,[5]), (1,[3,5,7,11])]:
        binary = GEN/f'm76-ddr-{mode}.vvp'
        run('iverilog','-g2012','-s','m76_ddr',f'-Pm76_ddr.ASYNC={mode}','-o',binary,
            *sources,'bf_fifo4.v',ROOT/'sim/m76_ddr.sv',cwd=RTL)
        for t in periods:
            run('vvp',binary,'+period='+str(t),cwd=RTL)


def proof(tool):
    actual = subprocess.check_output([PY,'scripts/m76_proof.py','--yosys',tool],cwd=ROOT)
    data = actual.replace(b'\r\n',b'\n')
    (GEN/'m76-proof.log').write_bytes(data)
    print(data.decode('utf8'), end='',flush=True)
    if data != (ROOT/'reports/m76-proof.log').read_bytes().replace(b'\r\n',b'\n'):
        raise ValueError('reconcile the list of M76 checks with reports/m76-proof.log')


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--rebuild',action='store_true',help='rebuild R16, R32 and cache-bypass Wasm models')
    p.add_argument('--stress',action='store_true',help='longer randomized tests on both array sizes')
    p.add_argument('--ddr',action='store_true',help='exercise both clock bridges with Icarus')
    p.add_argument('--grid',action='store_true',help='synthesize 4 switch profiles, check against oracle and Icarus')
    p.add_argument('--proof',action='store_true',help='run formal, reachability and negative tests')
    p.add_argument('--yosys',default='yosys',help='native Yosys binary for --proof')
    p.add_argument('--native',action='store_true',help='independent Verilator replay and full B32 workloads')
    p.add_argument('--async-ddr',action='store_true',help='boot both array sizes against independent AXI clocks')
    p.add_argument('--jobs',type=int,default=2,help='native build concurrency')
    p.add_argument('--reuse',action='store_true',help='reuse native object files with matching cache keys')
    p.add_argument('--search',action='store_true',help='re-run the complete Fox 3 schedule sweep')
    p.add_argument('--sweep',action='store_true',help='repeat all 670 M76 lab configurations')
    p.add_argument('--browser',action='store_true',help='repack and test the offline HTML')
    p.add_argument('--all',action='store_true',help='enable all the above verification stages')
    a = p.parse_args()
    if a.jobs<1:p.error('positive job count required')
    GEN.mkdir(exist_ok=True)
    stress = ['--stress'] if a.stress or a.all else []
    if a.ddr or a.all:external()
    if a.proof or a.all:proof(a.yosys)
    if a.grid or a.all:run(PY,'scripts/m76_grid.py','--variants',*stress)
    if a.rebuild or a.all:
        for name in ('m76','m76-r32','m76-uncached'):
            model('bf_b32_soc','soc76',name)
    for opts in [[],['--r32']]:
        run('node','sim/m76-check.cjs',*opts,*stress)
    run('node','sim/m76-tune.cjs',*(['--search'] if a.search or a.all else []))
    if a.sweep or a.all:
        run('node','sim/m76-sweep.cjs','--jobs',str(min(a.jobs,8)))
    if a.native or a.all:
        for rows in [16,32]:
            run(PY,'scripts/m76_native.py','--rows',str(rows),'--jobs',str(a.jobs),
                *(['--cpu'] if rows==16 else []),*(['--reuse'] if a.reuse else []))
    run('node','sim/m76-bench.cjs',*(['--native'] if a.native or a.all else []))
    if a.async_ddr or a.all:
        rows_out = []
        for rows in [16,32]:
            run(PY,'scripts/m76_native.py','--async-ddr','--rows',str(rows),'--jobs',str(a.jobs),
                *(['--reuse'] if a.reuse else []))
            timing = (GEN/f'async-m76-r{rows}'/'clocks.csv').read_bytes().splitlines()
            if len(timing)!=9 or (rows_out and rows_out[0]!=timing[0]):
                raise ValueError('missing clock ratio or inconsistent columns')
            rows_out.extend(timing[1:] if rows_out else timing)
        buf = b'\n'.join(rows_out)+b'\n'
        (GEN/'m76-async.csv').write_bytes(buf)
        if buf!=(ROOT/'reports/m76-async.csv').read_bytes().replace(b'\r\n',b'\n'):
            raise ValueError('async firmware timing changed')
        print('PASS 16 full-SoC async clock profiles')
    if a.browser or a.all:
        run(PY,'build.py')
        run(PY,'sim/m76-ui.py')
        run(PY,'scripts/m76_report.py')
        run(PY,'sim/m76-report-ui.py')
    print('PASS M76 verification')


if __name__=='__main__':
    main()
