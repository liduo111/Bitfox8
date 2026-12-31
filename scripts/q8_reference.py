"""Independently reproduce every Q8 value from the original fixtures with NumPy."""
from pathlib import Path
import argparse
import json
import subprocess
import numpy as np

ROOT=Path(__file__).resolve().parents[1]
DUMPS=ROOT/'generated/q8-dumps'
DIGITS=ROOT/'experiments/digits'


def read(name,dtype='<i4'):
    return np.fromfile(DUMPS/(name+'.bin'),dtype=dtype)


def matrix():
    state=13
    raw=bytearray()
    for _ in range(32768):
        state=(state*1664525+1013904223)&0xffffffff
        raw.append(state>>24)
    operands=np.frombuffer(raw,dtype='i1')
    np.testing.assert_array_equal(read('matrix-input','i1'),operands)
    a,b=operands.reshape(2,128,128).astype('i8')
    expected=a@b.T
    for n in range(1,5):
        np.testing.assert_array_equal(read(f'matrix-{n}').reshape(128,128),expected)
    print('PASS NumPy INT64, both operands and 4 x 16384 exact INT32 products')


def network():
    model=json.loads((DIGITS/'model.json').read_bytes())
    w=np.array(model['weights'],dtype='i8')
    b=np.array(model['bias'],dtype='i8')
    for mode in ['digits','one','latency']:
        images=(np.fromfile(DIGITS/'test.bin',dtype='u1').reshape(2000,64) if mode=='digits'
                else np.array(model['examples'][:1],dtype='u1'))
        raw=read(mode+'-input','u1')
        np.testing.assert_array_equal(raw[:8].view('<u4'),[0x39465842,len(images)])
        np.testing.assert_array_equal(raw[16:1792].view('i1'),w)
        np.testing.assert_array_equal(raw[1792:1928].view('<i4'),b)
        np.testing.assert_array_equal(raw[2048:].reshape(images.shape),images)
        sums=images.astype('i8')@w[:1536].reshape(24,64).T+b[:24]
        hidden=np.clip((sums+256)//512,0,127)
        scores=hidden@w[1536:].reshape(10,24).T+b[24:]
        predicted=scores.argmax(axis=1)
        for n in range(1,5):
            out=read(f'{mode}-{n}').reshape(len(images),12)
            np.testing.assert_array_equal(read(f'{mode}-{n}-hidden','u1').reshape(-1,24),hidden)
            np.testing.assert_array_equal(out[:,:10],scores)
            np.testing.assert_array_equal(out[:,10],predicted)
            if not np.all(out[:,11]>0):
                raise ValueError('Invalid cycle stamps')
        if mode=='digits':
            accurate=int(np.sum(predicted==np.arange(2000)//200))
            if accurate!=1984:
                raise ValueError(f'Unexpected accuracy {accurate}')
    print('PASS NumPy BXF9, 4 x (48000 activations, 20000 scores, 2000 decisions), 1984/2000 labels')
    print('PASS identical first example under image and neuron partitioning on one to four cores')


def escape():
    y,x=np.indices((80,128),dtype='i8')
    cx=x*104-9024
    cy=(y-40)*112
    real,imag,count=(np.zeros_like(x) for _ in range(3))
    active=np.ones_like(x,dtype=bool)
    for _ in range(48):
        active&=real**2+imag**2<=4*4096**2
        a=real[active]
        b=imag[active]
        real[active]=(a**2-b**2)//4096+cx[active]
        imag[active]=(a*b)//2048+cy[active]
        count+=active
    for n in range(1,5):
        np.testing.assert_array_equal(read(f'fractal-{n}').reshape(80,128),count)
    print('PASS NumPy Q12, 4 x 10240 escape counts including negative rounding')


def channels():
    src=read('signal-input').astype('i8')
    x=src[2:-2]
    np.testing.assert_array_equal(src,np.pad(x,2,mode='wrap'))
    if len(x)!=1024 or np.abs(x).max()>2047:
        raise ValueError('Invalid digitizer input')
    smooth=(np.convolve(src,[1,4,6,4,1],mode='valid')+8)//16
    slope=np.convolve(src,[1,2,0,-2,-1],mode='valid')//4
    env=0
    level=-1024
    next_edge=0
    envelope=[]
    trigger=[]
    for i,sample in enumerate(x):
        change=abs(sample)-env
        env+=change//(4 if change>0 else 32)
        envelope.append(env)
        if i>=next_edge and sample*level< -384*1024:
            next_edge=i+8
            level=-level
        trigger.append(level)
    for n in range(1,5):
        np.testing.assert_array_equal(read(f'signal-{n}').reshape(4,-1),[smooth,slope,envelope,trigger])
    print('PASS NumPy four independent signal paths, 4 x 4096 outputs')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--reuse',action='store_true',help='use existing q8-bench readbacks')
    if not parser.parse_args().reuse:
        subprocess.run(['node','sim/q8-bench.cjs'],cwd=ROOT,check=True)
    matrix()
    network()
    escape()
    channels()
