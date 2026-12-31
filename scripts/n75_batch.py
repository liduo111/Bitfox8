"""Replay the batch experiment or build its offline, data-only viewer."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import csv
import json
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
REPORT = ROOT / 'reports/n75-batch.csv'
GEN = ROOT / 'generated'
TRACE = GEN / 'n75-batch.csv'
PAGE = GEN / 'Bitfox8-V8.1-batch.html'
HEADER = ('count,macs,b32,g7,n75,warm,b32_io,g7_io,n75_io,warm_io,stream_io,'
          'warm_stream_io,early_bytes,issues,g7_waves,wave1,wave2,wave3,wave4,stream_core,warm_stream_core')


def sample(sizes):
    args = ['node', 'sim/n75-batch.cjs', *map(str, sizes)]
    text = subprocess.check_output(args, cwd=ROOT, encoding='utf8')
    lines = text.splitlines()
    assert lines[0] == HEADER and len(lines) == 1 + len(sizes)
    assert [int(s.split(',')[0]) for s in lines[1:]] == sizes
    return lines[1:]


def sweep(sizes, jobs):
    # Greedy balancing over both B32 execution time and fixed host setup.
    groups = [[] for i in range(min(jobs, len(sizes)))]
    for size in sorted(sizes, reverse=True):
        min(groups, key=lambda g: sum(g) + 40 * len(g)).append(size)
    with ThreadPoolExecutor(max_workers=jobs) as pool:
        data = [s for block in pool.map(sample, groups) for s in block]
    # The SDK log is compared byte for byte. Report verified groups in
    # ascending workload order regardless of worker completion order.
    for group in sorted(groups, key=sum):
        print('PASS B32, G7 × 4, N75 × 4,', sum(group), 'images in', len(group), 'batches', flush=True)
    return [HEADER] + sorted(data, key=lambda s: int(s.split(',')[0]))


def validate(lines, sizes):
    assert lines[0] == HEADER and len(lines) == len(sizes) + 1
    assert all(len(s.split(',')) == len(HEADER.split(',')) and
               all(x.isascii() and x.isdecimal() and str(int(x)) == x for x in s.split(','))
               for s in lines[1:])
    refs = json.loads((GEN / 'n75.json').read_text(encoding='utf8'))['jobs']
    for size, raw in zip(sizes, csv.DictReader(lines)):
        row = {k: int(v) for k, v in raw.items()}
        assert row['count'] == size and row['macs'] == 1776 * size
        assert row['issues'] == 30 * ((size + 15) // 16)
        assert 0 < row['issues'] <= row['warm'] < row['n75']
        assert row['macs'] <= row['issues'] * 1024
        waves = [row[f'wave{i}'] for i in range(1, 5)]
        assert row['g7'] == min(waves) and row['g7_waves'] == 1 + waves.index(min(waves))
        for name in ('b32', 'g7', 'n75', 'warm'):
            assert 0 < row[name] < row[name + '_io']
        for name in ('stream', 'warm_stream'):
            assert 0 < row[name + '_core'] < row[name + '_io']
        assert 0 <= row['early_bytes'] <= 48 * size
        if size <= 21:
            assert row['stream_io'] == row['n75_io'] and row['warm_stream_io'] == row['warm_io']
        if str(size) in refs:
            ref = refs[str(size)]
            for key, device in [('b32', 'cpu'), ('g7', 'gpu'), ('n75', 'npu'), ('warm', 'warm')]:
                assert (row[key], row[key+'_io']) == (ref[device]['cycles'], ref[device]['total'])
            assert waves == ref['waveSweep']
            if 'stream' in ref:
                assert row['stream_io'] == ref['stream']['total']


def main():
    p = argparse.ArgumentParser(description=__doc__)
    mode = p.add_mutually_exclusive_group()
    mode.add_argument('--run', action='store_true', help='run every size and save a candidate CSV')
    mode.add_argument('--smoke', action='store_true', help='rerun selected tails and stream thresholds')
    p.add_argument('--jobs', choices=range(1, 9), type=int, default=2)
    args = p.parse_args()
    sizes = json.loads(subprocess.check_output(['node', 'sim/n75-batch.cjs', '--sizes'], cwd=ROOT))
    assert sizes == sorted(set(sizes)) and sizes[0] == 1 and sizes[-1] == 2000
    if args.run:
        lines = sweep(sizes, args.jobs)
        validate(lines, sizes)
        TRACE.write_bytes(('\n'.join(lines) + '\n').encode())
        if not REPORT.exists():
            print('Review candidate', TRACE.name)
            return
        if TRACE.read_bytes() != REPORT.read_bytes():
            raise ValueError('New batch measurements differ from reviewed CSV')
    lines = REPORT.read_text(encoding='utf8').splitlines()
    validate(lines, sizes)
    if args.smoke:
        subset = [1, 10, 15, 16, 17, 21, 22, 32, 33, 64, 65, 128]
        expected = [lines[0]] + [lines[1 + sizes.index(n)] for n in subset]
        assert sweep(subset, args.jobs) == expected
    page = (ROOT / 'site/n75-batch.html').read_text(encoding='utf8')
    assert page.count('@@N75_BATCH@@') == 1
    PAGE.write_bytes(page.replace('@@N75_BATCH@@', '\n'.join(lines)).encode())
    print('PASS', PAGE.name, len(sizes), 'sizes,', sum(sizes), 'images with repeats')


if __name__ == '__main__':
    main()
