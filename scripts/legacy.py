"""Compare gameplay pixels and original game ROMs to the V6.0.0 Git tag."""
import os,subprocess
from pathlib import Path
os.chdir(Path(__file__).resolve().parents[1])

def prev(path):
    return subprocess.check_output(['git','show','v6.0.0:generated/'+path])
def now(path):
    return Path('generated/'+path).read_bytes()
def frames(read):
    rows=[list(map(int,r.split(','))) for r in read('golden.csv').decode().splitlines()]
    # The new settings route adds a menu step, flipping front-page parity.
    # Compare every game input, preference and state except that page bit.
    assert all(len(r)==8 for r in rows)
    return [(i,r[:-1]) for i,r in enumerate(rows) if r[1]!=3]
a,b=frames(prev),frames(now)
assert len(a)==len(b)==20 and {m[1] for i,m in a}=={0,1,2,4,5}
assert [m for i,m in a]==[m for i,m in b]
print(len(a),'non-menu frames', sorted({m[1] for i,m in a}))
for f in ['screen.bin','gpu.bin']:
    n=614400
    old,new=prev(f),now(f)
    assert len(old)==40*n and len(new)==41*n
    assert all(old[i*n:i*n+n]==new[j*n:j*n+n] for (i,m),(j,_) in zip(a,b))
    print('PASS',f,len(a)*307200,'old game pixels match v6.0.0')
rom=subprocess.check_output(['git','show','v6.0.0:rtl/cart.mem']).splitlines()
new=Path('rtl/cart.mem').read_bytes().splitlines()
assert all(rom[i*256:i*256+256]==new[i*256:i*256+256] for i in [0,1,2,4,5])
print('PASS all five game banks unchanged')
for item in ['generated/screen.bin','generated/gpu.bin','generated/golden.csv','rtl/cart.mem']:
    state=subprocess.check_output(['git','show','v6.1.0:'+item])
    current=Path(item).read_bytes()
    if item.endswith(('.mem','.csv')):
        state=state.replace(b'\r\n',b'\n')
        current=current.replace(b'\r\n',b'\n')
    assert state==current,item
    print('PASS',item,'matches v6.1.0')
