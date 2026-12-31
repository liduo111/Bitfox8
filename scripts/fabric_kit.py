"""Pack actual samples from sim/xmem-workloads.cjs --stress, then check the extracted archive."""
import hashlib
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import zipfile

ROOT = Path(__file__).resolve().parents[1]
GEN = ROOT/'generated'
NAME = 'Bitfox8-V8.0-fabric'
DOC = """BITFOX 8  /  V8.0   ·   shared-memory experiment kit
解压后在此目录运行 python verify.py。无需安装第三方包或 HDL 工具。
Run python verify.py after extracting. Only the Python standard library is needed.

pitch-64.csv, pitch-80.csv  两路 DMA，行距不同。地址为十进制字节地址。
One row per request per clock, including retries. Address is decimal bytes.
tickets-1.csv, tickets-2.csv  两个端口对一个或两个计数器取号。
One row per returned ticket. With two counters only per-counter IDs are unique.

tile-input.bin  128×128 INT8 A 和转置后的 B，后接零填充的 C 及任务计数器。
The first 32 KiB hold A and B transposed. The rest clears C and one counter.
tile-output.bin  16,384 个小端 INT32 结果。Row-major, 65,536 bytes.
tile-times.csv   Four runs, 96 SHOW intervals. Cumulative includes one launch edge
per dispatch. The short final steps from the last SHOW to HLT are in fabric.json.
batch-input.bin  模型及十张图片。Model parameters and 10 grayscale examples.
batch-output.bin  每张图 10 个分数、预测类别和内核周期。12 little-endian words each.
fabric.json  完整计时和合成测试集统计。Totals exclude program load and reset.
These are RTL clocks. Placement, board timing and DRAM are outside this test.

在完整的 V8.0 源码根目录中复跑。把下面的目录替换成解压后的实际路径。
From the V8.0 source checkout, set file paths to their extracted locations.
node tools/fox.cjs run tiles.fox2 --xmem-in tile-input.bin --held 32 --frames 33 --xmem-out replay.bin --range 32768,65536
node tools/fox.cjs run batch.fox2 --xmem-in batch-input.bin --frames 11 --xmem-out scores.bin --range 131072,480
Compare replay.bin and scores.bin byte-for-byte with tile-output.bin and batch-output.bin.
Full reproduction from the checkout, including the held-out synthetic images
node sim/xmem-workloads.cjs --stress
python scripts/fabric_kit.py

https://liduo111.github.io/Bitfox8/?lab=soc&v=8.0.0
https://github.com/liduo111/Bitfox8/blob/v8.0.0/guides/fabric.md
"""

def main():
    names = ['pitch-64.csv','pitch-80.csv','tickets-1.csv','tickets-2.csv',
             'tile-input.bin','tile-output.bin','tile-times.csv','fabric.json',
             'batch-input.bin','batch-output.bin','fox2-tiles.bfx2','fox2-batch.bfx2']
    if any(not (GEN/n).exists() for n in names):
        subprocess.run(['node','sim/xmem-workloads.cjs','--stress'],cwd=ROOT,check=True)
    content = {n:(GEN/n).read_bytes() for n in names}
    for n in ('site/tiles.fox2','site/batch.fox2','site/lib/fabric.fox2',
              'site/lib/math.fox2','experiments/fabric/quadrants.fox2','experiments/fabric/verify.py'):
        content[Path(n).name] = (ROOT/n).read_bytes()
    content['README.txt'] = DOC.encode()
    content['SHA256SUMS.txt'] = ''.join(hashlib.sha256(data).hexdigest()+'  '+n+'\n'
                                         for n,data in sorted(content.items())).encode()
    with TemporaryDirectory(dir=GEN,prefix='xmem-') as work:
        folder = Path(work)
        out = folder/(NAME+'.zip')
        with zipfile.ZipFile(out,'w') as z:
            for name, data in sorted(content.items()):
                entry = zipfile.ZipInfo(NAME+'/'+name,(2026,12,29,0,0,0))
                z.writestr(entry,data,compress_type=zipfile.ZIP_DEFLATED)
        with zipfile.ZipFile(out) as z:
            assert z.testzip() is None
            z.extractall(folder)
        subprocess.run([sys.executable,'verify.py'],cwd=folder/NAME,check=True)
        out.replace(GEN/out.name)
        print('PASS',out.name,len(content),'files, extracted and verified')

if __name__=='__main__':
    main()
