"""Build the read-only sprite/character/scanline tables. No game frames are used.
The 3 background/sprite artists are the same original functions as V1.
All .mem files are checked in, so this tool is optional for reproduction.
"""
import math,colorsys,json,re
from pathlib import Path
from playwright.sync_api import sync_playwright
from math import floor
def put(name,words,bits):
    words=list(words)
    assert all(0<=x<2**bits for x in words)
    Path('rtl/'+name+'.mem').write_text(''.join(('%0*x\n'%((bits+3)//4,x))for x in words))
def rnd(n):return floor(n+0.5)
def rgb(r,g,b):return (int(r)>>3)<<11|(int(g)>>2)<<5|(int(b)>>3)
def col(v):return rgb(*bytes.fromhex(v))
def grad(cols,idx):
    v=min(.999999,max(0,idx))*(len(cols)-1)
    a,b=(bytes.fromhex(k) for k in cols[int(v):int(v)+2])
    return rgb(*(rnd(x+(v%1)*(y-x))for x,y in zip(a,b)))
def clip(n,w):return n&((1<<w)-1)
src=Path('site/video.js').read_text(encoding='utf8')
# Static skyline silhouettes, windows and water texture on transparent film.
src=src.replace('alpha:false','alpha:true')
src=src[:src.index('    r(0,0,W,104')]+'''    const sunX=177;
    stars(62,51,0);
'''+src[src.index('    seed=123;'):]
src=src[:src.index('    for(let i=0;i<2;i++){',src.index('function orbit'))]+'''
  }
  this.art=(id)=>{
    g.clearRect(0,0,320,192);
    if(id===0)city(0);
    if(id===1){orbit([0,0,0,0,0,0,0,0,0]);txt('LUNAR COURT',127,184,'#b9cce6')}
    if(id===2)palm(28,54,52,1);
    if(id>2) sports(40,24,id-4);
    const [w,h]=[[320,144],[320,192],[64,72]][id]||[80,48];
    const d=g.getImageData(0,0,w,h).data;
    let p=[];
    for(let j=0;j<d.length;j+=4){
      const v=((d[j]>>3)<<11)|((d[j+1]>>2)<<5)|(d[j+2]>>3);
      p.push(d[j+3]<(id>2?130:60)?0:v||1);
    }
    return p;
  };
}'''
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome',headless=True)
    page=b.new_page()
    page.add_script_tag(content=src)
    page.evaluate("()=>{const c=document.createElement('canvas');c.width=320;c.height=192;window.artist=new Video(c)}")
    sky,moon,palm,l,s,r=[page.evaluate('i=>artist.art(i)',i) for i in range(6)]
    b.close()
put('city',sky,16)
put('moon',moon,16)
put('sports',l+s+r,16)
put('leaf',[int(n!=0)for n in palm],1)
def roadrows():
    for y in range(256):
        d=min(1,max(0,(y-94)/98))
        w=rnd(6+d*185)
        edge=max(1,rnd(d*12))
        stripe=max(1,rnd(d*4))
        dash=int(1500/(max(0,y-94)+3))%32
        yield (w<<24)|(edge<<20)|(stripe<<17)|(dash<<12)|(rnd(w*.285)<<6)|rnd(w*.10)
def curverows():
    for y in range(256):
        d=min(1,max(0,(y-94)/98))
        yield rnd(1024*.285*(1-d)**2)<<8|rnd(1024*.87*.19*(1-d))
def road_colors():
    for y in range(256):
        d=min(1,max(0,(y-94)/98))
        yield grad(['2a2149','0a091d'],d*.51)<<16|grad(['2d234e','0a091d'],d*.51)
def skyrows():
    for y in range(256):
        skycolor=grad(['100f3e','38227a','a03589','fa6276','ff984d','ffdd92'],(y+.5)/102)
        sun=grad(['ffffbf','fff087','ffb84b','ff6663'],(y+.5-29)/67)
        h=y-62
        if (h>17 and h%5<=2) or (h>6 and h%5<=1) or (h>-4 and h%5==0): sun=0
        yield skycolor<<16|sun
def crystals():
    for z in range(256):
        depth=.04+.94*(z/256)**2
        yield (rnd(94+depth*88)<<24)|(rnd(2+depth*11)<<20)|(rnd(256*depth*1.18)<<11)|(rnd(256*.285*(1-depth)**2)<<4)|rnd(.87*.19*(1-depth)*64)
def trees():
    for slot in range(8):
        for t in range(32):
            d=1/(1+(slot*64+64-t*2)*.032)
            w=rnd(14+310*d)
            yield (rnd(94+98*d)<<24)|(w<<15)|(rnd(52*128/(224*d))<<5)|rnd((1-d)*31)
put('road',roadrows(),32);put('curve',curverows(),18);put('asphalt',road_colors(),32)
put('sky',skyrows(),32);put('gem',crystals(),32);put('trees',trees(),32)
glyph=dict(re.findall("'?([0-9A-Z+/:.-])'?:'([a-f0-9]{14})'",Path('site/video.js').read_text()))
assert set('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ')<=set(glyph)
put('font',[int(glyph.get(chr(c),'00'*7)[y*2:y*2+2]or '0',16) for c in range(128) for y in range(8)],5)
put('bcd',[((i//100)<<8)|((i//10%10)<<4)|(i%10)for i in range(256)],12)
put('phosphor',[rgb(*(int((v*255)*(.10+.90*(k/15)**2))for v in colorsys.hls_to_rgb(h/16,.62,.87))) for h in range(16) for k in range(16)],16)
print('City, water, planet, car, glyphs, palm and perspective ROMs built.')
