"""Optional supervised training of a small driver for an INT8 test case.

Synthetic, game-specific states and a lane-selection rule supply labels.
The independent rollout uses no labels. No road vehicle data or control.
"""
import json
from pathlib import Path
import numpy as np

def examples(rng,n,near=False):
    lane=rng.choice([-40,0,40],n)
    target=np.where(lane>0,-36,36)
    x=rng.integers(-54,55,n)
    gap=rng.integers(0,256,n)
    if near:
        # Include the narrow coasting band and both sides of the boost threshold.
        x[:n//3]=target[:n//3]+rng.integers(-9,10,n//3)
        gap[-n//4:]=rng.integers(120,142,n//4)
    inputs=np.column_stack([2*x,2*lane,gap-128,8*rng.integers(-3,4,n),
        6*rng.integers(-3,5,n),rng.integers(-32,32,n),2*rng.integers(-24,25,n),
        2*rng.integers(0,24,n)])
    turn=np.where(x>target+3,0,np.where(x<target-3,2,1))
    # Pedal demand. The game itself checks fuel and impact protection.
    return inputs,turn,(gap>=130).astype(int)

def train():
    rng=np.random.default_rng(610)
    theta=[rng.normal(0,.45,(16,8)),np.zeros(16),
           rng.normal(0,.35,(4,16)),np.zeros(4)]
    mom=[np.zeros_like(a) for a in theta]
    rms=[np.zeros_like(a) for a in theta]
    def quantized():
        return [np.clip(np.rint(a*s),lo,hi).astype(np.int64) for a,s,lo,hi in zip(
            theta,[16,1024,16,256],[-128,-2**31]*2,[127,2**31-1]*2)]
    for k in range(1,4001):
        x,y,p=examples(rng,256,True)
        w1,b1,w2,b2=quantized()
        # Exact integer forward pass. Use straight-through rounding gradients.
        z=x@w1.T+b1
        h=np.clip((z+32)//64,0,127)
        logits=(h@w2.T+b2)/256.
        e=np.exp(logits[:,:3]-np.max(logits[:,:3],axis=1,keepdims=True))
        g=e/e.sum(axis=1,keepdims=True)
        g[np.arange(len(y)),y]-=1
        g=np.column_stack([g,1/(1+np.exp(-logits[:,3]))-p])/len(y)
        d=(g@(w2/16))*((z>0)&(z<127*64))
        grads=[d.T@(x/64),d.sum(axis=0),g.T@(h/16),g.sum(axis=0)]
        rate=0.035 if k<=3000 else 0.008
        for i,grad in enumerate(grads):
            mom[i]=.9*mom[i]+.1*grad
            rms[i]=.999*rms[i]+.001*grad*grad
            theta[i]-=rate*(mom[i]/(1-.9**k))/(np.sqrt(rms[i]/(1-.999**k))+1e-8)
            if i%2==0:np.clip(theta[i],-8,127/16,out=theta[i])
    return quantized()

def export(params):
    w1,b1,w2,b2=params
    x,y,p=examples(np.random.default_rng(611),10000)
    h=np.clip((x@w1.T+b1+32)//64,0,127)
    logits=h@w2.T+b2
    print('Synthetic holdout, 10000 states, steer matches',int((logits[:,:3].argmax(axis=1)==y).sum()),
          'boost matches',int(((logits[:,3]>0)==p).sum()))
    model={name:a.tolist() for name,a in zip(['w1','b1','w2','b2'],params)}
    vectors=[{'x':a.tolist(),'hidden':b.tolist(),'logits':c.tolist()} for a,b,c in zip(x[:16],h[:16],logits[:16])]
    base=Path(__file__).resolve().parents[2]/'generated'
    base.mkdir(exist_ok=True)
    for name,data in [('driver',model),('vectors',vectors)]:
        (base/(name+'.json')).write_bytes((json.dumps(data,separators=(',',':'))+'\n').encode())

if __name__=='__main__':export(train())
