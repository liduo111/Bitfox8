"""Film the Fox workbench and two real chip replays. Optional presentation
dependencies only. Pass --data to reuse sim/fox-frames.cjs raw captures."""
import argparse
import io
import json
import subprocess
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory

import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'generated'
W,H=1440,810
INK,BASE,CELL,RULE='#f5f4eb','#0c171e','#182831','#334851'
SOFT,A,B='#a9c1ce','#ffa471','#74efca'
FPS=30
INTRO,OUTRO,HOLD=174,111,69

def find_font(path,options):
    for f in [path,*options]:
        if f and Path(f).is_file():return str(f)
    raise FileNotFoundError('Pass --font with a Chinese TrueType or OpenType font')

def workbench():
    """Capture the real HTML. Suppress autonomous animation, and use the same
    single-step control a user sees. Only titles and a pointer are overlaid."""
    with sync_playwright() as pw:
        b=pw.chromium.launch(channel='chrome',headless=True,args=['--mute-audio'])
        page=b.new_page(viewport={'width':W,'height':H},device_scale_factor=1)
        page.add_init_script('window.requestAnimationFrame=()=>1')
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.goto((OUT/'Bitfox8-V6.5.html').resolve().as_uri()+'?lab=fox')
        def click(s):page.evaluate('s=>document.querySelector(s).click()',s)
        def pos(s):
            r=page.locator(s).bounding_box()
            return (round(r['x']+.6*r['width']),round(r['y']+.6*r['height']))
        def shot():
            return Image.open(io.BytesIO(page.screenshot(type='png'))).convert('RGB')
        def advance(n):
            page.evaluate('n=>{for(let i=0;i<n;i++)document.querySelector("#fxFrame").click()}',n)
        click('#fxPlay');advance(9)
        assert page.inner_text('#fxKmh')=='300'
        tune,build,start=map(pos,['#fxTune','#fxBuild','#fxLaunch'])
        note=pos('.fxSpacer');note=(note[0]-32,note[1]-3)
        original=shot()
        click('#fxTune')
        assert 'BOOST_SPEED = 12' in page.input_value('#fxText')
        edited=shot()
        click('#fxBuild');click('#fxPlay');advance(7)
        assert page.inner_text('#fxKmh')=='360'
        assert 'A935' in page.inner_text('#fxUsage')
        tuned=shot()
        click('#fxLaunch')
        assert page.evaluate('m[0]===6 && cabinet.cpu().mode===2 && activeImage.crc===0xa935')
        click('#openFox');click('#fxRestore');click('[data-fx-view="compare"]')
        comparison=shot()
        assert not errors,errors
        b.close()
        return original,edited,tuned,comparison,[tune,build,start],note

def render(folder,face,mono,still=False):
    first,mid,last,comparison,buttons,note=workbench()
    charts=json.loads((folder/'tunes.json').read_text())
    n=max(len(t['frames']) for t in charts)
    assert [len(t['frames']) for t in charts]==[476,426]
    u=np.arange(65536,dtype=np.int32)
    r,g,b=u>>11,(u>>5)&63,u&31
    lut=np.column_stack(((r<<3)|(r>>2),(g<<2)|(g>>4),(b<<3)|(b>>2))).astype(np.uint8)
    streams=[];tracks=[]
    for c in charts:
        size=len(c['frames'])
        streams.append(np.memmap(folder/(str(c['speed'])+'.rgb565'),mode='r',dtype='<u2',shape=(size,384,640)))
        track=np.fromfile(folder/(str(c['speed'])+'.s16'),dtype='<i2')
        assert track.size==size*800
        tracks.append(np.pad(track,(INTRO*800,(n-size+HOLD+OUTRO)*800)))
    audio=folder/'sync.s16'
    np.stack(tracks,axis=1).astype('<i2').tofile(audio)
    @lru_cache(None)
    def font(size,code):
        return ImageFont.truetype(mono if code else face,size)
    def label(x,y,s,size,color=INK,align='lm',code=False):
        draw.text((x,y),str(s),font=font(size,code),fill=color,anchor=align)
    # The two readouts deliberately keep distinct CPU counters. Tuning
    # changes the input workload, so do not treat this as a CPU benchmark.
    base=Image.new('RGB',(W,H),BASE)
    draw=ImageDraw.Draw(base)
    label(49,39,'BITFOX',31)
    label(177,39,'8',31,A)
    label(220,42,'V6.5',19,SOFT,code=True)
    draw.line((299,24,299,57),RULE,2)
    label(335,40,'云脊竞速    /    改一行代码，两路仿真同步发车',23)
    label(1390,42,'FOX   /   CPU + GPU   /   RTL',18,B,'rm',True)
    for j,(x,color,title) in enumerate([(56,A,'标准版'),(744,B,'改装版')]):
        c=charts[j]
        draw.rounded_rectangle((x-10,83,x+649,613),15,CELL)
        draw.rectangle((x+7,102,x+13,128),color)
        label(x+26,113,title,22,color)
        label(x+130,116,'BOOST_SPEED = '+str(c['speed']),20,INK,code=True)
        label(x+625,116,'CRC  '+format(c['crc'],'04X'),17,SOFT,'rm',True)
        for off,s in [(8,'比赛时间'),(174,'当前名次'),(323,'本帧 CPU 周期'),(495,'当前时速')]:
            label(x+off,552,s,15,SOFT)
    draw.rounded_rectangle((46,635,W-46,775),15,CELL)
    label(67,666,'车速',18)
    label(67,692,'km/h',15,SOFT,code=True)
    label(67,739,'90',14,SOFT,code=True)
    left,right=146,1035
    def sx(i):return left+round((right-left)*i/(n-1))
    def sy(speed):return 742-round(84*(speed-90)/270)
    for km in [90,180,270,360]:draw.line((left,sy(km),right,sy(km)),RULE,1)
    for t in range(0,n,90):
        px=sx(t)
        draw.line((px,656,px,745),RULE,1)
        label(px,758,str(t//30)+'s',13,SOFT,'mm',True)
    draw.line((1064,656,1064,754),RULE,2)
    paths=[[(sx(i),sy(v['speed'])) for i,v in enumerate(c['frames'])] for c in charts]
    def interpolate(a,b,rate):
        p=max(0,min(1,rate));p=p*p*(3-2*p)
        return tuple(round(x+(y-x)*p) for x,y in zip(a,b))
    def instruction(image,words,pt=None,pulse=0):
        nonlocal draw
        shot=image.copy();draw=ImageDraw.Draw(shot)
        label(*note,words,16,B,'mm')
        if pt:
            x,y=pt
            if pulse>0:
                rad=round(6+16*pulse)
                draw.ellipse((x-rad,y-rad,x+rad,y+rad),outline=A,width=3)
            p=[(x,y),(x+1,y+24),(x+7,y+18),(x+13,y+28),(x+18,y+25),(x+12,y+15),(x+21,y+15)]
            draw.polygon(p,fill='white',outline='#0c1114',width=2)
        return shot
    def race(i):
        nonlocal draw
        img=base.copy();draw=ImageDraw.Draw(img)
        for j,(x,tint) in enumerate([(56,A),(744,B)]):
            run=charts[j]['frames']
            at=min(len(run)-1,i)
            state=run[at]
            img.paste(Image.fromarray(lut[streams[j][at]]),(x,144))
            seconds=(at+1)/30
            for off,value in [(8,f'{seconds:05.2f} s'),(174,'P'+str(9-state['passed'])),
                              (323,state['clocks']),(495,str(state['speed'])+' km/h')]:
                label(x+off,585,value,23,tint if off in (8,495) else INK,code=True)
            if at>0:draw.line(paths[j][:at+1],tint,width=4 if not j else 2)
            px,py=paths[j][at]
            draw.ellipse((px-4,py-4,px+4,py+4),tint)
        if i>=n-1:
            diff=(n-len(charts[1]['frames']))/30
            label(1097,669,'同为第一名  ·  耐久 3 / 3',17,INK)
            label(1097,716,'提前 %.2f 秒'%diff,29,B)
            label(1097,753,'426 / 476  UPDATES',15,SOFT,code=True)
        else:
            label(1097,667,'同步回放   /   30 帧每秒',17,SOFT)
            label(1097,708,'#%03d'% (i+1),33,INK,code=True)
            label(1097,750,'改装版已冲线' if i>=425 else '车速来自 CPU 的 RAM 地址 $07',16,B)
        return img
    cover=race(69)
    cover.save(OUT/'fox-tunes.png')
    if still:return
    movie=OUT/'Bitfox8-V6.5-demo.mp4'
    args=[imageio_ffmpeg.get_ffmpeg_exe(),'-hide_banner','-loglevel','error','-y',
          '-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r','30','-i','pipe:0',
          '-f','s16le','-ar','24000','-ac','2','-i',str(audio),
          '-c:v','libx264','-preset','fast','-threads','4','-crf','15','-pix_fmt','yuv420p',
          '-c:a','aac','-b:a','144k','-movflags','+faststart',str(movie)]
    proc=subprocess.Popen(args,stdin=subprocess.PIPE)
    try:
        def push(frame):proc.stdin.write(frame.tobytes())
        for i in range(INTRO):
            ix=min(2,i//58)
            pt=interpolate([buttons[0],buttons[0],buttons[1]][ix],buttons[ix],(i%58-16)/25)
            pulse=max(0,1-abs(52-i%58)/6)
            caption=['01    调高增压速度','02    编译这份 Fox 源码','03    程序已通过校验，准备发车'][ix]
            push(instruction([first,mid,last][ix],caption,pt,pulse))
        for i in range(n+HOLD):push(race(min(n-1,i)))
        final=instruction(comparison,'标准赛道    /    Fox 与手写汇编的实测对照')
        for i in range(OUTRO):push(final)
    finally:
        proc.stdin.close()
        if proc.wait()!=0:raise RuntimeError('encoder failed')
    print('PASS',movie.name,INTRO+n+HOLD+OUTRO,'frames at 30 fps, two independent 24 kHz PCM channels')

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--font')
    parser.add_argument('--mono')
    parser.add_argument('--data',type=Path)
    parser.add_argument('--still',action='store_true')
    opts=parser.parse_args()
    font=find_font(opts.font,['C:/Windows/Fonts/msyhbd.ttc','/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'])
    mono=find_font(opts.mono,['C:/Windows/Fonts/consolab.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf',font])
    if opts.data:render(opts.data,font,mono,opts.still)
    else:
        with TemporaryDirectory(prefix='fox-',dir=OUT) as temp:
            subprocess.run(['node','sim/fox-frames.cjs',temp],cwd=ROOT,check=True)
            render(Path(temp),font,mono,opts.still)
