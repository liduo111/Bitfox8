"""Build a reproducible Fox 2 comparison kit, then execute the extracted kit."""
import csv
import hashlib
import json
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
The matrix comparison also replays the dynamic buffer cartridge.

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
ridge/updates.csv 逐次列出决策、四项分数及各版本的决策和更新周期。
第一行是初始化。每次更新包含本次决策。第 30 次决策在第 31 次更新中。
matrix/stores.csv 给出每个结果写回 SRAM 时距第一次读计时器的周期数。
行列从 0 开始。buffers 对应卡带包的 21 号动态矩阵，单独比较写回时间。
layout/ 里的两个 31 × 31 Fox 程序读取同样的数据。在工作台打开文件后点继续，
比较按行紧密存放与补零到 32 列的差距。补零版只看结果左上角 31 × 31。
layout/costs.csv 列出 16 个种子下的准备、计算和总周期。
每份编译产物附有 .map.json，记录指令与源码行的对应关系。

ridge/updates.csv includes scores and clocks for each call. The first
update initializes the race. Each other update includes one decision.
matrix/stores.csv uses zero-based coordinates. Each store time is the
write retirement clock minus the first CYCLES read. The buffers column
comes from runtime cartridge 21 in the separate cartridge collection.
Open layout/dense31.fox2 and layout/pad31.fox2 to compare two ways to
store the same 31 x 31 product. Press 继续 after opening each source.
Only the top left 31 x 31 outputs are used in the padded version.
layout/costs.csv includes full program costs for 16 input seeds.

Counts are simulated B32 clocks. Inference includes feature extraction
through the return of the selected action. Matrix timing excludes input
generation. Total clocks include initialization through the last SHOW
or HLT. Exclude upload, rendering and presentation. Code bytes exclude
the 12-byte BFX2 header. See guides/fox2.md in the matching source tree.

请在对应版本的完整工程根目录运行 / Run from the matching source root
node /path/to/unpacked-kit/verify.cjs
node sim/fox2-bench.cjs --video
"""

def check_tables(folder):
    """Recompute signed products and actions independently of the JS exporter."""
    def rows(name):
        with (folder/name).open(encoding='utf8',newline='') as src:
            return list(csv.DictReader(src))
    stats=json.loads((folder/'stats.json').read_bytes())
    summary=rows('summary.csv')
    updates=rows('ridge/updates.csv')
    stores=rows('matrix/stores.csv')
    assert len(summary)==14 and len(updates)==476 and len(stores)==1024
    assert not updates[0]['decision'] and not updates[0]['action']
    for row in summary:
        program,mode=row['program'],row['mode']
        expected=stats[program][mode]
        assert int(row['cycles_in_windows'])==expected['kernel']
        assert int(row['total_cycles'])==expected['cycles']
        if program=='ridge':
            assert not updates[0][mode+'_decision']
            assert int(updates[0][mode+'_update'])==expected['first']
            costs=[int(u[mode+'_decision']) for u in updates[1:]]
            assert (min(costs),max(costs),sum(costs))==(expected['min'],expected['max'],expected['kernel'])
            assert sum(int(u[mode+'_update']) for u in updates)==expected['cycles']
    for n,u in enumerate(updates[1:],1):
        assert int(u['update'])==n+1 and int(u['decision'])==n
        choices=[int(u[k]) for k in ('left','straight','right')]
        turn=choices.index(max(choices))
        assert int(u['action'])==[1,0,2][turn]+(16 if int(u['boost'])>0 else 0)
    limits={mode:v['kernel'] for mode,v in stats['matrix'].items()}
    limits['buffers']=json.loads((GEN/'fox2-runtime.json').read_bytes())['buffers']['elapsed']
    for mode,limit in limits.items():
        clocks=[int(c[mode+'_store']) for c in stores]
        assert len(set(clocks))==1024 and 0<min(clocks)<=max(clocks)<=limit
    seed=13
    inputs=[]
    for _ in range(2048):
        seed=(1664525*seed+1013904223)&0xffffffff
        byte=seed>>24
        inputs.append(byte-256 if byte>=128 else byte)
    for n,c in enumerate(stores):
        r,k=divmod(n,32)
        assert (int(c['row']),int(c['col']))==(r,k)
        assert int(c['value'])==sum(inputs[r*32+i]*inputs[1024+k*32+i] for i in range(32))
    print('PASS Python replay of 475 signed actions, 14 totals, 1024 products and 8192 store time bounds')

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
        check_tables(unpack/NAME)
        archive.replace(GEN/archive.name)
        print('PASS',archive.name,len(files),'files, 14 executable BFX2 controls')

if __name__=='__main__':main()
