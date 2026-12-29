"""Rebuild N75 scale and area data from independent test logs."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import csv
import io
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
GEN = ROOT / 'generated'
REPORTS = ROOT / 'reports'
SHAPES = {'128x128x0x128': ('matrix', 2097152), '2000x64x24x10': ('2000', 3552000)}


def run(lg, waves=False):
    binary = GEN / f'n75-r{lg}.vvp'
    files = sorted((ROOT / 'rtl').glob('bf_n75*.v'))
    scope = ['-s', 'capture', 'sim/n75_scope.sv'] if waves else []
    extra = [f'+waves=generated/waves/R{1 << lg}.vcd'] if waves else []
    subprocess.run(['iverilog', '-g2012', '-s', 'n75', f'-Pn75.LG={lg}', '-o', binary, *scope,
                    *files, 'sim/n75.sv'], cwd=ROOT, check=True)
    with (GEN / f'n75-r{lg}.log').open('wb') as log:
        subprocess.run(['vvp', binary, *extra], cwd=ROOT, check=True, stdout=log)


def scale():
    rows = []
    for lg in range(2, 6):
        lines = (GEN / f'n75-r{lg}.log').read_text(encoding='utf8').splitlines()
        passed = [line for line in lines if line.startswith('PASS R')]
        if len(passed) != 32:
            raise RuntimeError(f'Incomplete full R{1 << lg} sweep')
        for line in passed:
            fields = line.split()
            if fields[4] not in SHAPES:
                continue
            task, macs = SHAPES[fields[4]]
            stats = dict(zip(fields[5::2], map(int, fields[6::2])))
            r = 1 << lg
            assert fields[1] == f'R{r}' and stats['wait'] == 0
            cycles, steps = stats['cycles'], stats['steps']
            lower_bound = (stats['reads'] + stats['writes'] + 3) // 4
            assert cycles >= max(steps, lower_bound)
            rows.append([task, r, stats['warm'], r * 64, macs, cycles, steps, stats['reads'],
                         stats['writes'], lower_bound, f'{macs / cycles:.6f}', f'{steps / cycles:.6f}',
                         f'{macs / (r * 64 * cycles):.6f}'])
    assert len(rows) == 16
    out = io.StringIO()
    table = csv.writer(out, lineterminator='\n')
    table.writerow('task,rows,reuse,peak_mac,macs,cycles,steps,reads,writes,bank_floor,mac_per_clock,issue_fraction,useful_fraction'.split(','))
    table.writerows(rows)
    return out.getvalue()


def mapped(path):
    result = {}
    for block in path.read_text(encoding='utf8').strip().split('\n\n')[1:]:
        key, script, version, lc, *lines = block.splitlines()
        if 'synth_xilinx -family xc7' not in script or not version.startswith('Yosys '):
            raise RuntimeError('Expected ABC9 xc7 stats for ' + key)
        counts = {k: int(v) for k, v in (line.split() for line in lines)}
        def total(pattern):
            return sum(v for k, v in counts.items() if re.fullmatch(pattern, k))
        result[key] = dict(lc=int(lc.split()[-1]), lut=total('LUT[1-6]'), ff=total('FD.*'),
                           dsp=total('DSP48.*'), bram36=total('RAMB36.*'), bram18=total('RAMB18.*'),
                           ram32=total('RAM32M'), ram64=total('RAM64M'))
    expected = ['bitfox32', 'bf_g7'] + [f'bf_n75-r{1<<lg}' for lg in range(2, 6)] + ['bf_b32_soc']
    assert list(result) == expected
    for lg in range(2, 6):
        unit = result[f'bf_n75-r{1<<lg}']
        assert unit['dsp'] == (32 << lg) and unit['bram36'] == 8
    return result


def combined(reports):
    data = mapped(reports / 'xc7-npu.txt')
    with (reports / 'n75-scale.csv').open(encoding='utf8') as stream:
        rows = list(csv.DictReader(stream))
    for row in rows:
        r = int(row['rows'])
        assert r in (4, 8, 16, 32)
        unit = data[f'bf_n75-r{r}']
        key = row['task']+('-warm' if int(row['reuse']) else '')
        assert key not in unit
        unit[key] = int(row['cycles'])
        unit[key+'-floor'] = int(row['bank_floor'])
    assert len(rows) == 16
    bench = json.loads((GEN / 'n75.json').read_text(encoding='utf8'))
    for key in ['matrix', '2000']:
        for which, suffix in [('npu', ''), ('warm', '-warm')]:
            assert data['bf_n75-r16'][key+suffix] == bench['jobs'][key][which]['cycles']
    return data


def devices(reports):
    data = combined(reports)
    bench = json.loads((GEN / 'n75.json').read_text(encoding='utf8'))
    output = io.StringIO()
    writer = csv.writer(output, lineterminator='\n')
    writer.writerow(['module', 'estimated_lc', 'lut1_to_6', 'ff', 'dsp48', 'ramb36', 'ramb18', 'ram32m', 'ram64m',
                     *[f'{name}_{stat}' for name in ('gemm128','digits2000')
                       for stat in ('cycles','mac_per_clock','mac_per_clock_dsp','mac_per_clock_klc')]])
    for name, unit in data.items():
        values = [name] + [unit[k] for k in ('lc','lut','ff','dsp','bram36','bram18','ram32','ram64')]
        for key in ('matrix','2000'):
            work = bench['jobs'][key]
            if name == 'bf_b32_soc':
                values += [''] * 4
                continue
            chip = {'bitfox32':'cpu','bf_g7':'gpu'}.get(name)
            time = work[chip]['cycles'] if chip else unit[key]
            rate = work['macs'] / time
            values.extend([time, f'{rate:.6f}', f'{rate/unit["dsp"]:.6f}', f'{rate*1000/unit["lc"]:.6f}'])
        writer.writerow(values)
    return output.getvalue()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--simulate', action='store_true', help='regenerate four Icarus logs')
    parser.add_argument('--from-logs', action='store_true', help='use generated/n75-r{2..5}.log')
    parser.add_argument('--waves', action='store_true', help='record final matrix and inference windows during --simulate')
    parser.add_argument('--jobs', type=int, choices=range(1, 5), default=1, help='independent Icarus jobs')
    args = parser.parse_args()
    if args.waves and not args.simulate:
        parser.error('--waves requires --simulate')
    if args.waves:
        (GEN / 'waves').mkdir(parents=True, exist_ok=True)
    if args.simulate:
        subprocess.run(['node', 'sim/n75-vectors.cjs'], check=True, cwd=ROOT)
        # Every build has its own VVP, log and optional VCD. Only the
        # input vector file is shared, and it is read-only after generation.
        with ThreadPoolExecutor(max_workers=args.jobs) as pool:
            jobs = [pool.submit(run, i, args.waves) for i in (5, 4, 3, 2)]
            for job in jobs:
                job.result()
    if args.simulate or args.from_logs:
        summary = scale()
        (GEN / 'n75-scale.csv').write_bytes(summary.encode())
        print(summary, end='')
    else:
        result = devices(REPORTS)
        (GEN / 'n75-devices.csv').write_bytes(result.encode())
        print(result, end='')
