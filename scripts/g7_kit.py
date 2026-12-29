"""Create a deterministic G7 kit including both independent timing tables."""
import hashlib
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import zipfile

ROOT=Path(__file__).resolve().parents[1]
GEN=ROOT/'generated'
NAME='Bitfox8-V7.3-compute'
README="""BITFOX 8    /    V7.3    /    G7 COMPUTE
https://liduo111.github.io/Bitfox8/?lab=g7&v=7.3.0
https://github.com/liduo111/Bitfox8/blob/v7.3.0/guides/g7.md

在解压目录运行下方命令。只需 Python 3 标准库。
From the extracted folder, recompute the complete result set with the Python standard library.
    python verify.py

程序与数据 / Programs and data

.g7 是内核汇编，.bfg7 是可加载的二进制。dispatch.fox2 展示 B32 如何装载并启动向量内核。
The six G7 sources have matching loadable images. Dispatch is a separate B32 cartridge.
It supplies its own ramp input. The CLI vector fixture uses random 32-bit words instead.

All offsets and lengths below are in bytes. All integers use little endian.
g7-matrix-input.bin   128 x 128 signed A, then 128 x 128 signed transposed B
g7-matrix.bin         16384 INT32 results at 32768, same as g7-b32-matrix.bin
g7-batch-input.bin    BXF9 model plus 2000 synthetic test images, start at 0
g7-examples.bin       BXF9 model plus ten example images (shorter alternative)
g7-hidden.bin         24 activations / image, from actual PACKA probes
g7-scores.bin         48 bytes / image at 131072, four waves, 2000 images
g7-pixels.bin         R, G, B, iteration count at 16384, 128 x 80, Julia, limit 28
g7-vector.bin         256 INT32 results at 1024 from g7-vector-input.bin

分类记录前 11 个字对应 10 个分数和类别，B32 / G7 应逐项相同。
最后一个字分别是 B32 的内核耗时或 G7 的组内采样时刻，含义不同。
Classification words 0..10 match. The last word is CPU duration or G7 timestamp.
The image labels follow file order, 200 synthetic cases per digit, 0 through 9.

复现实验 / Reproduction

From a matching source checkout, replace filenames with their extracted paths.
Use new output filenames for each run. The CLI refuses to overwrite an existing file.
    node tools/g7.cjs run g7-panels.bfg7 --input g7-matrix-input.bin --range 32768,65536 -o product.bin
    node tools/g7.cjs run digits.g7 --waves 4 --input g7-batch-input.bin --range 131072,96000 -o batch.bin
    node tools/g7.cjs run vector.g7 --input g7-vector-input.bin --range 1024,1024 -o vector.bin
    node tools/g7.cjs run fractal.g7 --args 160,128,4294959616,4294962496,120,28,4294964242,463 --range 16384,40960 -o pixels.bin
    python reproduce.py --g7-only

g7.json 汇总 3 种分块方案、3 种批量、每种 1..4 个线程组的仿真测量。
g7-timings.csv is the WebAssembly replay. g7-native.csv is the Verilator replay.
g7-pipeline.csv records all clocks for the four-wave panels kernel, including idle cycles.
g7-offload.csv measures a different path. A B32 driver uploads a G7 program once and
reuses it for three jobs. The two offload-*.fox2 files and BFX2 images accept the matrix
or the 2,000-digit input layouts above. Use the source checkout's test harness
    node sim/g7-offload.cjs
to supply new inputs between SHOWs, read the results and let B32 release the GPU.
运行 offload 程序时需要主机提供输入。CPU 主动上传内核，三次执行使用原始、替换、原始数据。
表中的冷启动包含驱动装载和 GPU 程序装载。重复运行只需重新传数据、恢复执行并读回结果。
Core cycles exclude program upload and host transfers. Total includes input, submission
and wait, plus readback. Cold also includes program loading. The matrix comparison
initializes B32's extra ticket on both sides. The standalone CLI omits the ticket.
Cycle ratios at equal clock rate do not establish board throughput, power or Fmax.
"""

def main():
    programs=['vector','matmul','stream','panels','digits','fractal']
    paths=[GEN/('g7-'+n+'.bfg7') for n in programs]+[ROOT/'site'/(n+'.g7') for n in programs]
    paths+=[ROOT/'site/dispatch.fox2',GEN/'fox2-dispatch.bfx2',GEN/'g7.json',ROOT/'experiments/g7/verify.py',
            ROOT/'experiments/digits/model.json',ROOT/'experiments/digits/test.bin',
            ROOT/'site/tiles.fox2',ROOT/'site/batch.fox2',ROOT/'site/lib/fabric.fox2',ROOT/'rtl/g7_isa.vh']
    paths+=[GEN/('g7-'+n+'.bin') for n in ['matrix-input','matrix','b32-matrix','examples','batch-input',
        'hidden','b32-hidden','scores','b32-scores','pixels','vector','vector-input']]
    paths+=[GEN/('g7-'+n+'.csv') for n in ['pipeline','timings','native','offload']]
    paths+=[GEN/('offload-'+n+'.'+ext) for n in ['panels','digits'] for ext in ['fox2','bfx2']]
    if any(not path.is_file() for path in paths):
        raise SystemExit('Run python reproduce.py --g7-only before packaging both hardware measurements.')
    content={p.name:p.read_bytes() for p in paths}
    assert len(content)==len(paths)
    content['README.txt']=README.encode()
    content['SHA256SUMS.txt']=''.join(hashlib.sha256(buf).hexdigest()+'  '+key+'\n'
        for key,buf in sorted(content.items())).encode()
    with TemporaryDirectory(dir=GEN,prefix='compute-') as folder:
        archive=Path(folder)/(NAME+'.zip')
        with zipfile.ZipFile(archive,'w') as f:
            for path,buf in sorted(content.items()):
                entry=zipfile.ZipInfo(NAME+'/'+path,(2026,12,29,0,0,0))
                f.writestr(entry,buf,compress_type=zipfile.ZIP_DEFLATED)
        with zipfile.ZipFile(archive) as f:
            assert f.testzip() is None
            f.extractall(folder)
        subprocess.run([sys.executable,'verify.py'],cwd=Path(folder)/NAME,check=True)
        archive.replace(GEN/archive.name)
        print('PASS',archive.name,len(content),'files extracted and verified')

if __name__=='__main__':
    main()
