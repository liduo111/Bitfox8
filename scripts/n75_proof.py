"""Check the N75 shared-port protocol with the native Yosys SAT engine.

The ports check is a one-step transition property from arbitrary preference
bits. The bus proof includes an idle initial edge and uses temporal induction.
Three witnesses check reachability. Two negative controls affect temporary
copies only. No board, cell library or external solver is required.
"""
import argparse
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

ROOT = Path(__file__).resolve().parents[1]
RTL = 'rtl/bf_n75_ports.v'
HARNESS = 'sim/n75_formal.sv'
OBSERVE = 'proc; expose ' + ' '.join('bf_n75_bus/' + key for key in ('held', 'kind', 'got', 'returning'))


CONTROL = ('owned owner done resident reused fault flags m k n h abase wbase bbase ybase '
           'budget clocks live invalid invalid_layout launch cancel expired finished error clear')
ENDS = 'a_end w_end b_end y_end'
GOALS = ['safe', 'layout_ok', 'endpoints_ok', 'witnessed']


def control(goal, source='rtl/bf_n75.v'):
    def wires(keys):
        return ' '.join('bf_n75/' + k for k in keys.split())

    # Abstract the datapath response for the controller proof. Endpoint
    # arithmetic is proved separately and thus need not be re-solved for
    # every possible overlap. Cut internal signals BEFORE exposing them.
    cuts = {'safe': 'invalid', 'layout_ok': ENDS}
    script = (f'read_verilog -sv -lib rtl/bf_n75_core.v; read_verilog -sv {source}; '
              'proc; opt_clean; cutpoint bf_n75/c:engine; ')
    if goal in cuts:
        script += 'cutpoint ' + wires(cuts[goal]) + '; '
    script += (f'expose {wires(CONTROL + " " + ENDS)}; read_verilog -sv {HARNESS}; '
               'prep -top n75_control_proof -flatten; check -assert; delete -output ')
    return script + ' '.join('n75_control_proof/' + g for g in GOALS if g != goal) + '; opt_clean; '


def prove_control(tool):
    for goal, title in [('endpoints_ok', 'all descriptor byte lengths and wide endpoint sums'),
                        ('layout_ok', 'interval intersection, capacity and BXF9 acceptance')]:
        solve(tool, control(goal) + f'sat -verify -seq 1 -prove {goal} 1', 'SUCCESS',
              'N75 ' + title)
    solve(tool, control('safe') + 'sat -verify -tempinduct -seq 1 -maxsteps 4 -prove safe 1',
          'Induction step proven', 'N75 control induction, ownership, holds, deadline, faults, done and IRQ')
    # Reach a valid region, finish the first task, acknowledge and reuse.
    # The core's completion and error inputs remain unconstrained.
    writes = [(3, 8), (6, 8), (7, 65537), (8, 1), (10, 64), (12, 128), (3, 1),
              (0, 0), (3, 2), (3, 32), (0, 0)]
    seq = 'sat -seq 13 -set rst 0 -set relaunch 0 -set host 1 -set wr 1 -set cs 1 -set lanes 15'
    for t, (reg, value) in enumerate(writes, 2):
        seq += f' -set-at {t} regno {reg} -set-at {t} payload {value}'
    solve(tool, control('witnessed') + seq + ' -set-at 13 witnessed 1 -show witnessed',
          'SAT solving finished - model found', 'reachable witness, load, complete, acknowledge, reuse and IRQ')


def run(tool, path, kind, options, marker, title):
    script = (f'read_verilog -sv {path}; {OBSERVE}; read_verilog -sv {HARNESS}; '
              f'prep -top n75_{kind}_proof -flatten; check -assert; sat {options}')
    solve(tool, script, marker, title)


def solve(tool, script, marker, title):
    result = subprocess.run([tool, '-p', script], cwd=ROOT, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, encoding='utf8', errors='replace')
    if result.returncode or marker not in result.stdout:
        raise RuntimeError(title + '\n' + result.stdout[-2000:])
    print('PASS', title, flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--yosys', default='yosys')
    args = parser.parse_args()
    tool = args.yosys
    prove_control(tool)
    run(tool, RTL, 'ports', '-verify -seq 2 -prove-skip 1 -prove safe 1', 'SUCCESS',
        'N75 arbiter, arbitrary-state transition, four ports, ownership, payload, stalls and alternation')
    run(tool, RTL, 'bus', '-verify -tempinduct -seq 1 -maxsteps 4 -prove safe 1', 'Induction step proven',
        'N75 temporal induction, all masks, grant ordering, cancel, completion and 512-bit read data')
    for kind, depth, label in [('ports', 2, 'DMA to N75 on four contended ports'),
                               ('bus', 6, 'four separate read grants followed by a short write')]:
        run(tool, RTL, kind, f'-seq {depth} -set-at {depth} witnessed 1 -show witnessed',
            'SAT solving finished - model found', 'reachable witness, ' + label)
    (ROOT / 'generated').mkdir(exist_ok=True)
    original = (ROOT / RTL).read_text(encoding='utf8')
    with TemporaryDirectory(dir=ROOT / 'generated', prefix='n75-proof-') as td:
        mutant = Path(td) / 'mutant.v'
        for kind, depth, match, change, label in [
                ('ports', 2, 'selected[j]^accepted[j]', 'selected[j]', 'tie never changes owner'),
                ('bus', 4, 'saved<=part', 'saved<=~part', 'corrupt a held fragment')]:
            assert original.count(match) == 1
            mutant.write_text(original.replace(match, change), encoding='utf8')
            run(tool, mutant.relative_to(ROOT).as_posix(), kind,
                f'-seq {depth} -prove-skip 1 -prove safe 1 -show safe', 'model found: FAIL',
                'negative control found a counterexample, ' + label)


if __name__ == '__main__':
    main()
