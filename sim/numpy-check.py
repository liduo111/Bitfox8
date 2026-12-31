"""Verify Bitfox 8 M76 and N75 exports against independent NumPy equations.

All execution and comparisons are offline. The bundled SDKs are verified before use.
Binary exports are little-endian. The reference accumulates in 64 bits and applies
32-bit wrap and ReLU only at the architectural boundaries.
"""

import csv
import hashlib
import json
from pathlib import Path
import shutil
import subprocess as sp
import tempfile
import zipfile

import numpy as np
from numpy.lib.stride_tricks import sliding_window_view

def check(a, b, what):
    np.testing.assert_array_equal(a, b, err_msg=what)


def verify_time(root, tag, task):
    # Published counts distinguish time in the accelerator and on the host bus.
    data = json.loads((root / "generated" / (tag + ".json")).read_text(encoding="utf8"))
    with (root / "reports/n75.csv").open(encoding="utf8", newline="") as csvfile:
        rows = {r["engine"]: r for r in csv.DictReader(csvfile) if r["task"] == task}
    for label, engine in [("stats", "N75"), ("streamed", "N75-stream")]:
        for key in (
            "cycles",
            "input",
            "run",
            "output",
            "total",
            "boot",
            "cold",
            "reads",
            "writes",
        ):
            check(data[label][key], int(rows[engine][key]), engine + " " + key)
    print(
        "PASS " + tag + " measured counters match the first-load and stream rows of n75.csv",
        flush=True,
    )


def compare(root, memory):
    gen = root / "generated"

    def cli(tag, *args):
        r = sp.run(
            ["node", "tools/n75.cjs", *args, "--stream", "-o", "generated/" + tag],
            cwd=root,
            text=True,
            capture_output=True,
            encoding="utf8",
            timeout=330,
        )
        if r.returncode:
            raise RuntimeError((r.stderr, r.stdout))
        print(r.stdout.strip().splitlines()[-1], flush=True)

    def get(tag, ext, dtype="<i4"):
        return np.fromfile(gen / (tag + "." + ext), dtype=dtype)

    # Recreate the signed operands separately from the JS fixture.
    cli("matrix", "matrix")
    verify_time(root, "matrix", "gemm-128")
    mat = get("matrix", "input", "i1").astype("i8").reshape(2, 128, 128)
    seed = 13

    def val():
        nonlocal seed
        seed = (seed * 1664525 + 1013904223) % (2**32)
        return seed >> 24

    check(mat.astype("i1").tobytes() == bytes(val() for i in range(32768)), True, "seed")
    expected = mat[0] @ mat[1].T
    for file in ("output", "stream.output"):
        check(get("matrix", file).reshape(128, 128), expected, "matrix " + file)
    print(
        "PASS independent NumPy signed matrix, input generator and 16384 INT32 results",
        flush=True,
    )
    # Check scores and hidden values even for predictions that miss the true label.
    model = json.loads((root / "experiments/digits/model.json").read_text(encoding="utf8"))
    images = (
        np.fromfile(root / "experiments/digits/test.bin", dtype="u1")
        .reshape(-1, 64)
        .astype("i8")
    )
    w = np.array(model["weights"], dtype="i8")
    b = np.array(model["bias"], dtype="i8")
    activation = np.clip((images @ w[:1536].reshape(24, 64).T + b[:24] + 256) // 512, 0, 127)
    scores = activation @ w[1536:].reshape(10, 24).T + b[24:]
    ids = scores.argmax(axis=1)
    assert (
        images.shape == (2000, 64) and np.count_nonzero(ids == np.arange(2000) // 200) == 1984
    )
    cli("digits", "digits", "2000")
    verify_time(root, "digits", "digits-2000")
    check(get("digits", "input")[:2], [0x39465842, 2000], "BXF9 header")
    check(get("digits", "input", "i1")[16:1792], w, "signed weights")
    check(get("digits", "input")[448:482], b, "bias")
    check(get("digits", "input", "i1")[2048:].reshape(-1, 64), images, "images")
    check(get("digits", "hidden", "u1").reshape(-1, 24), activation, "hidden")
    for file in ("output", "stream.output"):
        y = get("digits", file).reshape(-1, 12)
        check(y[:, :10], scores, "scores " + file)
        check(y[:, 10], ids, "ids " + file)
    print(
        "PASS independent NumPy inference, 48000 hidden activations, 20000 logits, 2000 classifications, 1984 correct",
        flush=True,
    )
    compare_memory(memory, expected, activation, scores, ids)
    # The first two biases force signed wrap in selected outputs.
    rng = np.random.Generator(np.random.PCG64(7500))

    def signed(*shape):
        return rng.integers(-128, 128, shape, dtype=np.int64)

    def raw(tensors):
        return {k: v.reshape(-1).tolist() for k, v in tensors.items()}

    checked = 0
    for i, (m, k, h, n, shift, relu) in enumerate(
        [
            (32, 256, 0, 128, 0, False),
            (111, 255, 63, 127, 9, True),
            (545, 147, 61, 133, 12, False),
            (1281, 256, 64, 158, 11, True),
            (17, 97, 5, 17, 0, False),
            (3, 1, 3, 3, 30, True),
        ]
    ):
        name = "linear" + str(i)
        a = signed(m, k)
        w = signed(h or n, k)
        b = rng.integers(-65536, 65536, h + n, dtype="i8")
        b[:2] = [2**31 - 1, -(2**31)]
        if i == 0:
            a[0, :] = w[0, :] = -128
            assert int(a[0] @ w[0]) == 4194304
        tensors = dict(a=a, w=w, bias=b)
        u = a @ w.T
        if h:
            w2 = signed(n, h)
            tensors["w2"] = w2
            hidden = np.clip(
                (u + b[:h] + ((1 << (shift - 1)) if shift else 0)).astype("i4") >> shift,
                0,
                127,
            )
            u = hidden.astype("i8") @ w2.T
        y = (u + b[h:]).astype("i4")
        if relu:
            y = np.maximum(0, y)
        shape = dict(m=m, k=k, h=h, n=n, shift=shift, bias=True, relu=relu)
        (root / "test.json").write_text(
            json.dumps(dict(kind="linear", shape=shape, tensors=raw(tensors)))
        )
        cli(name, "test.json")
        check(get(name, "i32").reshape(m, n), y, "linear " + name)
        if h:
            check(get(name, "hidden", "u1").reshape(m, h), hidden, "activation " + name)
        checked += m * n
    print(
        "PASS NumPy linear, signed wrap, saturation, rounding, awkward tails and tiling across XMEM,",
        checked,
        "words",
        flush=True,
    )
    checked = 0
    for i, (
        batch,
        height,
        width,
        channels,
        outputs,
        kh,
        kw,
        pad,
        stride,
        dilation,
    ) in enumerate(
        [
            (1, 17, 21, 3, 8, 3, 3, 1, 1, 1),
            (2, 32, 32, 8, 64, 3, 3, 1, 1, 1),
            (1, 23, 31, 5, 17, 3, 2, 2, 2, 2),
            (2, 11, 7, 16, 9, 1, 1, 0, 1, 1),
        ]
    ):
        a = signed(batch, height, width, channels)
        filters = signed(outputs, kh, kw, channels)
        bias = rng.integers(-1024, 1024, outputs, dtype="i8")
        img = np.pad(a, ((0, 0), (pad, pad), (pad, pad), (0, 0)))
        # Direct spatial convolution. The RTL driver instead packs tiles into GEMMs.
        patches = sliding_window_view(
            img, (1 + (kh - 1) * dilation, 1 + (kw - 1) * dilation), axis=(1, 2)
        )
        patches = patches[:, ::stride, ::stride, :, ::dilation, ::dilation]
        y = np.einsum("byxcij,oijc->byxo", patches, filters) + bias
        shape = dict(
            batch=batch,
            height=height,
            width=width,
            channels=channels,
            outputs=outputs,
            kh=kh,
            kw=kw,
            pad=pad,
            stride=stride,
            dilation=dilation,
        )
        (root / "test.json").write_text(
            json.dumps(
                dict(kind="conv2d", shape=shape, tensors=raw(dict(a=a, w=filters, bias=bias)))
            )
        )
        tag = "conv" + str(i)
        cli(tag, "test.json")
        check(get(tag, "i32").reshape(y.shape), y, tag)
        checked += y.size
    print(
        "PASS NumPy NHWC convolution, multiple images, stride, padding, dilation and bias,",
        checked,
        "words",
        flush=True,
    )


def compare_memory(root, matrix, activation, scores, ids):
    export = Path(__file__).with_name('numpy-export.cjs')
    sp.run(['node', str(export)], cwd=root, check=True, timeout=480)
    gen = root / "generated"
    with (root / "reports/m76-workloads.csv").open(encoding="utf8", newline="") as f:
        ref = {(r["engine"], r["task"], r["route"]): r for r in csv.DictReader(f)}
    seen = set()
    expected = {(width, task, route) for width in [16, 32] for task in ["matrix", "2000"]
                for route in ["axi", "tile", "ddr", "flow", "duplex", "slow"]}
    records = json.loads((gen / "captures.json").read_bytes())
    for rec in records:
        width, task, route = key = (rec["rows"], rec["task"], rec["route"])
        assert key in expected and key not in seen
        seen.add(key)
        row = ref["N75-R" + str(width), task, route]
        name = f"{width}-{task}-{route}"
        for counter in ("core", "window", "cold"):
            check(rec[counter], int(row[counter]), name + " " + counter)
        out = np.fromfile(gen / (name + ".int32"), dtype="<i4")
        if task == "matrix":
            check(out.reshape(128, 128), matrix, name)
        else:
            hidden = np.fromfile(gen / (name + ".hidden"), dtype="u1")
            check(hidden.reshape(-1, 24), activation, name + " hidden")
            y = out.reshape(2000, 12)
            check(y[:, :10], scores, name + " scores")
            check(y[:, 10], ids, name + " IDs")
            assert ((y[:, 11] >= 0) & (y[:, 11] <= rec["core"])).all()
    assert seen == expected
    print("PASS NumPy M76 R16/R32, 24 runs on six paths, output words, hidden activations and 72 timing fields", flush=True)

    def rgb(name):
        return np.fromfile(gen / name, dtype="u1").reshape(96, 159, 3)

    for latency in (24, 768):
        fields = rgb(f"fields-{latency}.rgb")
        output = rgb(f"frame-{latency}.rgb")
        # Reconstruction uses only the exported input fields.
        result = np.empty_like(fields)
        result[0::2], result[1::2] = np.split(fields, 2)
        assert np.count_nonzero(fields != result) > 20000
        check(output, result, f"M76 RGB888 latency {latency}")
    check(rgb("frame-24.rgb"), rgb("frame-768.rgb"), "stalled image")
    print("PASS NumPy M76 B32 field interleave, 15264 pixels at both latencies", flush=True)


def main():
    if not __debug__:
        raise SystemExit("Run without -O to enable all verification checks.")
    if not shutil.which("node"):
        raise SystemExit("Node.js 22 or higher is required on PATH.")
    base = Path(__file__).resolve().parent
    manifest = base / "kits.json"
    if not manifest.exists():
        raise SystemExit("Run python scripts/numpy_kit.py to prepare this checker and both SDKs.")
    data = json.loads(manifest.read_bytes())
    with tempfile.TemporaryDirectory(prefix="bitfox-") as tmp:
        folders = []
        for kind in ("npu", "memory"):
            sdk = base / (data["name"] + "-" + kind + ".zip")
            if hashlib.sha256(sdk.read_bytes()).hexdigest() != data[kind]:
                raise SystemExit("Unexpected digest for " + sdk.name)
            with zipfile.ZipFile(sdk) as z:
                z.extractall(tmp)
            folders.append(Path(tmp).resolve() / sdk.stem)
        # Both kits must describe identical neural network inputs.
        for path in ["experiments/digits/model.json", "experiments/digits/test.bin"]:
            assert (folders[0] / path).read_bytes() == (folders[1] / path).read_bytes()
        compare(*folders)
    print("PASS", data["name"], "NumPy verification")


if __name__ == "__main__":
    main()
