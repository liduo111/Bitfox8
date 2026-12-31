"""Package the FoxOS SDK. Re-execute programs from a fresh extraction."""
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess
import sys
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from os81_page import ROOT, GEN, NAME as PAGE, LIBS, SOURCES, make

NAME = Path(PAGE).stem
README = """Bitfox 8 V8.1   /   FoxOS + FoxRT
==================================

Open docs/os81.html locally in Chrome or Edge. It needs no server or
network. Choose EN in the top bar. Try the cycle trace, select All six
issue, then step the live B32 instruction cursor. Use the editor to run
your own trusted tasks. The lab and CLI both run a digital simulation.

离线打开 docs/os81.html 即可运行。逐拍追踪中可直接定位六单元同拍。
在任务切换示例里，修改 Fox 代码后可查看自己程序的内存写回。
这里运行的是电路仿真。请只运行可信的程序。详细说明见 guides/foxos.md。

From the unzipped directory, with Node 22 or 24
    node tools/foxos.cjs demo motion
    node tools/foxos.cjs demo motion --scene rain --count 17 --snapshot
    node tools/foxos.cjs demo motion --fault npu
    node tools/foxos.cjs demo pulse --cores 3
    node tools/foxos.cjs demo duet --samples 320 --placement stripe
    node tools/foxos.cjs demo tasks --quantum 256
    node tools/foxos.cjs demo relay --placement split --rounds 5 --width 3 --retry
    node tools/foxos.cjs replay images/motion
    node tools/foxos.cjs compile site/switch.fox4 -o local.bfx2 --asm local.b32
    node tools/foxos.cjs run local.bfx2 --xmem-out local.bin
    node tools/foxos.cjs help

Each images/<task> is a full, replayable cold boot package. See boot.json
and report.json. The trace and all published outputs belong to that run.
A package exported by the browser can also be unzipped and replayed.
The kernel uses a trusted single address space per hart plus shared XRAM.
Use only trusted Fox source, packages and BFX2 images.

Verification with Python 3.10+ and Node
    python scripts/os81.py
    python scripts/os81_page.py --check

Optional
    python scripts/os81.py --stress --search --numpy
    npm ci --ignore-scripts
    python scripts/os81.py --rebuild --proof --pins --native

NumPy 2.1.3 for the independent reference. For RTL builds install Zig
0.14.1, Yosys, Icarus, Verilator and a C++20 toolchain. The repository
also has integration tests for the full arcade and release pipeline.
Source and CI https://github.com/liduo111/Bitfox8/tree/v8.1.0
"""


def tool(cwd, *args):
    return json.loads(subprocess.check_output(['node', 'tools/foxos.cjs', *args, '--json'], cwd=cwd))


def prepare(temp):
    patterns = [
        'package.json', 'package-lock.json', 'tools/foxos.cjs', 'guides/foxos.md',
        'tools/vivado-check/q8.tcl', 'tools/vivado-check/m76_cdc.tcl', 'sim/q8-probe.tcl',
        'experiments/motion/*.py', 'experiments/motion/*.cjs', 'experiments/motion/model.json',
        'rtl/*.v', 'rtl/*.vh', 'rtl/*.mem',
        'sim/os81-*.cjs', 'sim/os81_formal.sv', 'sim/os81_native.cpp', 'sim/q8_driver.hpp',
        'sim/q8-pin-dump.cjs', 'sim/emit.py', 'sim/synth.mjs', 'sim/verilator.vlt',
        'scripts/os81.py', 'scripts/os81_page.py', 'scripts/os81_area.py',
        'scripts/os81_pins.py', 'scripts/os81_proof.py', 'scripts/os81_reference.py',
        'scripts/m76_grid.py', 'scripts/m76_area.py', 'scripts/area.py', 'scripts/q8_area.py',
        'scripts/q8_native.py', 'scripts/q8_pins.py',
        'site/fox.svg', 'site/os81.html', 'site/os81.css', 'site/os81-*.js',
        'generated/os81.wasm', 'generated/q8.wasm', 'reports/os81-*.csv',
        'reports/motion-accuracy.csv', 'reports/xc7-os81.txt',
    ]
    patterns += ['site/'+k+'.js' for k in LIBS]
    patterns += ['site/'+k for k in SOURCES]
    patterns += ['reports/os81-'+k+'.log' for k in ('bench', 'check', 'kernel', 'native', 'numpy', 'pins', 'proof', 'queues', 'duet', 'ui')]
    files = {'README.txt': README.encode(), 'docs/os81.html': make().encode()}
    for pattern in patterns:
        paths = sorted(ROOT.glob(pattern))
        if not paths:
            raise FileNotFoundError(pattern)
        for path in paths:
            data = path.read_bytes()
            if path.suffix != '.wasm':
                data = data.replace(b'\r\n', b'\n')
            files[path.relative_to(ROOT).as_posix()] = data
    (temp/'images').mkdir()
    for demo in ['motion', 'tasks', 'pulse', 'relay', 'duet']:
        folder = temp/'images'/demo
        tool(ROOT, 'demo', demo, '--dir', folder)
        for path in folder.iterdir():
            files[path.relative_to(temp).as_posix()] = path.read_bytes()
    files['SHA256SUMS'] = ''.join(f'{sha256(v).hexdigest()}  {k}\n' for k, v in sorted(files.items())).encode()
    return files


def verify(sdk):
    for row in (sdk/'SHA256SUMS').read_text().splitlines():
        digest, name = row.split('  ')
        assert sha256((sdk/name).read_bytes()).hexdigest() == digest, name
    guide = sdk/'guides/foxos.md'
    for link in re.findall(r'\]\((?!https?://|#)([^)]+)\)', guide.read_text(encoding='utf8')):
        target = (guide.parent/link.split('#')[0]).resolve()
        assert target.is_relative_to(sdk.resolve()) and target.is_file(), link
    subprocess.run([sys.executable, 'scripts/os81_page.py', '--check'], cwd=sdk, check=True,
                   stdout=subprocess.PIPE)
    for name in ['isa', 'cli']:
        subprocess.run(['node', 'sim/os81-'+name+'.cjs'], cwd=sdk, check=True)
    for demo, execution in [('motion', 12101), ('tasks', 18275), ('pulse', 7761), ('relay', 34417), ('duet', 12191)]:
        source = sdk/'images'/demo
        result = tool(sdk, 'replay', 'images/'+demo)
        expected = json.loads((source/'report.json').read_bytes())
        assert result['verified'] and result['clocks']['execution'] == execution
        assert result['clocks']['total'] == expected['clocks']['total']
        subprocess.run(['node', 'tools/foxos.cjs', 'compile', source/'main.fox4',
                        '--quantum', str(expected['quantum']), '-o', sdk/(demo+'.bfx2')],
                       cwd=sdk, stdout=subprocess.PIPE, check=True)
        assert (source/'program.bfx2').read_bytes() == (sdk/(demo+'.bfx2')).read_bytes()
        print('PASS rebuilt and replayed', demo, execution, 'clocks')


def main():
    GEN.mkdir(exist_ok=True)
    with TemporaryDirectory(dir=GEN, prefix='os81-kit-') as folder:
        root = Path(folder)
        files = prepare(root)
        archive = root/(NAME+'.zip')
        with ZipFile(archive, 'w') as z:
            for path, data in sorted(files.items()):
                info = ZipInfo(NAME+'/'+path, (2026, 12, 31, 0, 0, 0))
                info.create_system = 3
                info.external_attr = 0o100644 << 16
                z.writestr(info, data, compress_type=ZIP_DEFLATED)
        with ZipFile(archive) as z:
            assert not z.testzip()
            z.extractall(root)
        verify(root/NAME)
        archive.replace(GEN/archive.name)
        print('PASS', archive.name, len(files), 'files, 5 boot packages, compiler, model, RTL and offline UI')


if __name__ == '__main__':
    main()
