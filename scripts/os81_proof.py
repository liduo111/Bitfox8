"""Yosys SAT checks for the FoxRT hardware handoff."""
import argparse
from pathlib import Path
import os
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def proofs(tool):
    env = os.environ.copy()
    suite = Path(tool).parent.parent
    if os.name == 'nt' and Path(tool).is_absolute() and (suite/'lib').is_dir():
        env['PATH'] = os.pathsep.join([str(suite/'lib'), str(Path(tool).parent), env['PATH']])

    def check(label, goal, expect):
        script = ('read_verilog -sv rtl/bf_rt81.v sim/os81_formal.sv; '
                  'prep -top timeline_proof -flatten; opt_clean; check -assert; sat '+goal)
        r = subprocess.run([tool, '-p', script], env=env, cwd=ROOT, stdout=subprocess.PIPE,
                           stderr=subprocess.STDOUT, encoding='utf8', errors='replace')
        if r.returncode or expect not in r.stdout:
            raise RuntimeError(label+'\n'+r.stdout[-1600:])
        print('PASS', label, flush=True)

    check('FoxRT induction, configuration, cursor, poison, exclusive bounds and notification',
          '-verify -tempinduct -seq 1 -maxsteps 5 -set-init-zero -prove forwarding 1',
          'Induction step proven')
    steps = '-seq 6 -set-at 1 reset 1 -set-at 4 stalled 1 '
    check('reachable stall, later same-row read and notification',
          steps+'-set-at 6 escaped 1 -set-at 4 read_block 4095 -set-at 6 read_block 4095 '
          '-set-at 4 published 4095 -set-at 6 published 4096 -show escaped', 'model found')
    check('negative control, inclusive read would accept a missing row',
          '-seq 4 -set-at 1 reset 1 -prove naive 1', 'FAIL')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--yosys', default='yosys')
    proofs(parser.parse_args().yosys)
