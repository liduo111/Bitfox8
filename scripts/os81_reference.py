"""Compare all Motion-4 hardware activations to the NumPy model."""
import argparse
import csv
from pathlib import Path
import subprocess
import sys

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
DUMP = ROOT/'generated/os81-capture'
sys.path.insert(0, str(ROOT/'experiments/motion'))
import evaluate as ref


def take(stream, label, expected):
    golden = np.ascontiguousarray(expected)
    if golden.itemsize > 1:
        golden = golden.astype('<i4')
    raw = stream.read(golden.nbytes)
    got = np.frombuffer(raw, golden.dtype).reshape(golden.shape)
    np.testing.assert_array_equal(got, golden, err_msg=label)
    return golden.size


def check():
    layers = ref.load()
    with (ROOT/'reports/motion-accuracy.csv').open(encoding='utf8') as f:
        truth = {(r['scene'], r['order']): r for r in csv.DictReader(f)}
    values = 0
    normal = 0
    for scene in ref.SCENES:
        pixels, labels = ref.clips(scene)
        for order in ('normal', 'reversed', 'repeat-first'):
            y = labels.copy()
            x = pixels
            if order == 'reversed':
                x = pixels[:, ::-1]
                y[:, 1:3] = 2-y[:, 1:3]
                y[:, 3] = 1-y[:, 3]
            elif order == 'repeat-first':
                x = np.repeat(pixels[:, :1], 4, axis=1)
            joint = 0
            with (DUMP/f'{scene}-{order}.bin').open('rb') as f:
                for start in range(0, 1152, 144):
                    a = slice(start, start+144)
                    take(f, 'device input', x[a])
                    take(f, 'host-only truth', y[a])
                    output = ref.infer(x[a], layers)
                    for key in ('h1', 'feature', 'packed', 'h3', 'h4', 'scores', 'prediction'):
                        values += take(f, f'{scene} {order} {start} {key}', output[key])
                    joint += (output['prediction'] == y[a]).all(1).sum()
                if f.read(1):
                    raise RuntimeError('unexpected hardware bytes')
            if int(truth[scene, order]['joint']) != joint:
                raise ValueError(f'{scene} {order} accuracy')
            if order == 'normal':
                normal += joint
            print(f'PASS {scene} {order} {joint}/1152')
    print(f'PASS {values} exact activations, scores and decisions in 13824 evaluations')
    print(f'PASS {normal}/4608 joint on normal clips, four renders of 1152 held-out trajectories')
    more = ref.infer(ref.clips('shade', count=19, first=139)[0], layers)
    for mode in ('cpu', 'serial', 'pipeline'):
        with (DUMP/(mode+'.bin')).open('rb') as f:
            for key in ('scores', 'prediction'):
                take(f, mode+' '+key, more[key])
            if f.read(1):
                raise RuntimeError('unexpected extra output')
    print('PASS CPU and both software schedules, 19 unpadded logical outputs each')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--reuse', action='store_true', help='read an existing port capture')
    opt = parser.parse_args()
    if not opt.reuse:
        subprocess.run(['node', 'sim/os81-capture.cjs'], cwd=ROOT, check=True)
    check()
