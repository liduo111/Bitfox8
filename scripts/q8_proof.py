"""Prove rendezvous, doorbell and program admission properties with Yosys SAT."""
import argparse
import os
from pathlib import Path
import subprocess

ROOT=Path(__file__).resolve().parents[1]


def proofs(tool):
    env=os.environ.copy()
    suite=Path(tool).parent.parent
    if os.name=='nt' and Path(tool).is_absolute() and (suite/'lib').is_dir():
        env['PATH']=os.pathsep.join([str(suite/'lib'),str(Path(tool).parent),env['PATH']])

    def run(name,goal,label,expect='SUCCESS',harts=4):
        src='sync' if name=='sync' else 'program'
        select='' if harts==4 else f'chparam -set HARTS {harts} q8_loader_proof; '
        script=(f'read_verilog -sv rtl/bf_q8_{src}.v sim/q8_formal.sv; '
                f'{select}prep -top q8_{name}_proof -flatten; opt_clean; check -assert; sat '+goal)
        r=subprocess.run([tool,'-p',script],cwd=ROOT,env=env,stdout=subprocess.PIPE,
                         stderr=subprocess.STDOUT,encoding='utf8',errors='replace')
        if r.returncode or expect not in r.stdout:
            raise RuntimeError(label+'\n'+r.stdout[-1500:])
        print('PASS',label,flush=True)

    run('sync','-verify -seq 1 -prove safe 1','all team sizes, pairwise tag equality and stopped peers')
    run('sync','-verify -seq 2 -prove-skip 1 -prove transition 1','all post, consume, pending and reset combinations')
    for flag in ['mismatch','posted_and_taken']:
        run('sync','-seq 1 -set '+flag+' 1 -show '+flag,'reachable '+flag,'model found')
    run('loader','-verify -tempinduct -seq 1 -maxsteps 6 -set-init-zero -prove safe 1',
        'loader induction, no start on incomplete image or invalid command','Induction step proven')
    run('loader','-verify -seq 2 -prove-skip 1 -prove transition 1',
        'control transitions, image replacement, length, entry, cancel and seal')
    run('loader','-seq 5 -set-at 1 reset 1 -set-at 5 launchable 1 -show launchable',
        'reachable valid publish and four-way launch after reset','model found')
    for n in (1,2,3):
        run('loader','-verify -tempinduct -seq 1 -maxsteps 6 -set-init-zero -prove safe 1',
            f'physical {n}P loader induction, reject absent processors',harts=n)
        run('loader','-seq 5 -set-at 1 reset 1 -set-at 5 launchable 1 -show launchable',
            f'physical {n}P full launch reachable','model found',harts=n)
    for name in ['sync','loader']:
        run(name,'-seq 2 -set-at 1 reset 1 -prove naive 1',
            name+' negative control produces a counterexample','FAIL')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--yosys',default='yosys')
    proofs(parser.parse_args().yosys)
