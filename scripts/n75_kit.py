"""Package the stand-alone N75 runtime and verify the extracted SDK."""
import hashlib
import json
import re
import sys
from pathlib import Path
import struct
import subprocess
from tempfile import TemporaryDirectory
import zipfile
from cartridges import NAME as CARDS

ROOT = Path(__file__).resolve().parents[1]
GEN = ROOT / 'generated'
NAME = CARDS.removesuffix('-cartridges') + '-npu'


def main():
    js = ('fox-parse fox2-check fox2-regs fox2-loops fox2-link fox2 b32 b32-host '
          'xmem fabric-runs n75 n75-host n75-tensors n75-vision n75-runs g7 g7-host g7-runs '
          'fox3-ir fox3 fp-runs half fox-profile fox-blas fox-nn').split()
    paths = ['site/' + f + '.js' for f in js]
    paths += ['site/n75.fox2', 'tools/n75.cjs', 'sim/n75-tensors.cjs', 'sim/n75-vision.cjs', 'sim/n75-vectors.cjs',
              'generated/bitfox.wasm', 'generated/n75.json', 'experiments/digits/test.bin',
              'experiments/digits/model.json', 'guides/n75.md', 'reports/n75.csv',
              'reports/n75-devices.csv', 'reports/xc7-npu.txt', 'reports/n75-scale.csv',
              'sim/n75.sv', 'sim/n75_array.sv', 'sim/nativen75.cpp', 'sim/native_n75.h',
              'sim/n75-check.cjs', 'sim/n75-bench.cjs', 'generated/g7.json',
              'site/panels.g7', 'site/batch.fox2', 'site/tiles.fox2', 'scripts/n75_summary.py',
              'reports/n75-array.log', 'reports/nativen75-test.log', 'reports/n75-native.log',
              'reports/n75-tensors.log', 'reports/n75-vision.log',
              'site/n75-batch.html', 'sim/n75-batch.cjs', 'scripts/n75_batch.py', 'reports/n75-batch.csv',
              'sim/n75_scope.sv', 'sim/n75-events.cjs', 'reports/n75-waves.json', 'reports/n75-waves.log',
              'scripts/n75_waves.py', 'scripts/n75_report.py', 'scripts/n75-waves.md',
              'sim/n75_formal.sv', 'scripts/n75_proof.py', 'reports/n75-proof.log',
              'reports/n75-check.log', 'reports/n75-bench.log']
    paths += sorted(p.relative_to(ROOT).as_posix() for pattern in
                    ['site/lib/*.fox2', 'site/*.fox3', 'examples/n75-*.json', 'rtl/bf_n75*.v']
                    for p in ROOT.glob(pattern))
    files = {name: (ROOT / name).read_bytes() for name in paths}
    files['README.txt'] = """BITFOX 8    /    N75
Node.js 22+ · 无需安装依赖 · No npm install needed

node tools/n75.cjs matrix -o generated/matrix
node tools/n75.cjs digits 2000 -o generated/digits
node tools/n75.cjs digits 2000 --stream -o generated/stream
node tools/n75.cjs examples/n75-dense.json -o generated/dense
node tools/n75.cjs examples/n75-conv.json -o generated/conv
node sim/n75-tensors.cjs --stress
node sim/n75-vision.cjs --stress
node sim/n75-check.cjs --stress
node sim/n75-bench.cjs --stress

单次提交会生成输入、输出、描述符、Fox 主程序和 BFX2 程序。
卷积由主机排列图像窗口，乘加、偏置与激活由 N75 执行。
解压后从当前目录运行命令。硬件协议和复现实验见 guides/n75.md。
最后一个命令实跑三颗处理器。省略 --stress 可改用已记录的长任务 B32 周期。
Single submissions produce XMEM buffers, a descriptor and a B32 program.
Tensor jobs include all per-launch counters. CPU-side packing is outside
the simulated clocks. The last command replays all three processors.
Omit --stress to use recorded B32 counts on long workloads.
With native Yosys installed, run python scripts/n75_proof.py for formal checks.
To capture every array size with Icarus and compare R16 against the web model, run
python scripts/n75_report.py --simulate --waves --jobs 2
node sim/n75-events.cjs
python scripts/n75_waves.py --pack
To compare selected batch sizes or regenerate the offline latency viewer, run
node sim/n75-batch.cjs 16 17 24 29 40 48
python scripts/n75_batch.py --smoke
For the complete SoC and CI, see the source tree.
https://github.com/liduo111/Bitfox8
""".encode()
    files['SHA256SUMS'] = ''.join(f'{hashlib.sha256(v).hexdigest()}  {k}\n'
                                  for k, v in sorted(files.items())).encode()
    with TemporaryDirectory(dir=GEN, prefix='n75-kit-') as tmp:
        base = Path(tmp)
        archive = base / (NAME + '.zip')
        with zipfile.ZipFile(archive, 'w') as z:
            for name, buf in sorted(files.items()):
                info = zipfile.ZipInfo(NAME + '/' + name, (2026, 12, 30, 0, 0, 0))
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                z.writestr(info, buf, compress_type=zipfile.ZIP_DEFLATED)
        with zipfile.ZipFile(archive) as z:
            assert z.testzip() is None
            z.extractall(base)
        sdk = base / NAME
        for name, buf in files.items():
            assert (sdk / name).read_bytes() == buf
        guide = sdk / 'guides/n75.md'
        for link in re.findall(r'\]\((\.\./[^)]+)\)', guide.read_text(encoding='utf8')):
            assert (guide.parent / link).is_file(), link
        for name, job in [('dense', ['examples/n75-dense.json']), ('conv', ['examples/n75-conv.json']),
                          ('matrix', ['matrix', '--stream']), ('digits', ['digits', '10'])]:
            out = sdk / 'generated' / name
            subprocess.run(['node', 'tools/n75.cjs', *job, '-o', out], cwd=sdk, check=True)
            meta = json.loads(out.with_suffix('.json').read_text(encoding='utf8'))
            if name == 'conv':
                assert meta['shape'] == [1, 4, 4, 2]
                direct = struct.unpack('<32i', out.with_suffix('.i32').read_bytes())
                assert direct[:4] == (12, 12, 12, 36)
            else:
                assert out.with_suffix('.bfx2').read_bytes()[:4] == b'BFX2'
                if name == 'matrix':
                    assert meta['streamed']['total'] < meta['stats']['total']
                    assert out.with_suffix('.stream.output').read_bytes() == out.with_suffix('.output').read_bytes()
                assert out.with_suffix('.output').stat().st_size == 4 * meta['descriptor']['words']
                if name == 'dense':
                    raw = struct.unpack('<32i', out.with_suffix('.output').read_bytes())
                    assert raw[:2] == (5, 8) and raw[16:18] == (15, -10)
        subprocess.run(['node', 'sim/n75-tensors.cjs'], cwd=sdk, check=True)
        subprocess.run(['node', 'sim/n75-vision.cjs'], cwd=sdk, check=True)
        subprocess.run(['node', 'sim/n75-check.cjs'], cwd=sdk, check=True)
        subprocess.run(['node', 'sim/n75-bench.cjs'], cwd=sdk, check=True)
        assert (sdk / 'generated/n75.csv').read_bytes() == files['reports/n75.csv']
        subprocess.run([sys.executable, 'scripts/n75_batch.py', '--smoke'], cwd=sdk, check=True)
        assert (sdk / 'generated/Bitfox8-V7.5-batch.html').read_bytes() == (ROOT / 'docs/n75-batch.html').read_bytes()
        archive.replace(GEN / archive.name)
        print('PASS', archive.name, len(files), 'files, CLI, B32, G7, N75, batch sweep, tensor plans, race vision and RTL')


if __name__ == '__main__':
    main()
