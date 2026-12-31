"""Independent Verilator replay for the complete M76 configuration.

Build in a private directory. Only reuse a matching set of object files
when explicitly requested. The portable Wasm and native Verilog builds
share pin stimuli, never internal register or RAM access.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import sys

ROOT=Path(__file__).resolve().parents[1]
GEN=ROOT/'generated'
RTL=ROOT/'rtl'
SIM=ROOT/'sim'
TOP='bf_b32_soc'

def run(*args,cwd=ROOT):
    print('>',*args[:4],flush=True)
    subprocess.run(args,cwd=cwd,check=True)

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--rows',type=int,choices=(16,32),default=16)
    p.add_argument('--jobs',type=int,default=2)
    p.add_argument('--prepare',action='store_true',help='compile the Verilated model only')
    p.add_argument('--reuse',action='store_true',help='reuse matching model objects from a previous build')
    p.add_argument('--model',help='path to matching portable model')
    p.add_argument('--cpu',action='store_true',help='also run the long B32 reference workloads')
    p.add_argument('--async-ddr',action='store_true',help='boot BFX2 with independent external and system clocks')
    a=p.parse_args()
    if a.jobs<1:p.error('positive job count required')
    if a.async_ddr and (a.model or a.cpu):p.error('the async model uses its own firmware and timing')
    base=GEN/(('async-m76-r' if a.async_ddr else 'native-m76-r')+str(a.rows))
    base.mkdir(parents=True,exist_ok=True)
    path=Path(os.environ.get('VERILATOR_ROOT','/usr/share/verilator'))
    inc=path/'include'
    ver=shutil.which('verilator_bin') or shutil.which('verilator')
    if not ver or not (inc/'verilated.cpp').is_file():
        p.error('install Verilator and point VERILATOR_ROOT to its share directory')
    cxx=['zig','c++'] if os.name=='nt' else [os.environ.get('CXX','c++')]
    flags=['-O2','-std=c++20','-DNDEBUG','-I'+str(inc),'-I'+str(inc/'vltstd')]
    config=['-GM76=1','-GASYNC_DDR='+str(int(a.async_ddr)),'-GNPU_LG='+str(a.rows.bit_length()-1)]
    source=sorted(r for r in RTL.iterdir() if r.suffix in ('.v','.vh','.mem'))+[SIM/'verilator.vlt']
    key=hashlib.sha256(str(cxx+flags+config).encode())
    for f in source:
        key.update(f.name.encode());key.update(f.read_bytes())
    key.update(subprocess.check_output([ver,'--version']))
    key.update(subprocess.check_output([*cxx,'--version']))
    obj=base/key.hexdigest()[:16]
    obj.mkdir(exist_ok=True)
    status=obj/'compiled'
    flags+=['-I'+str(obj),'-I'+str(base)]
    def compile_one(item):
        n,f=item
        out=obj/('file'+str(n)+'.o')
        subprocess.run([*cxx,*flags,'-c',f,'-o',out],check=True)
        return out
    if a.reuse and status.is_file():
        units=[obj/f for f in status.read_text().splitlines()]
        if not all(f.is_file() for f in units):raise ValueError('incomplete build')
    else:
        if status.exists():status.unlink()
        run(ver,'--cc','--top-module',TOP,'-Wno-WIDTH','--Mdir',obj,*config,
            SIM/'verilator.vlt',*[f.name for f in source if f.suffix=='.v'],cwd=RTL)
        units=sorted(obj.glob('V'+TOP+'*.cpp'))+[inc/'verilated.cpp',inc/'verilated_threads.cpp']
        print('Compiling',len(units),'translation units, jobs',a.jobs,flush=True)
        with ThreadPoolExecutor(max_workers=a.jobs) as pool:
            units=list(pool.map(compile_one,enumerate(units)))
        status.write_text(''.join(f.name+'\n' for f in units))
    if a.prepare:return
    exe=base/('native.exe' if os.name=='nt' else 'native')
    if a.async_ddr:
        run(*cxx,*flags,SIM/'m76_async.cpp',*units,'-o',exe,*(['-pthread'] if os.name!='nt' else []))
        run(exe,GEN/'fox2-m76.bfx2',base/'clocks.csv',str(a.rows),cwd=RTL)
        return
    model=a.model or str(GEN/('m76.wasm' if a.rows==16 else 'm76-r32.wasm'))
    run('node','sim/m76-replay.cjs',base,model,str(a.rows))
    run(*cxx,*flags,SIM/'nativem76.cpp',*units,'-o',exe,*(['-pthread'] if os.name!='nt' else []))
    run(exe,base,*(['--cpu'] if a.cpu else []),cwd=RTL)
    # Retain small fixtures and the report, regenerate the pin changes on demand.
    (base/'frames.bin').unlink()

if __name__=='__main__':
    main()
