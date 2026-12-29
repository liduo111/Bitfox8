"""Independent integer/trace oracle for the extracted Bitfox 8 V7.0 kit."""
import binascii
import csv
import hashlib
import json
import re
from pathlib import Path
import struct

ROOT=Path(__file__).resolve().parent
def data(name):
    return (ROOT/name).read_bytes()

def packed(name,kind='i'):
    b=data('g7-'+name+'.bin')
    return struct.unpack('<'+str(len(b)//struct.calcsize(kind))+kind,b)

def rows(name):
    return list(csv.DictReader(data(name).decode().splitlines()))

def signed(v):
    return ((v+2**31)%2**32)-2**31

def verify():
    if not __debug__:
        raise RuntimeError('Run without -O to enable checks')
    files={}
    for line in data('SHA256SUMS.txt').decode().splitlines():
        key,name=line.split('  ',1)
        assert name not in files and Path(name).name==name
        files[name]=key
        assert hashlib.sha256(data(name)).hexdigest()==key,name
    for kernel in ['vector','matmul','stream','panels','digits','fractal']:
        b=data('g7-'+kernel+'.bfg7')
        magic,n,waves,v,budget=struct.unpack_from('<4sHBBI',b)
        assert magic==b'BFG7' and v==1 and 1<=waves<=4 and 1<=budget<2**24
        assert 1<=n<=256 and len(b)==16+n*4
        assert binascii.crc_hqx(b[:-4],65535)==int.from_bytes(b[-4:],'little')
    vector=packed('vector-input')
    assert packed('vector')==tuple(max(0,signed(3*x+7)^(i%64)) for i,x in enumerate(vector))
    print('PASS integrity, six BFG7 programs and 256 vector results')
    ab=packed('matrix-input','b')
    assert len(ab)==32768
    seed=13
    for val in ab:
        seed=signed(seed*1664525+1013904223)
        assert val==seed>>24
    c=packed('matrix')
    assert len(c)==16384 and c==packed('b32-matrix')
    for r in range(128):
        left=ab[128*r:128*r+128]
        for col in range(128):
            base=16384+128*col
            assert c[r*128+col]==sum(a*b for a,b in zip(left,ab[base:base+128]))
    print('PASS B32 = G7 = Python on 16384 matrix entries (2097152 MACs)')
    m=json.loads(data('model.json'))
    buf=data('g7-batch-input.bin')
    assert len(buf)==130048 and struct.unpack_from('<II',buf)==(0x39465842,2000)
    weights=struct.unpack_from('<1776b',buf,16)
    bias=struct.unpack_from('<34i',buf,1792)
    assert list(weights)==m['weights'] and list(bias)==m['bias']
    assert buf[2048:]==data('test.bin')
    hidden=packed('hidden','B')
    assert len(hidden)==48000 and hidden==packed('b32-hidden','B')
    gpu,cpu=packed('scores'),packed('b32-scores')
    assert len(gpu)==len(cpu)==24000
    confusion=[[0]*10 for _ in range(10)]
    for i in range(2000):
        image=buf[2048+64*i:2112+64*i]
        assert any(image) and max(image)<=63
        def dot(x,j,offset,b):
            start=offset+j*len(x)
            return sum(u*v for u,v in zip(x,weights[start:start+len(x)]))+b
        h=tuple(max(0,min(127,(dot(image,j,0,bias[j])+256)//512)) for j in range(24))
        assert hidden[24*i:24*i+24]==h
        scores=tuple(dot(h,j,1536,bias[24+j]) for j in range(10))
        pred=scores.index(max(scores))
        assert gpu[12*i:12*i+11]==cpu[12*i:12*i+11]==scores+(pred,)
        assert 0<gpu[12*i+11]<37555 and cpu[12*i+11]>0
        confusion[i//200][pred]+=1
    assert confusion==m['confusion'] and sum(r[i] for i,r in enumerate(confusion))==1984
    print('PASS B32 = G7 = Python on 48000 activations, 20000 scores, 2000 predictions')
    # Recompute the default Julia image from signed Q12 coordinates.
    image=data('g7-pixels.bin')
    assert len(image)==128*80*4
    for i,(r,g,b,n) in enumerate(struct.iter_unpack('4B',image)):
        x,y=(i%128)*120-7680,(i//128)*120-4800
        count=0
        while x*x+y*y<=67108864 and count<28:
            x,y=(x*x-y*y)//4096-3054,(x*y)//2048+463
            count+=1
        def channel(phase,amp,base):
            t=128-abs((count*13+phase)%256-128)
            return base+t*t*amp//16384
        rgb=(8,14,28) if count==28 else (channel(-13,240,9),channel(23,220,17),channel(55,211,34))
        assert (r,g,b)==rgb and n==count
    print('PASS all 10240 Julia pixels and iteration counts')
    series=json.loads(data('g7.json'))
    assert series['version']=='7.0.0'
    timing=rows('g7-timings.csv')
    assert timing==rows('g7-native.csv') and len(timing)==24
    expected={}
    for name,table in series['matrix']['gpu'].items():
        for q in table:expected[name,128,q['waves']]=q
    for batch in series['digits']:
        for q in batch['gpu']:expected['digits',batch['n'],q['waves']]=q
    for row in timing:
        q=expected.pop((row['program'],int(row['size']),int(row['waves'])))
        assert all(int(row[k])==q[k] for k in row if k not in ('program','size'))
        assert q['input']+q['run']+q['output']==q['total'] and q['total']+q['boot']==q['cold']
    assert not expected
    # The Fox drivers contain the same instructions as the G7 images.
    # BFX2 uses a CRC over the high byte of each word first.
    for name in ['panels','digits']:
        src=data('offload-'+name+'.fox2').decode()
        code=[int(v,16) for v in re.findall(r'gpu_emit\((0x[0-9A-F]+)\)',src)]
        assert 'gpu_begin(4,' in src
        assert struct.pack('<'+'I'*len(code),*code)==data('g7-'+name+'.bfg7')[12:-4]
        rom=data('offload-'+name+'.bfx2')
        magic,header,checksum=struct.unpack_from('<4sII',rom)
        assert magic==b'BFX2' and len(rom)==12+4*(header&65535)
        words=rom[4:8]+rom[12:]
        msb=b''.join(words[j:j+4][::-1] for j in range(0,len(words),4))
        assert binascii.crc_hqx(msb,65535)==checksum
    jobs=rows('g7-offload.csv')
    assert len(jobs)==4
    for row,s,w in zip(jobs,[series['matrix']]+series['digits'],[4,1,2,4]):
        m=s is series['matrix']
        assert row.pop('kernel')==('panels' if m else 'digits')
        q={k:int(v) for k,v in row.items()}
        assert q['size']==(128 if m else s['n']) and q['waves']==w
        gpu=(s['gpu']['panels'] if m else s['gpu'])[w-1]
        assert q['gpu']==gpu['cycles'] and q['first']>q['repeat']>q['gpu']
        assert q['b32_cold']==s['cpu']['cold'] and q['b32_total']==s['cpu']['total']
        assert all(q[k]==gpu[k] for k in ('input','output'))
        io=q['input']+q['output']
        assert q['cold']==q['cpu_boot']+q['first']+io and q['total']==q['repeat']+io
    print('PASS two Fox CPU drivers, embedded G7 words, BFX2 checksums and four offload rows')
    pipe=rows('g7-pipeline.csv')
    assert len(pipe)==8802 and all(i==int(q['clock']) for i,q in enumerate(pipe))
    matrix=series['matrix']['gpu']['panels'][3]
    for column,key in [('issued_wave','issued'),('mac_wave','beats'),('write_wave','vectors')]:
        assert sum(q[column]!='' for q in pipe)==matrix[key]
    for column,key,both in [('read','reads','prefetch'),('store','writes','overlap')]:
        assert sum(int(q[column]) for q in pipe)==matrix[key]
        assert sum(int(q[column]) for q in pipe if q['mac_wave'])==matrix[both]
    print('PASS 24 matching hardware timing rows and 8802 measured pipeline cycles')

if __name__=='__main__':
    verify()
