"""Check the pinned FoxOS circuit or rebuild and cross-check the full system."""
import argparse
import subprocess
import sys
from m76_grid import ROOT, GEN, model, run

PY = sys.executable


def reference(key, *cmd):
    """Compare portable results only. Keep tool banners and local paths out of Git."""
    result = subprocess.run(cmd, cwd=ROOT, stdout=subprocess.PIPE)
    sys.stdout.buffer.write(result.stdout)
    sys.stdout.flush()
    result.check_returncode()
    output = b''.join(line+b'\n' for line in result.stdout.splitlines() if line.startswith(b'PASS '))
    name = 'os81-'+key+'.log'
    (GEN/name).write_bytes(output)
    if not output or output != (ROOT/'reports'/name).read_bytes().replace(b'\r\n', b'\n'):
        raise ValueError('Review the measured results in generated/'+name)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for key, help_text in [
        ('rebuild', 'resynthesize SYSTEM=1, ASYNC_DDR=0 and compile to WebAssembly'),
        ('stress', 'all time slices, tail cases, errors, policy and transport measurements'),
        ('search', 'repeat the 216-point development sweep'),
        ('numpy', 'check the held-out corpus and all accelerator intermediates'),
        ('proof', 'Yosys induction and counterexample tests for the timeline'),
        ('pins', 'compare qualified signals on each Icarus edge'),
        ('native', 'independent full-SoC Verilator runs and memory comparisons'),
        ('browser', 'build both offline entry points and test Chromium'),
        ('kit', 'extract and replay the portable SDK'),
        ('all', 'rebuild and run every verification suite')]:
        p.add_argument('--'+key, action='store_true', help=help_text)
    p.add_argument('--yosys', default='yosys')
    p.add_argument('--jobs', type=int, default=2, help='parallel native compilation jobs')
    p.add_argument('--reuse', action='store_true', help='reuse matching native objects')
    args = p.parse_args()
    if args.jobs <= 0:
        p.error('--jobs must be positive')
    GEN.mkdir(exist_ok=True)
    active = lambda k: args.all or getattr(args, k)
    if active('rebuild'):
        model('bf_q8_soc', 'sys81', 'os81')
    run('node', 'sim/os81-isa.cjs')
    for check in ('kernel', 'check', 'queues', 'duet', 'bench'):
        command = ['node', 'sim/os81-'+check+'.cjs']
        if active('stress'):
            reference(check, *command, '--stress')
        else:
            run(*command)
    run('node', 'sim/os81-cli.cjs')
    if active('search'):
        run('node', 'sim/os81-search.cjs')
    if active('numpy'):
        run(PY, 'experiments/motion/evaluate.py')
        reference('numpy', PY, 'scripts/os81_reference.py')
    if active('proof'):
        reference('proof', PY, 'scripts/os81_proof.py', '--yosys', args.yosys)
    if active('pins'):
        reference('pins', PY, 'scripts/os81_pins.py')
    if active('native'):
        reference('native', PY, 'scripts/q8_native.py', '--system', '--stress',
                  '--jobs', str(args.jobs), *(['--reuse'] if args.reuse else []))
    if active('browser'):
        run(PY, 'scripts/os81_page.py')
        run(PY, 'build.py')
        reference('ui', PY, 'sim/os81-ui.py')
    if active('kit'):
        reference('kit', PY, 'scripts/os81_kit.py')
    print('PASS FoxOS and FoxRT verification')


if __name__ == '__main__':
    main()
