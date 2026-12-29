"""Package a dependency-free Node SDK, extract it and run both targets."""
from pathlib import Path
import hashlib
import subprocess
from tempfile import TemporaryDirectory
import zipfile

ROOT=Path(__file__).resolve().parents[1]
GEN=ROOT/'generated'
from cartridges import NAME as CARDS
NAME=CARDS.removesuffix('-cartridges')+'-fox-compute'

def main():
    modules='fox-parse b32 b32-host fox2-check fox2-regs fox2-loops fox2-link fox2 xmem fabric-runs g7 g7-host g7-runs fox3-ir fox3 fox-compute fp-runs half mixed-runs fox-profile fox-blas fox-nn fox-gallery fox-offload'.split()
    paths=['site/'+k+'.js' for k in modules]
    paths+=['sim/library-host.cjs','reports/library-host.csv','reports/library-tuning.csv','guides/libraries.md']
    paths+=['tools/foxlab.cjs','sim/foxlab-cli.cjs']
    paths+=['sim/library-check.cjs','sim/library-reference.cjs','reports/libraries.csv']
    paths+=['sim/mixed-reference.cjs','sim/mixed-check.cjs','reports/mixed.csv']
    paths+=['sim/fp-reference.cjs','sim/fp-check.cjs','sim/compute-replay.cjs','reports/fp32.csv']
    paths+=['tools/fox3.cjs','generated/bitfox.wasm','reports/fox3.csv',
            'sim/fox3-check.cjs','sim/fox3-bench.cjs','experiments/digits/model.json','experiments/digits/test.bin']
    paths+=['site/'+k+'.g7' for k in ['vector','panels','fractal','digits']]
    paths+=sorted(p.relative_to(ROOT).as_posix() for pattern in ['site/*.fox3','site/lib/*.fox2'] for p in ROOT.glob(pattern))
    content={k:(ROOT/k).read_bytes() for k in paths}
    def node(root,*args):
        subprocess.run(['node',*args],cwd=root,check=True,stdout=subprocess.PIPE)
    with TemporaryDirectory(dir=GEN,prefix='sdk-') as temp:
        base=Path(temp)
        for p in sorted(ROOT.glob('site/*.fox3')):
            node(ROOT,'tools/fox3.cjs','build',str(p),'-o',str(base/p.stem))
        for p in sorted(base.iterdir()):
            content['images/'+p.name]=p.read_bytes()
        content['README.txt']=("""BITFOX 8    /    Fox Compute
解压后在当前目录运行以下命令。仅需 Node.js 22 或更高版本。
From this folder run with Node 22 or later. No package installation required.

node tools/fox3.cjs run site/dispatch.fox3 --host
node tools/fox3.cjs build site/panels.fox3 -o generated/panels
node sim/fox3-check.cjs --stress
node sim/fox3-bench.cjs
node sim/fp-check.cjs
node sim/mixed-check.cjs
node tools/foxlab.cjs dense --tune total -o generated/dense
node tools/foxlab.cjs mlp --tune total --b32 -o generated/mlp
node tools/foxlab.cjs classify -o generated/digits
node sim/library-check.cjs

The library CLI exports Fox, assembly, BFG7, input, matrix readback, logical
results, JSON counters and CSV windows. Start with guides/libraries.md or see
https://github.com/liduo111/Bitfox8/blob/main/guides/libraries.md

images/ contains the assembled kernels, instruction maps and the B32 driver.
程序由随包的 Verilog 电路模型执行。周期数据仅适用于这个模型和输入。
https://github.com/liduo111/Bitfox8/blob/main/guides/fox3.md
""").encode()
        content['SHA256SUMS.txt']=''.join(hashlib.sha256(v).hexdigest()+'  '+k+'\n' for k,v in sorted(content.items())).encode()
        archive=base/(NAME+'.zip')
        with zipfile.ZipFile(archive,'w') as f:
            for name,buf in sorted(content.items()):
                f.writestr(zipfile.ZipInfo(NAME+'/'+name,(2026,12,29,0,0,0)),buf,compress_type=zipfile.ZIP_DEFLATED)
        with zipfile.ZipFile(archive) as f:
            assert f.testzip() is None
            f.extractall(base)
        sdk=base/NAME
        node(sdk,'sim/fox3-check.cjs')
        node(sdk,'sim/fox3-bench.cjs')
        node(sdk,'sim/fp-check.cjs')
        node(sdk,'sim/mixed-check.cjs')
        node(sdk,'sim/library-check.cjs')
        node(sdk,'sim/foxlab-cli.cjs')
        node(sdk,'sim/library-host.cjs')
        for p in sorted((sdk/'site').glob('*.fox3')):
            node(sdk,'tools/fox3.cjs','build',str(p),'-o','generated/'+p.stem)
        for p in (sdk/'images').iterdir():
            assert p.read_bytes()==(sdk/'generated'/p.name).read_bytes(),p.name
        archive.replace(GEN/archive.name)
        print('PASS',archive.name,len(content),'files, both targets executed and images rebuilt')
if __name__=='__main__':main()
