"""Bundle M76 RTL, pin drivers, measurements and runnable portable models."""
import csv
import hashlib
import io
import json
import re
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo
from cartridges import NAME as CARDS

ROOT = Path(__file__).resolve().parents[1]
GEN = ROOT / 'generated'
NAME = CARDS.removesuffix('-cartridges') + '-memory'
README = """BITFOX 8    /    M76 memory & interconnect    /    V8.0
https://liduo111.github.io/Bitfox8/?lab=memory&v=8.0.0

Unzip and run from this folder with Node.js 22 or 24.
在解压后的目录运行。便携电路模型、参考输入和校验器均在包内。
node tools/m76.cjs joint -o generated/demo
node tools/m76.cjs generated/demo.json
node tools/m76.cjs flow --rows 32 --task matrix -o generated/stream
node tools/m76.cjs boot --rows 16 --jobs 8
node tools/m76.cjs boot --program fields
node tools/m76.cjs --help
node sim/m76-bench.cjs
node sim/m76-sweep.cjs --jobs 3

Open docs/m76.html offline to explore the measurements in Chinese or English.
双语报告位于 docs/m76.html，可离线查看资源与系统吞吐。

The CLI uses the same netlists as the offline lab. Experiment output
prefixes must be new. Replaying a downloaded JSON verifies its counters.
The full source checkout includes the HTML builder and browser tests.
本包可从 Verilog 重建 M76，也可直接用 Node.js 复现页面下载的运行摘要。
生成网页与浏览器测试需要完整源码。详见 guides/m76.md。

python scripts/m76.py --stress
python scripts/m76.py --rebuild --grid --proof --ddr --native --async-ddr --jobs 2
"""


def verify(sdk):
    def run(*args,ok=True):
        r = subprocess.run(['node','tools/m76.cjs',*args], cwd=sdk, capture_output=True,text=True,encoding='utf8')
        if ok:
            assert r.returncode==0 and 'PASS' in r.stderr,r.stderr
        else:
            assert r.returncode!=0,r.stdout
    for test,opts,clocks in [
        ('joint',[],9306),
        ('cache',['--cache','false','--lines','16'],2049),
        ('gpu',['--task','matrix','--kernel','panels-once'],9649),
        ('flow',['--task','2000','--rows','32','--duplex','true'],2673),
        ('boot',['--program','fields'],3044),
        ('boot',['--rows','32'],22269)
    ]:
        run(test,*opts,'-o','generated/out')
        base=sdk/'generated'
        data=(base/'out.json').read_bytes()
        record=json.loads(data)
        trace=(base/'out.csv').read_bytes()
        rows=list(csv.DictReader(io.StringIO(trace.decode())))
        assert record['summary']['clocks']==len(rows)==clocks
        for direction,key in [('r','readBytes'),('w','writeBytes')]:
            assert sum(int(t['bank_'+direction]).bit_count()*16 for t in rows)==record['summary'][key]
        run('generated/out.json','-o','generated/copy')
        assert (base/'copy.csv').read_bytes()==trace and (base/'copy.json').read_bytes()==data
        if test=='joint':
            run('joint','-o','generated/out',ok=False)
            record['summary']['clocks']+=1
            (base/'out.json').write_text(json.dumps(record),encoding='utf8')
            run('generated/out.json',ok=False)
        for f in ['out.json','out.csv','copy.json','copy.csv']:(base/f).unlink()
        print('PASS M76 extracted',test,clocks,'clocks, CLI trace and saved summary')
    run('flow','--rows','4',ok=False)
    run('gpu','--task','2000','--kernel','panels',ok=False)
    run('flow','--route','axi','--latency','96',ok=False)
    subprocess.run(['node','sim/m76-bench.cjs'],cwd=sdk,check=True)


def main():
    patterns = [
        'package.json','package-lock.json','rtl/*.v','rtl/*.vh','rtl/*.mem',
        'tools/m76.cjs','tools/vivado-check/m76*.tcl','experiments/digits/model.json','experiments/digits/test.bin',
        'generated/bitfox.wasm','generated/m76.wasm','generated/m76-r32.wasm','generated/m76-uncached.wasm',
        'generated/fox2-m76.bfx2','generated/fox2-fields.bfx2','generated/m76-results.json','generated/fabric.json','generated/n75.json',
        'generated/g7.json','reports/m76-*.csv','reports/m76-check.log','reports/m76-ui.log','reports/m76-proof.log','reports/m76-native.log','reports/m76-grid.log','reports/xc7-m76.txt','guides/m76.md',
        'docs/m76.html','site/m76-report.html','scripts/m76_report.py',
        'scripts/m76.py','scripts/m76_native.py','scripts/m76_grid.py','scripts/m76_area.py','scripts/m76_proof.py',
        'scripts/area.py','sim/m76*.cjs','sim/m76*.sv','sim/m76-probe.tcl','sim/m76_async.cpp','sim/nativem76.cpp',
        'sim/synth.mjs','sim/emit.py','sim/verilator.vlt','site/lib/*.fox2','site/m76.fox2','site/fields.fox2','site/batch.fox2',
        'site/tiles.fox2','site/panels*.fox3','site/panels.g7','site/digits.fox3'
    ]
    js = ('fox-parse b32 b32-host fox2-check fox2-regs fox2-loops fox2-link fox2 xmem fabric-runs '
          'g7 g7-host g7-runs fox3-ir fox3 fox-compute fp-runs half mixed-runs fox-profile fox-blas fox-nn '
          'n75 n75-runs n75-host m76-pins m76-host m76-runs m76-ddr m76-programs m76-fields m76-experiment')
    patterns += ['site/'+n+'.js' for n in js.split()]
    files={'README.txt':README.encode()}
    for pattern in patterns:
        paths=sorted(ROOT.glob(pattern))
        assert paths,pattern
        for path in paths:
            buf=path.read_bytes()
            # Match the LF text in git archive even on older Windows checkouts.
            # Never modify bytes in circuit models, training inputs or firmware.
            if path.suffix in {'.mem','.v','.vh','.sv','.vlt','.cpp','.tcl','.py','.js',
                               '.mjs','.cjs','.html','.fox2','.fox3','.g7','.json',
                               '.md','.log','.csv','.txt'}:
                buf=buf.replace(b'\r\n',b'\n')
            files[path.relative_to(ROOT).as_posix()]=buf
    files['SHA256SUMS']=''.join(f'{hashlib.sha256(v).hexdigest()}  {k}\n' for k,v in sorted(files.items())).encode()
    with TemporaryDirectory(dir=GEN,prefix='m76-kit-') as tmp:
        archive=Path(tmp)/(NAME+'.zip')
        with ZipFile(archive,'w') as z:
            for k,v in sorted(files.items()):
                info=ZipInfo(NAME+'/'+k,(2026,12,31,0,0,0))
                info.create_system=3
                info.external_attr=0o100644<<16
                z.writestr(info,v,compress_type=ZIP_DEFLATED)
        with ZipFile(archive) as z:
            assert not z.testzip()
            z.extractall(tmp)
        sdk=Path(tmp)/NAME
        for k,v in files.items():assert (sdk/k).read_bytes()==v
        guide=sdk/'guides/m76.md'
        for link in re.findall(r'\]\((?!https?://|#)([^)]+)\)',guide.read_text(encoding='utf8')):
            target=(guide.parent/link.split('#')[0]).resolve()
            assert target.is_relative_to(sdk.resolve()) and target.is_file(),link
        verify(sdk)
        archive.replace(GEN/archive.name)
        print('PASS',archive.name,len(files),'files, RTL, models, firmware and benchmarks')


if __name__=='__main__':
    main()
