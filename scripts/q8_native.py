"""Build the heterogeneous Q8 SoC independently and replay complete BFX2 workloads."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from pathlib import Path
import argparse
import os
import shutil
import subprocess

ROOT = Path(__file__).resolve().parents[1]
RTL = ROOT/'rtl'
GEN = ROOT/'generated'
SIM = ROOT/'sim'
TOP = 'bf_q8_soc'

def run(*args,cwd=ROOT):
    subprocess.run(args,check=True,cwd=cwd)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--jobs',type=int,default=2)
    p.add_argument('--reuse',action='store_true')
    p.add_argument('--prepare',action='store_true')
    p.add_argument('--stress',action='store_true')
    opts=p.parse_args()
    if opts.jobs<1:p.error('positive job count required')
    inc=Path(os.environ.get('VERILATOR_ROOT','/usr/share/verilator'))/'include'
    ver=shutil.which('verilator_bin') or shutil.which('verilator')
    if not ver or not (inc/'verilated.cpp').is_file():p.error('install Verilator and set VERILATOR_ROOT')
    cxx=['zig','c++'] if os.name=='nt' else [os.environ.get('CXX','c++')]
    flags=['-std=c++20','-O2','-DNDEBUG','-I'+str(inc),'-I'+str(inc/'vltstd')]
    config=['--cc','--top-module',TOP,'-Wno-WIDTH']
    src=sorted(f for f in RTL.iterdir() if f.suffix in ('.v','.vh','.mem'))
    key=sha256(str(cxx+flags+config).encode())
    for file in src+[SIM/'verilator.vlt']:
        key.update(file.name.encode()+file.read_bytes())
    for args in ([ver,'--version'],[*cxx,'--version']):
        key.update(subprocess.check_output(args))
    base=GEN/'q8-native'
    obj=base/key.hexdigest()[:16]
    obj.mkdir(parents=True,exist_ok=True)
    flags.append('-I'+str(obj))
    marker=obj/'compiled'
    def compile_one(item):
        index,unit=item
        out=obj/f'm{index}.o'
        run(*cxx,*flags,'-c',unit,'-o',out)
        return out
    if marker.exists() and opts.reuse:
        units=[obj/x for x in marker.read_text().splitlines()]
        if not units or not all(x.is_file() for x in units):raise RuntimeError('incomplete native build')
    else:
        marker.unlink(missing_ok=True)
        run(ver,*config,'--Mdir',obj,SIM/'verilator.vlt',
            *[f.name for f in src if f.suffix=='.v'],cwd=RTL)
        cpp=sorted(obj.glob('V'+TOP+'*.cpp'))+[inc/'verilated.cpp',inc/'verilated_threads.cpp']
        print('Compiling',len(cpp),'units for',TOP,flush=True)
        with ThreadPoolExecutor(max_workers=opts.jobs) as pool:
            units=list(pool.map(compile_one,enumerate(cpp)))
        marker.write_text(''.join(f.name+'\n' for f in units))
    if opts.prepare:return
    exe=base/('native.exe' if os.name=='nt' else 'native')
    run('node','sim/q8-native.cjs',base,*(['--stress'] if opts.stress else []))
    run(*cxx,*flags,SIM/'q8_native.cpp',*units,'-o',exe,*(['-pthread'] if os.name!='nt' else []))
    run(exe,base,cwd=RTL)

if __name__=='__main__':
    main()
