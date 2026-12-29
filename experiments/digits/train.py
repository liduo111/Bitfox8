"""Train the offline B32 digit demo with original synthetic strokes only.

The saved split is separate from training and calibration. Normal source
builds and tests do not need Python packages or a network connection.
"""
import argparse
import json
import math
import os
from pathlib import Path

for name in ('OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS', 'MKL_NUM_THREADS'):
    os.environ[name] = '1'
import numpy as np

HERE = Path(__file__).resolve().parent
CART = HERE.parents[1] / 'site' / 'digits.fox2'
BOUNDARY = '// Generated tables / experiments/digits/train.py'
# Pen paths in the same 0..8 square as the browser. Each item is a
# collection of possible glyphs, with '|' denoting a lifted pen.
GLYPHS = [
    ['4,1 2.6,1.3 1.8,2.6 1.7,5 2.4,6.5 4,7 5.4,6.5 6.2,5 6.2,3 5.5,1.6 4,1',
     '4,1 2.5,1 2,2.3 2,5.8 3,7 5.2,6.9 6,5.5 6,2.2 5,1 4,1'],
    ['2.5,2.4 4,1 4,7|2,7 6,7', '4,1 4,7', '2.1,2.3 4.3,1 4.3,7'],
    ['1.7,2.4 2.7,1.2 4.7,1 6,2 5.8,3.2 1.6,7 6.5,7',
     '1.8,1.5 3,1 5,1 6,1.8 6,3 2.1,6.9 6.2,7'],
    ['2,1.6 3.8,1 5.4,1.3 6,2.5 5.4,3.5 3.5,4 5.5,4.3 6.2,5.5 5.3,6.9 3,7 1.8,6.3',
     '2,1 6,1 3.7,3.8 5.7,4.2 6,5.5 5.2,6.8 3,7 2,6.2'],
    ['5.3,7 5.3,1 1.2,5 6.9,5', '2.4,1 1.4,4.8 6.6,4.8|5.4,1 5.4,7'],
    ['6.1,1 2.1,1 1.9,3.8 4,3.3 5.7,3.8 6.2,5.4 5.5,6.6 3.8,7 2,6.4',
     '6,1 2,1 2,3.8 5,3.8 6,4.8 6,6 5,7 2,7'],
    ['5.6,1.1 4,1 2.5,2.1 1.8,4.2 2,6 3.1,7 5.2,6.8 6.1,5.3 5.3,4 3.8,3.6 2,4.5',
     '5.5,1 2.8,3.3 2,4.8 2.1,5.9 3,7 5,7 6,6 6,4.7 5.2,3.9 3.2,3.8 2,4.8'],
    ['1.5,1.2 6.5,1.2 3,7', '1.6,1 6.4,1 3.3,7|2.4,4.1 6,4.1'],
    ['4,4 2.4,3 2.2,2 3.4,1 5.1,1 6,2.2 5.6,3.3 2.4,4.7 1.8,5.9 3.1,7 5,7 6.2,5.9 5.6,4.7 4,4',
     '3.8,4 2,3 2.2,1.8 3,1 5.1,1 6,2 5.8,3.1 4.2,4 2.3,4.4 1.9,5.8 2.7,7 5.2,7 6.3,5.8 5.8,4.5 3.8,4'],
    ['6.1,3.5 5.6,1.9 4.7,1 3,1.1 1.8,2.4 2.3,3.8 3.7,4.4 6.1,3.5 5.6,5.7 3.5,7',
     '5.9,3.7 5.8,1.2 3.9,1 2.3,1.5 1.8,2.9 2.7,4 4.2,4.3 5.9,3.3 5.9,7']
]


def strokes(s):
    return [np.array([p.split(',') for p in path.split()], dtype=np.float64) - 4
            for path in s.split('|')]


def examples(n, seed=None):
    """Return n synthetic examples per class, rasterized at pixel centers."""
    rng = np.random.default_rng(seed or 0)
    grid = np.stack(np.meshgrid(np.arange(8), np.arange(8)), axis=-1).reshape(64, 2) + .5
    xs, ys = [], []
    for label, variants in enumerate(GLYPHS):
        for v, glyph in enumerate(variants if seed else variants[:1]):
            batch = len(range(v, n, len(variants))) if seed else n
            angle = rng.uniform(-.22, .22, batch) if seed else np.zeros(batch)
            c, s = np.cos(angle), np.sin(angle)
            m = np.array([[c, -s], [s, c]]).transpose(2, 0, 1)
            center = np.full((batch, 1, 2), 4.)
            radius = np.full((batch, 1), .63)
            if seed:
                m *= rng.uniform([.72, .78], [1.19, 1.11], (batch, 1, 2))
                m[:, 0, 1] += rng.uniform(-.2, .2, batch)
                center += rng.uniform([-.75, -.52], [.75, .52], (batch, 1, 2))
                radius = rng.uniform(.46, .87, (batch, 1))
            distance = np.full((batch, 64), 999.)
            for path in strokes(glyph):
                points = path @ m.transpose(0, 2, 1) + center
                if seed:
                    points += rng.normal(0, .18, points.shape)
                for k in range(len(path) - 1):
                    v = points[:, k+1:k+2] - points[:, k:k+1]
                    d = grid - points[:, k:k+1]
                    t = np.clip((d*v).sum(2) / np.maximum((v*v).sum(2), 1e-10), 0., 1.)
                    distance = np.minimum(distance, ((d - v*t[:, :, None])**2).sum(2))
            x = np.clip(radius + .5 - np.sqrt(distance), 0., 1.)
            if seed:
                x += rng.normal(0., .022, x.shape)
            xs.append(np.rint(np.clip(x, 0., 1.)*63).astype(np.uint8))
            ys.extend([label]*batch)
    return np.concatenate(xs), np.array(ys)


def fit(x, labels):
    rng = np.random.default_rng(6803)
    x = x / 63.
    y = np.eye(10)[labels]
    w1, b1 = rng.normal(0., .17, (64, 24)), np.zeros(24)
    w2, b2 = rng.normal(0., .25, (24, 10)), np.zeros(10)
    params = (w1, b1, w2, b2)
    first, second = [list(map(np.zeros_like, params)) for _ in range(2)]
    step = 0
    for epoch in range(36):
        order = rng.permutation(len(y))
        lr = .008 if epoch < 25 else .002
        for ix in order.reshape(-1, 100):
            step += 1
            h = np.maximum(0., x[ix] @ w1 + b1)
            z = h @ w2 + b2
            p = np.exp(z - z.max(1, keepdims=True))
            dz = (p / p.sum(1, keepdims=True) - y[ix]) / len(ix)
            dh = (dz @ w2.T) * (h > 0)
            for i, grad in enumerate((x[ix].T @ dh, dh.sum(0), h.T @ dz, dz.sum(0))):
                first[i] = .9 * first[i] + .1 * grad
                second[i] = .999 * second[i] + .001 * grad**2
                params[i][:] -= lr * first[i] / (1 - .9**step) / (
                    np.sqrt(second[i] / (1 - .999**step)) + 1e-8)
    # Symmetric per-layer weight scales. Derive the right shift from
    # training activations only. B32 uses signed INT8 and 32-bit sums.
    s1, s2 = [math.floor(127 / np.abs(w).max()) for w in (w1, w2)]
    scale = 63*s1
    shift = max(1, math.ceil(math.log2(np.quantile(x @ w1 + b1, .999)*scale/127)))
    return dict(shift=shift, weights=np.rint(w1.T*s1).astype(int).ravel().tolist() +
                np.rint(w2.T*s2).astype(int).ravel().tolist(),
                bias=np.rint(b1*scale).astype(int).tolist() +
                np.rint(b2*s2*scale / (1 << shift)).astype(int).tolist())


def quantized(model, x):
    w, b, shift = np.array(model['weights']), np.array(model['bias']), model['shift']
    h = x @ w[:1536].reshape(24, 64).T + b[:24]
    h = np.clip((h + (1 << (shift-1))) >> shift, 0, 127)
    return (h @ w[1536:].reshape(10, 24).T + b[24:]).argmax(1)


def tables(model):
    def decl(ty, name, data, group=16):
        lines = [', '.join(map(str, data[i:i+group])) for i in range(0, len(data), group)]
        return f'{ty} {name}[{len(data)}] = {{\n    ' + ',\n    '.join(lines) + '\n};\n'
    return (BOUNDARY + '\nconst u32 SHIFT = ' + str(model['shift']) + ';\n' +
            decl('i8', 'pixels', model['examples'][7], 8) +
            decl('i8', 'weights', model['weights']) + decl('i32', 'bias', model['bias'], 8))


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--write', action='store_true', help='replace the trained assets')
    options = ap.parse_args()
    model = fit(*examples(1000, 6801))
    canonical, targets = examples(1)
    model['examples'] = canonical.tolist()
    x, y = examples(200, 6802)
    pred = quantized(model, x)
    counts = np.zeros((10, 10), dtype=int)
    np.add.at(counts, (y, pred), 1)
    model['confusion'] = counts.tolist()
    print(f'INT8 {np.trace(counts)}/{len(x)} held-out synthetic glyphs, shift {model["shift"]}')
    if not np.array_equal(quantized(model, canonical), targets):
        raise ValueError('a canonical input failed')
    src = CART.read_text(encoding='utf-8').split(BOUNDARY)[0]
    for path, data in [
            (HERE / 'model.json', (json.dumps(model, separators=(',', ':')) + '\n').encode()),
            (HERE / 'test.bin', x.tobytes()),
            (CART, (src + tables(model)).encode())]:
        if options.write:
            path.write_bytes(data)
        if path.read_bytes() != data:
            raise ValueError('retraining differed at ' + path.name)
    print('PASS model, independent split and Fox tables')


if __name__ == '__main__':
    main()
