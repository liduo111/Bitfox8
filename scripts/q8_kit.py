"""Build a portable Fox 4 SDK and verify the extracted images on the Q8 pins."""
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
from q8_page import ROOT, GEN, LIBS, MODELS, PROGRAMS, NAME as PAGE, make

NAME=Path(PAGE).stem
DEMOS={'matrix':'panels','digits':'classify','latency':'latency',
       'team':'team','fractal':'fractal','signal':'signal'}
README="""BITFOX 8    /    Q8 quad core CPU + Fox 4    /    V8.1.0
https://liduo111.github.io/Bitfox8/q8.html?v=8.1.0

Open docs/q8.html offline. Select 1 or 4 workers and run the same program.
离线打开 docs/q8.html，切换 1 核与 4 核，查看任务分工、每拍执行和结果。
The unmodified examples check every result. A custom program checks halt only.
默认程序逐项核对输出。自行编辑的程序请自行核对计算结果。

Run in this folder with Node.js 22 or 24. No packages needed for the CLI.
解压后进入本目录，用 Node.js 22 或 24 即可运行以下命令。
node tools/fox4.cjs demo matrix --cores 1
node tools/fox4.cjs demo matrix --cores 4 --profile
node tools/fox4.cjs demo matrix --wide 2 --plan clocks
node tools/fox4.cjs demo matrix --physical 2 --cores 2
node tools/fox4.cjs demo matrix --max-dsp 56 --plan clocks
node tools/fox4.cjs demo digits --max-bram 32 --plan cold
node tools/fox4.cjs demo digits --cores 4
node tools/fox4.cjs demo digits --count 1
node tools/fox4.cjs demo signal --profile
node tools/fox4.cjs run images/panels.bfx2 --fixture matrix --cores 2
node tools/fox4.cjs compile site/team.fox4 -o sample.bfx2 --asm sample.b32 --map map.json
node tools/fox4.cjs run sample.bfx2 --fixture team --trace trace.json
node tools/fox4.cjs --help

See guides/q8.md for the ISA, multithreading, measurements and rebuild tools.
详见 guides/q8.md。所有周期数来自电路仿真。资源为综合估算，未在开发板上实测。
python scripts/q8.py
python scripts/q8.py --stress --numpy --design
python scripts/q8.py --rebuild --pins --proof --native
tclsh sim/q8-probe.tcl

The full repository is needed for --browser, --kit and --all.
浏览器与完整主机联测、再次打包和 --all 需要完整仓库。
The kit includes a standalone page, six executable Q8 images, source and models.
包内附独立页面、六个可执行映像、源码与模型，根目录 SHA256SUMS 可核对文件。
"""


def tool(cwd,*args):
    return json.loads(subprocess.check_output(
        ['node','tools/fox4.cjs',*args,'--json'],cwd=cwd))


def prepare(folder):
    patterns=[
        'package.json','package-lock.json','rtl/*.v','rtl/*.vh','rtl/*.mem',
        'tools/fox4.cjs','tools/vivado-check/q8.tcl','tools/vivado-check/m76_cdc.tcl',
        'experiments/digits/model.json','experiments/digits/test.bin','guides/q8.md',
        'generated/bitfox.wasm','reports/q8-*.csv','reports/q8-bench.json',
        'reports/q8-native.log','reports/q8-proof.log','reports/q8-pins.log',
        'reports/q8-ui.log','reports/xc7-q8.txt',
        'scripts/q8.py','scripts/q8_area.py','scripts/q8_native.py','scripts/q8_pins.py',
        'scripts/q8_proof.py','scripts/q8_reference.py','scripts/q8_page.py',
        'scripts/area.py','scripts/m76_grid.py','scripts/m76_area.py',
        'sim/q8*.cjs','sim/fox4*.cjs','sim/q8_native.cpp','sim/q8_driver.hpp','sim/q8_formal.sv',
        'sim/q8-probe.tcl','sim/synth.mjs','sim/emit.py','sim/verilator.vlt',
        'site/fox.svg','site/fox4.js','site/q8.html','site/q8.css','site/q8-screen.js',
        'site/q8-view.js','site/q8-worker.js','site/lib/*.fox2','site/matrix.fox2'
    ]
    patterns+=['site/'+key+'.fox4' for key in PROGRAMS]
    patterns+=['site/'+lib+'.js' for lib in LIBS]
    patterns+=['generated/'+model+'.wasm' for model in MODELS]
    files={'README.txt':README.encode(),'docs/q8.html':make().encode()}
    for pattern in patterns:
        paths=sorted(ROOT.glob(pattern))
        if not paths:raise FileNotFoundError(pattern)
        for path in paths:
            data=path.read_bytes()
            if path.suffix not in ('.bin','.wasm'):data=data.replace(b'\r\n',b'\n')
            files[path.relative_to(ROOT).as_posix()]=data
    bench=json.loads(files['reports/q8-bench.json'])
    for task,program in DEMOS.items():
        path=folder/(program+'.bfx2')
        result=tool(ROOT,'compile','site/'+program+'.fox4','-o',path)
        image=path.read_bytes()
        assert result['words']==bench[task]['words'] and sha256(image).hexdigest()==bench[task]['image']
        files['images/'+path.name]=image
    files['SHA256SUMS']=''.join(f'{sha256(v).hexdigest()}  {k}\n' for k,v in sorted(files.items())).encode()
    return files


def verify(sdk):
    for row in (sdk/'SHA256SUMS').read_text().splitlines():
        digest,name=row.split('  ')
        assert sha256((sdk/name).read_bytes()).hexdigest()==digest,name
    guide=sdk/'guides/q8.md'
    for link in re.findall(r'\]\((?!https?://|#)([^)]+)\)',guide.read_text(encoding='utf8')):
        target=(guide.parent/link.split('#')[0]).resolve()
        assert target.is_relative_to(sdk.resolve()) and target.is_file(),link
    subprocess.run([sys.executable,'scripts/q8_page.py','--check'],cwd=sdk,check=True,stdout=subprocess.PIPE)
    subprocess.run(['node','sim/fox4-cli.cjs'],cwd=sdk,check=True)
    subprocess.run(['node','sim/q8-fit.cjs'],cwd=sdk,check=True)
    subprocess.run(['node','sim/q8-relaunch.cjs'],cwd=sdk,check=True)
    bench=json.loads((sdk/'reports/q8-bench.json').read_bytes())
    for task,program in DEMOS.items():
        path='images/'+program+'.bfx2'
        info=tool(sdk,'inspect',path)
        expected=bench[task]
        assert info['words']==expected['words']
        for n in (1,4):
            result=tool(sdk,'run',path,'--fixture',task,'--cores',str(n))
            sample=expected['runs'][n-1]
            assert result['verified'] and result['clocks']==sample['clocks']
            assert result['total']==sample['total'] and result['crc']==info['crc']
        print('PASS Q8 extracted',program,info['words'],'words, 1 and 4 workers')


def main():
    GEN.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=GEN,prefix='q8-kit-') as folder:
        root=Path(folder)
        files=prepare(root)
        archive=root/(NAME+'.zip')
        with ZipFile(archive,'w') as z:
            for path,data in sorted(files.items()):
                info=ZipInfo(NAME+'/'+path,(2026,12,31,0,0,0))
                info.create_system=3
                info.external_attr=0o100644<<16
                z.writestr(info,data,compress_type=ZIP_DEFLATED)
        with ZipFile(archive) as z:
            assert not z.testzip()
            z.extractall(root)
        verify(root/NAME)
        archive.replace(GEN/archive.name)
        print('PASS',archive.name,len(files),'files, 6 BFX2 images, 8 RTL models, offline lab and CLI')


if __name__=='__main__':
    main()
