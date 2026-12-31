"""Train a quantization-aware temporal network on original Motion-4 clips.

Run from any directory. The normal demonstration and chip tests consume a
frozen JSON file and never fit a model. Only the development set is scored
here. The four prediction heads share a trunk and two temporal layers.
"""
import argparse
import json
import os
from pathlib import Path
import subprocess

for key in ('OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS', 'OMP_NUM_THREADS'):
    os.environ[key] = '1'
import numpy as np

HERE = Path(__file__).resolve().parent
HEADS = (8, 3, 3, 2)
DIMENSIONS = [(256, 64), (64, 16), (64, 64), (64, 32), (32, 16)]
TRAIN, DEV = 811, 812
# Scale of hidden activations is 32. First layer input scale is 64.
# Weights use 128 except for the final, unbounded logit layer.
QW = (128, 128, 128, 128, 64)
QB = (8192, 4096, 4096, 4096, 2048)


def examples(seed, count, scene):
    data = subprocess.check_output(['node', HERE/'clips.cjs', str(seed), str(count), scene])
    records = np.frombuffer(data, dtype=np.uint8).reshape(count, 1028)
    return records[:, 4:], records[:, :4]


def rounded(value, scale, lo, hi):
    return np.clip(np.floor(value * scale + .5), lo, hi) / scale


def snapshot(params):
    return [(rounded(w, qw, -128, 127), rounded(b, qb, -2**31, 2**31 - 1))
            for (w, b), qw, qb in zip(params, QW, QB)]


def forward(pixels, layers):
    # The GPU packs all four observations of a feature next to each other.
    # Keep this transposition here, instead of permuting the exported weights.
    x = pixels.astype(np.float32).reshape(-1, 256) / 64
    tape = []
    for i, (w, b) in enumerate(layers):
        if i == 2:
            x = x.reshape(-1, 4, 16).transpose(0, 2, 1).reshape(-1, 64)
        y = x @ w + b
        tape.append((x, y))
        x = rounded(y, 32, 0, 127) if i != 4 else y
    return x, tape


def classify(logits, labels):
    start = 0
    correct = []
    grad = np.empty_like(logits)
    loss = 0
    for i, n in enumerate(HEADS):
        block = logits[:, start:start+n]
        hit = (np.arange(len(logits)), labels[:, i])
        correct.append(block.argmax(1) == labels[:, i])
        p = np.exp(block - block.max(1, keepdims=True))
        p /= p.sum(1, keepdims=True)
        loss -= np.log(p[hit].clip(1e-30)).mean()
        p[hit] -= 1
        grad[:, start:start+n] = p / len(logits)
        start += n
    ok = np.stack(correct)
    return grad, loss, [*ok.sum(1).tolist(), int(ok.all(0).sum())]


def gradients(g, tape, layers):
    # Straight-through rounding inside the valid activation range.
    for i in reversed(range(5)):
        x, y = tape[i]
        if i != 4:
            g *= (y > 0) & (y < 127/32)
        yield i, x.T @ g, g.sum(0)
        if i:
            g = g @ layers[i][0].T
        if i == 2:
            g = g.reshape(-1, 16, 4).transpose(0, 2, 1).reshape(-1, 16)


def export(path, layers, epoch, count, dev):
    model = dict(format='Motion-4.1', training=TRAIN, development=DEV, epoch=epoch,
                 trainingClips=count, devHits=dev, heads=HEADS, shifts=[8, 7, 7, 7],
                 layers=[dict(k=len(w), n=len(b), weights=np.rint(w.T*qw).astype(int).ravel().tolist(),
                              bias=np.rint(b*qb).astype(int).tolist())
                         for (w, b), qw, qb in zip(layers, QW, QB)])
    path.write_bytes((json.dumps(model, separators=(',', ':')) + '\n').encode())


def train(epochs, groups, output):
    rng = np.random.default_rng(81001)
    params = [(rng.normal(0, (1.7/k)**.5, (k, n)).astype('f'), np.full(n, .06, 'f'))
              for k, n in DIMENSIONS]
    first, second = [[(np.zeros_like(w), np.zeros_like(b)) for w, b in params] for _ in range(2)]
    count = groups * 144
    x, y = examples(TRAIN, count, 'train')
    valid, truth = examples(DEV, 12*144, 'train')
    print('Train', count, 'development', len(truth), flush=True)
    step = 0
    best = None
    for epoch in range(epochs):
        order = rng.permutation(count)
        lr = .00018 + .0018 * (1 + np.cos(np.pi*epoch/epochs))
        for pos in range(0, count, 288):
            batch = order[pos:pos+288]
            step += 1
            rate = np.float32(lr * (1-.999**step)**.5 / (1-.9**step))
            layers = snapshot(params)
            scores, tape = forward(x[batch], layers)
            g, _, _ = classify(scores, y[batch])
            for i, dw, db in gradients(g, tape, layers):
                for data, m, v, delta in zip(params[i], first[i], second[i], (dw, db)):
                    m *= .9
                    m += .1*delta
                    v *= .999
                    v += .001*delta*delta
                    data -= rate*m/(np.sqrt(v) + 1e-8)
                np.clip(params[i][0], -128/QW[i], 127/QW[i], out=params[i][0])
        layers = snapshot(params)
        _, loss, hits = classify(forward(valid, layers)[0], truth)
        rank = (hits[-1], sum(hits), -float(loss))
        if best is None or rank > best:
            best = rank
            export(output, layers, epoch+1, count, hits)
            print('epoch', epoch+1, 'development hits', hits, 'loss', round(float(loss), 5), flush=True)
    print('Best joint', best[0], '/', len(truth), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--epochs', type=int, default=72)
    parser.add_argument('--groups', type=int, default=288)
    parser.add_argument('--out', type=Path, default=HERE/'candidate.json')
    args = parser.parse_args()
    if args.epochs < 1 or not 1 <= args.groups <= 455:
        parser.error('positive epoch count and 1..455 complete groups required')
    train(args.epochs, args.groups, args.out)
