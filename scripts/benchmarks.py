"""Build a reproducible Fox 2 comparison kit, then execute the extracted kit."""
import hashlib
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import zipfile
from cartridges import ROOT, GEN, NAME as CARDS

NAME=CARDS.removesuffix('-cartridges')+'-benchmarks'
README="""BITFOX 8    /    FOX 2.0    /    B32

在 Fox 2.0 中打开 ridge/ridge.fox2 或 matrix/matrix.fox2 可编辑完整程序。
每个目录里还有七份 .b32 源码和对应的 .bfx2 卡带，装入后按「继续」。
Use Open (打开文件) in Fox 2.0. Load .fox2 to edit, .b32 to inspect assembly
or .bfx2 to run an image. Press 继续 to start after import. Use 性能对比
to compare the original suite and 本机复测 to rerun the three DOT8 leaders.

handScalar   V6.6 标量手写汇编 / Scalar MAC
hand         V6.6 四路手写汇编 / DOT8
tuned        新的手写展开与分块 / Unrolled layers or four-column tile
plain        Fox 2 --no-opt
scalar       Fox 2 --scalar
compact      Fox 2 --compact
fast         Fox 2 default

summary.csv 和 stats.json 保存 CPU 周期、指令、访存、栈和程序大小。
赛车取 475 次决策的平均值。完整 CPU 时间截至第 476 次 SHOW。
矩阵以第 13 号种子生成两份 INT8 输入。计算计时排除生成输入的时间。
matrix/C.csv 是 32 行、每行 32 项的有符号结果。
每份编译产物附有 .map.json，记录指令与源码行的对应关系。

Counts are simulated B32 clocks. Inference includes feature extraction
through the return of the selected action. Matrix timing excludes input
generation. Total clocks include initialization through the last SHOW
or HLT. Exclude upload, rendering and presentation. Code bytes exclude
the 12-byte BFX2 header. See guides/fox2.md in the matching source tree.

请在对应版本的完整工程根目录运行 / Run from the matching source root
node /path/to/unpacked-kit/verify.cjs
node sim/fox2-bench.cjs --video
"""

def main():
    GEN.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=GEN,prefix='bench-') as temp:
        pack=Path(temp)/NAME
        pack.mkdir()
        tool=ROOT/'sim/fox2-pack.cjs'
        subprocess.run(['node',tool,'--build',pack],cwd=ROOT,check=True)
        (pack/'verify.cjs').write_bytes(tool.read_bytes())
        (pack/'README.txt').write_bytes(README.encode())
        files=sorted(p for p in pack.rglob('*') if p.is_file())
        digest=''.join(hashlib.sha256(p.read_bytes()).hexdigest()+'  '+p.relative_to(pack).as_posix()+'\n' for p in files)
        (pack/'SHA256SUMS.txt').write_bytes(digest.encode())
        files.append(pack/'SHA256SUMS.txt')
        archive=pack.parent/(NAME+'.zip')
        with zipfile.ZipFile(archive,'w') as z:
            for p in files:
                info=zipfile.ZipInfo(p.relative_to(temp).as_posix(),(2026,12,29,0,0,0))
                info.compress_type=zipfile.ZIP_DEFLATED
                z.writestr(info,p.read_bytes())
        unpack=pack.parent/'unpacked'
        with zipfile.ZipFile(archive) as z:
            assert z.testzip() is None
            z.extractall(unpack)
        for p in files:assert (unpack/p.relative_to(temp)).read_bytes()==p.read_bytes()
        subprocess.run(['node',unpack/NAME/'verify.cjs'],cwd=ROOT,check=True)
        archive.replace(GEN/archive.name)
        print('PASS',archive.name,len(files),'files, 14 executable BFX2 controls')

if __name__=='__main__':main()
