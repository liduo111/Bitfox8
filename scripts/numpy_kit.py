"""Package the N75 and M76 archives with a tested, offline NumPy reference."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from cartridges import NAME as CARDS

ROOT = Path(__file__).resolve().parents[1]
GEN = ROOT / "generated"
BASE = CARDS.removesuffix("-cartridges")
NAME = BASE + "-numpy"
README = """# Bitfox 8 · NumPy 独立校验 / Independent checks

[存储与互连 / M76](https://liduo111.github.io/Bitfox8/?lab=memory&v=7.6.0) · [神经网络 / N75](https://liduo111.github.io/Bitfox8/?lab=npu&v=7.6.0) · [Sources](https://github.com/liduo111/Bitfox8/tree/v7.6.0)

解开最外层压缩包，保持两个内层 ZIP 原样。在此文件夹中运行 `python check.py`。
需要 Python 3.10+、NumPy 和 Node.js 22 或 24。运行时可完全离线。脚本核对两份
SDK 的 SHA-256 后在临时目录展开，调用由 Verilog 生成的模型，读回并验证实际结果。

- 按种子 13 重建两个有符号矩阵，计算 `A @ B.T`，核对全部 16,384 个结果。
- 从相同输入重算 48,000 个隐藏值、20,000 个分数和 2,000 个类别。包括 16 张错例。
- 对每种任务，比较 M76 的两种阵列和六种路径。核对核心、含传输和包含配置的计时。
- 分别在默认外存和高延迟、随机暂停下对照 B32 合帧结果。
- 另有原 N75 的六组全连接、四组卷积和两种主机读回方式。

Unpack the outer ZIP only. Run `python check.py` in this folder with Python 3.10+,
NumPy and Node.js 22 or 24. Both SDKs remain zipped until their digests are verified.
All experiments run offline in temporary directories. Compare with `expected.log`.

The reference uses signed 64-bit accumulation, explicit INT32 wrap where needed,
fixed-point rounding, clipping, and direct spatial convolution with `einsum`.
It checks both the N75 compatibility runtime and 24 M76 runs across two arrays,
two workloads and six paths. It also reconstructs a full RGB frame from the two
exported fields and compares every pixel at two external latencies. Timing checks
compare observed RTL clocks with published rows. Python runtime is excluded.
"""


def sha(buf):
    return hashlib.sha256(buf).hexdigest()


def main():
    files = {"README.md": README.encode(), "check.py": (ROOT / "sim/numpy-check.py").read_bytes(),
             "numpy-export.cjs": (ROOT / "sim/numpy-export.cjs").read_bytes()}
    data = {"name": BASE}
    for kind in ("memory", "npu"):
        path = GEN / f"{BASE}-{kind}.zip"
        if not path.exists():
            script = "m76" if kind == "memory" else "n75"
            raise SystemExit(f"Run python scripts/{script}_kit.py first.")
        files[path.name] = path.read_bytes()
        data[kind] = sha(files[path.name])
    files["kits.json"] = (json.dumps(data, indent=2) + "\n").encode()
    with TemporaryDirectory(dir=GEN, prefix="numpy-kit-") as tmp:
        here = Path(tmp)
        for name, content in files.items():
            (here / name).write_bytes(content)
        result = subprocess.run([sys.executable, "check.py"], cwd=here, stdout=subprocess.PIPE, check=True)
        files["expected.log"] = result.stdout.replace(b"\r\n", b"\n")
        print(files["expected.log"].decode(), end="")
        files["SHA256SUMS"] = "".join(f"{sha(buf)}  {k}\n" for k,buf in sorted(files.items())).encode()
        archive = here / (NAME + ".zip")
        with ZipFile(archive, "w") as z:
            for k, buf in sorted(files.items()):
                info = ZipInfo(NAME + "/" + k, (2026, 12, 31, 0, 0, 0))
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                z.writestr(info, buf, compress_type=ZIP_DEFLATED)
        with ZipFile(archive) as z:
            assert not z.testzip()
            for k, buf in files.items():
                assert z.read(NAME + "/" + k) == buf
        archive.replace(GEN / archive.name)
    print("PASS", NAME + ".zip", len(files), "files")


if __name__ == "__main__":
    main()
