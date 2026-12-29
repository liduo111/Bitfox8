"""Build and verify the downloadable BFX1 + BFX2 collection from this checkout."""
import hashlib
import json
import struct
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import zipfile

ROOT=Path(__file__).resolve().parents[1]
GEN=ROOT/'generated'
NAME='Bitfox8-V7.5-cartridges'
GAMES=['road','orbit','bloom','sky','guard','ridge','ridge-fox','ridge-turbo','dot']
B32=['ridge','scalar','packed','stack','interrupt','copy']
FOX2=['ridge','matrix','dot','stack','heap','buffers','signal','digits','tiles','batch','dispatch']
LIBRARIES=['memory','math','tensor','tasks','fabric']
README="""BITFOX 8   /   V7.5   /   BFX1 + BFX2

26 份可装载程序及源码  /  Twenty-six loadable programs with sources

打开下载的 Bitfox8-V7.5.html 或进入对应网页。先解压程序包。
01..09  在 Fox 编译器用「打开文件」选择 .bfx，预览后点「装载并运行」。
10..15  在 B32 CPU 用「打开文件」选择 .bfx2，点「继续」。可直接打开 source 里的 .b32。
16..24  在 Fox 2.0 打开 source 里的 .fox2 可以编辑源码，或直接装载 .bfx2 运行。
25      批量推理需要主机上传 batch-input.bin。使用下方命令，或在 SoC 实验台运行内置示例。
26      在 Fox 2.0 运行 dispatch.fox2，B32 自己装载内核并检查 G7 返回的 256 个字。
按 Esc 关闭实验台。按 Ctrl + Enter 重新编译或汇编当前源码。
两种 CPU 采用独立的指令编码和装载地址。BFX1 与 BFX2 不可混用。

Unzip, then use the offline V7.5 HTML or one of these links.
01..09  Fox + BFX1   https://liduo111.github.io/Bitfox8/?lab=fox&v=7.5.0
10..15  B32 + BFX2   https://liduo111.github.io/Bitfox8/?lab=b32&v=7.5.0
16..24  Fox 2.0      https://liduo111.github.io/Bitfox8/?lab=fox2&v=7.5.0
24..25  SoC lab      https://liduo111.github.io/Bitfox8/?lab=soc&mode=digits&v=7.5.0
26      G7 dispatch  https://liduo111.github.io/Bitfox8/?lab=fox2&example=dispatch&v=7.5.0
Choose 打开文件 and select an image for that CPU. In Fox, choose 装载并运行
after previewing. In B32, press 继续. Use source/ for editable originals.
The six .asm files target Bitfox 8. Assemble these using tools/fox.cjs.
Fox 1.0 emits BFX1. Fox 2.0 and B32 assembly emit BFX2.

01..06  六款原版游戏 / Six classic games in extended encoding
07..08  Fox 云脊竞速 / Fox racing, 300 and 360 km/h
09      Fox 点积 / RAM at 0x30 = DC 06, little-endian 1756
10..11  B32 云脊竞速 / Same neural driver, packed DOT8 and scalar MAC
12      INT8 点积 / Four signed lanes, r3 and r4 both 16150
13      递归阶乘 / 10! = 3628800
14      定时器 / Timer interrupt during DIV, cause 1
15      DMA / Four shared words and a completion interrupt, cause 2
16      神经网络赛车 / Fox 2 driver, 475 decisions, P1 and 3 HP
17      矩阵乘法 / 32 x 32 signed product, C[0,0] = 43890
18      点积与尾项 / Signed dot and a scalar tail, 16108
19      递归与栈 / 10! = 3628800, ten calls
20      堆与碎片 / 10 heap checkpoints, two intentional failures
21      动态矩阵 / 8 KiB heap, same 1,024 results as 17
22      定点滤波 / Three tasks, 64 samples, 129 logical ticks
23      手写数字 / 64-24-10 INT8 network with a live 8 x 8 sketchpad
24      分块矩阵 / 128 x 128 signed product, C[0,0] = -8124, 32 checkpoints
25      批量推理 / Ten shared-memory inputs, needs a host before running
26      通用计算 / B32 loads a G7 kernel and checks 256 results, no external data

20..26 的标准库随编译器提供。source/lib/ 供查阅。第 23 例可从画板导出输入。
The compiler bundles the libraries shown under source/lib/. Program 23
uses a built-in 7 at reset without an input stream. The Fox 2 workbench
supplies a live canvas. To replay the included digit 3 with the source
checkout's CLI, pass the full paths to the two files from this archive.
node tools/fox.cjs run source/digits.fox2 --keys digit-3.bin --profile

Program 24 generates its own data. Program 25 requires the included input.
From the source checkout, substitute the actual paths to the unpacked files.
node tools/fox.cjs run 25-fox2-batch.bfx2 --xmem-in batch-input.bin --frames 11 --xmem-out scores.bin --range 131072,480

在完整源码目录下可以复验每个文件。Node.js 20+ 即可。
To reassemble and execute every image from the separate source root, run
node /path/to/Bitfox8-V7.5-cartridges/verify.cjs

File                         CPU    Words      CRC
"""

def compile_program(tool,*args):
    raw=subprocess.check_output(['node','tools/'+tool+'.cjs',*args,'--json'],cwd=ROOT)
    return json.loads(raw)

def build(temp):
    assets={}
    rows=[]
    for i,name in enumerate(GAMES):
        scene=[0,1,2,4,5,6,6,6,6][i]
        file=name+'.asm' if i<6 else 'ridge.fox' if i<8 else 'dot.fox'
        src=(ROOT/'site'/file).read_bytes()
        if i==7:
            src=src.replace(b'BOOST_SPEED = 10',b'BOOST_SPEED = 12')
            file='ridge-turbo.fox'
        f=temp/file
        f.write_bytes(src)
        out=temp/f'{i+1:02d}-{name}.bfx'
        info=compile_program('fox','compile',f,'-o',out,'--target',str(scene))
        assert info['target']==scene and info['bytes']==out.stat().st_size
        if i==6:assert out.read_bytes()==(GEN/'ridge65.bfx').read_bytes()
        assets['source/'+file]=src
        assets[out.name]=out.read_bytes()
        rows.append(f"{out.name:<29} B8   {info['words']:>6}     {info['crc']:04X}")
    for i,name in enumerate(B32):
        file=name+'.b32'
        if name=='scalar':
            src=(ROOT/'site/ridge.b32').read_bytes().replace(b'USE_DOT, 1',b'USE_DOT, 0')
        else:src=(ROOT/'site'/file).read_bytes()
        f=temp/file
        f.write_bytes(src)
        out=temp/f'{i+10}-b32-{name}.bfx2'
        info=compile_program('b32','assemble',f,'-o',out)
        assert info['bytes']+12==out.stat().st_size
        if i==0:assert out.read_bytes()==(GEN/'ridge32.bfx2').read_bytes()
        assets['source/'+file]=src
        assets[out.name]=out.read_bytes()
        rows.append(f"{out.name:<29} B32  {info['words']:>6}     {info['crc']:04X}")
    for i,name in enumerate(FOX2):
        file=name+'.fox2'
        src=(ROOT/'site'/file).read_bytes()
        f=temp/file
        f.write_bytes(src)
        out=temp/f'{i+16}-fox2-{name}.bfx2'
        info=compile_program('fox','compile',f,'-o',out)
        assert info['bytes']==out.stat().st_size and info['target']=='B32'
        if i<2 or i>=4:assert out.read_bytes()==(GEN/('fox2-'+name+'.bfx2')).read_bytes()
        assets['source/'+file]=src
        assets[out.name]=out.read_bytes()
        rows.append(f"{out.name:<29} B32  {info['words']:>6}     {info['crc']:04X}")
    for name in LIBRARIES:
        file='lib/'+name+'.fox2'
        assets['source/'+file]=(ROOT/'site'/file).read_bytes()
    model=json.loads((ROOT/'experiments/digits/model.json').read_bytes())
    glyphs=model['examples']
    assets['digit-3.bin']=bytes([32]+glyphs[3])
    inputs=bytearray(2048)
    struct.pack_into('<II',inputs,0,0x39465842,len(glyphs))
    struct.pack_into('<1776b',inputs,16,*model['weights'])
    struct.pack_into('<34i',inputs,1792,*model['bias'])
    assets['batch-input.bin']=bytes(inputs)+b''.join(map(bytes,glyphs))
    assets['README.txt']=(README+'\n'.join(rows)+'\n').encode()
    assets['verify.cjs']=(ROOT/'sim/verify-cartridges.cjs').read_bytes()
    assets['SHA256SUMS.txt']=''.join(hashlib.sha256(v).hexdigest()+'  '+k+'\n'
                                     for k,v in sorted(assets.items())).encode()
    return assets

def main():
    GEN.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=GEN,prefix='cards-') as tmp:
        temp=Path(tmp)
        assets=build(temp)
        archive=temp/(NAME+'.zip')
        with zipfile.ZipFile(archive,'w') as z:
            for k,v in sorted(assets.items()):
                info=zipfile.ZipInfo(NAME+'/'+k,(2026,12,29,0,0,0))
                info.compress_type=zipfile.ZIP_DEFLATED
                z.writestr(info,v)
        with zipfile.ZipFile(archive) as z:
            assert z.testzip() is None
            assert len(z.infolist())==len(assets)==2*(len(GAMES)+len(B32)+len(FOX2))+5+len(LIBRARIES)
            z.extractall(temp)
        for k,v in assets.items():assert (temp/NAME/k).read_bytes()==v
        subprocess.run(['node',temp/NAME/'verify.cjs'],cwd=ROOT,check=True)
        archive.replace(GEN/archive.name)
        print('PASS',archive.name,len(GAMES)+len(B32)+len(FOX2),'compiled programs and sources, two CPUs')

if __name__=='__main__':main()
