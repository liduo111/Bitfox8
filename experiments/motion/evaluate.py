"""Integer reference and held-out accuracy for the five Motion-4 stages."""
from pathlib import Path
import argparse
import csv
import io
import json
import subprocess
import numpy as np

HERE = Path(__file__).resolve().parent
TEST = 813
SCENES = ('clear', 'street', 'rain', 'shade')
SIZES = ((256, 64), (64, 16), (64, 64), (64, 32), (32, 16))


def load():
    model = json.loads((HERE/'model.json').read_bytes())
    assert model['format'] == 'Motion-4.1' and model['heads'] == [8, 3, 3, 2]
    assert model['training'] != model['development'] and TEST not in (model['training'], model['development'])
    assert model['shifts'] == [8, 7, 7, 7] and len(model['layers']) == 5
    layers = []
    for desc, (k, n) in zip(model['layers'], SIZES):
        assert (desc['k'], desc['n']) == (k, n)
        w = np.array(desc['weights'], 'i4').reshape(n, k)
        b = np.array(desc['bias'], 'i4').reshape(n)
        assert w.min() >= -128 and w.max() < 128
        layers.append((w, b))
    return layers


def clips(scene, count=1152, first=0, seed=TEST):
    raw = subprocess.check_output(['node', HERE/'clips.cjs', str(seed), str(count), scene, str(first)])
    records = np.frombuffer(raw, 'u1').reshape(count, 1028)
    assert records[:, 4:].max() < 128
    return records[:, 4:].copy().reshape(-1, 4, 256), records[:, :4].copy()


def infer(pixels, layers):
    # Keep every intermediate result for comparison with chip pins and XRAM.
    def linear(i, x):
        w, b = layers[i]
        return x.astype('i4') @ w.T + b

    def relu(x, shift=7):
        return ((x + (1 << (shift-1))) >> shift).clip(0, 127).astype('u1')

    h1 = relu(linear(0, pixels.reshape(-1, 256)), 8)
    feature = linear(1, h1)
    packed = relu(feature).reshape(-1, 4, 16).transpose(0, 2, 1).reshape(-1, 64)
    h3 = relu(linear(2, packed))
    h4 = relu(linear(3, h3))
    scores = linear(4, h4)
    prediction = np.stack([part.argmax(1) for part in np.split(scores, [8, 11, 14], 1)], 1)
    return dict(h1=h1, feature=feature, packed=packed, h3=h3, h4=h4,
                scores=scores, prediction=prediction.astype('u1'))


def report():
    layers = load()
    rows = []
    for scene in SCENES:
        x, y = clips(scene)
        assert set(np.unique(y, axis=0, return_counts=True)[1]) == {8}
        for variant in ('normal', 'reversed', 'repeat-first'):
            truth = y.copy()
            if variant == 'reversed':
                frames = x[:, ::-1]
                truth[:, 1:3] = 2 - truth[:, 1:3]
                truth[:, 3] = 1 - truth[:, 3]
            elif variant == 'repeat-first':
                # Counterfactual. Keep original labels, erase observed motion.
                frames = x[:, [0, 0, 0, 0]]
            else:
                frames = x
            out = infer(frames, layers)
            ok = out['prediction'] == truth
            rows.append((scene, variant, len(x), *ok.sum(0), ok.all(1).sum()))
    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator='\n')
    writer.writerow(('scene', 'order', 'clips', 'shape', 'horizontal', 'vertical', 'zoom', 'joint'))
    writer.writerows(rows)
    return buf.getvalue()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true')
    args = parser.parse_args()
    text = report()
    print(text, end='')
    target = HERE.parents[1]/'reports/motion-accuracy.csv'
    if args.write:
        target.write_bytes(text.encode())
    elif text != target.read_text('utf8'):
        raise ValueError('review changes to Motion-4 evaluation')
