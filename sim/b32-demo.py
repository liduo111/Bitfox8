"""Record the B32 race, 24 kHz RTL motor and debugger. Use --still to
render the preview, --data to reuse a b32-race.cjs --video --capture folder."""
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
W,H=1600,900
BG,INK,SOFT,EDGE='#0b131b','#edf2ef','#a8bbc8','#2a3b49'
PANEL,TRACK,PAD='#121f29','#243744','#192c38'
MINT,LILAC,AMBER,FOX='#71eac4','#b1b5ff','#ffb96f','#ff784c'
FPS,RATE=30,24000
COUNT,HOLD=476,64

def find_font(path,options):
    for f in [path,*options]:
        if f and Path(f).is_file():return str(f)
    raise FileNotFoundError('Pass --font and --mono to select local font files')

def workbench():
    """Use the published deep links. Every screenshot comes from the offline HTML."""
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',headless=True,args=['--mute-audio'])
        p=browser.new_page(viewport={'width':1460,'height':808},offline=True)
        errors=[]
        p.on('pageerror',lambda e:errors.append(str(e)))
        def go(path):
            p.goto((OUT/'Bitfox8-V6.7.html').as_uri()+'?lab=b32&'+path)
        def click(s):p.locator(s).click()
        def capture(s):
            p.mouse.move(1,1)
            lab=p.locator('#b32Lab')
            box=lab.bounding_box()
            mark=p.locator(s).bounding_box()
            img=Image.open(io.BytesIO(lab.screenshot(animations='disabled'))).convert('RGB')
            d=ImageDraw.Draw(img)
            x,y=mark['x']-box['x'],mark['y']-box['y']
            d.rounded_rectangle((x-4,y-4,x+mark['width']+4,y+mark['height']+4),8,outline=AMBER,width=3)
            return img
        go('decision=30')
        assert '−32,812' in p.inner_text('.bScores')
        decision=capture('.bScores>div:last-child')
        go('break=dot')
        assert p.inner_text('#bPC')=='0x0018'
        click('#bRadix')
        dest='#bRegs>div:nth-child(4)'
        assert p.inner_text(dest+' b')=='-100'
        before=capture(dest)
        click('#bStep')
        assert p.inner_text(dest+' b')=='16150'
        after=capture(dest)
        click('[data-b-tab=compare]')
        results=capture('#bBench')
        assert not errors,errors
        browser.close()
        return [decision,before,after,results]

def render(folder,face,mono,still):
    timeline=json.loads((folder/'frames.json').read_text(encoding='utf8'))
    assert len(timeline)==COUNT and timeline[-1]['total']==332907
    assert timeline[30]['logits']==[12136,1876,-14730,-32812]
    assert timeline[-1]['hp']==3 and timeline[-1]['rank']==1
    assert sum(t['decision'] for t in timeline)==261597
    assert sum(t['scalar'] for t in timeline)==708097
    assert (folder/'race.rgb565').stat().st_size==COUNT*320*192*2
    assert (folder/'motor.s16').stat().st_size==COUNT*800*2
    video=np.memmap(folder/'race.rgb565',dtype='<u2',mode='r',shape=(COUNT,192,320))
    values=np.arange(65536,dtype=np.int32)
    r,g,b=values>>11,(values>>5)&63,values&31
    lut=np.column_stack(((r<<3)|(r>>2),(g<<2)|(g>>4),(b<<3)|(b>>2))).astype(np.uint8)

    @lru_cache(maxsize=None)
    def font(size,code):
        return ImageFont.truetype(mono if code else face,size)
    def label(x,y,s,n,c=INK,code=False,align='l'):
        f=font(n,code)
        s=str(s)
        a,b,r,h=draw.textbbox((0,0),s,font=f)
        dx={'l':0,'r':-(r-a),'m':-(r-a)//2}[align]
        draw.text((x+dx-a,y-(b+h)//2),s,fill=c,font=f)
    def cell(x,y,w,h,c=PANEL,radius=14):
        draw.rounded_rectangle((x,y,x+w-1,y+h-1),radius,fill=c)
    def rule(x,y,width):
        draw.line((x,y,x+width,y),fill=EDGE,width=2)
    def stamp():
        cell(48,35,42,42,MINT,9)
        cell(57,44,24,24,BG,4)
        cell(63,50,12,12,MINT,2)
        for i in (61,69,77):
            for off in (30,74):draw.line((i,off,i,off+7),fill=MINT,width=3)
        label(108,57,'BITFOX 8',35,INK,True)
        cell(280,38,84,36,'#372a24',7)
        label(322,56,'V6.7',23,AMBER,True,'m')
    base=Image.new('RGB',(W,H),BG)
    draw=ImageDraw.Draw(base)
    stamp()
    label(402,56,'云脊竞速',30)
    label(566,58,'/   B32 NEURAL DRIVER',23,SOFT,True)
    label(1552,56,'BFX2   /   541 WORDS   /   CRC B051',21,SOFT,True,'r')
    rule(48,102,1504)
    cell(44,126,968,584,EDGE,8)
    cell(1040,126,512,584)
    cell(48,734,960,124)
    cell(1040,734,512,124)
    label(1068,165,'车载推理',27)
    label(1524,165,'INT8    8 → 16 → 4',20,MINT,False,'r')
    rule(1068,194,456)
    label(1068,223,'输入特征',18,SOFT)
    label(1524,223,'FEATURES',16,SOFT,True,'r')
    label(1068,317,'隐藏层',18,SOFT)
    label(1524,317,'ACTIVATIONS',16,SOFT,True,'r')
    rule(1068,424,456)
    label(1068,454,'驾驶分数',18,SOFT)
    label(1524,454,'INT32',16,SOFT,True,'r')
    for x in (288,522,766):
        draw.line((x,756,x,835),fill=EDGE,width=2)
    for x,s in [(74,'画面更新'),(315,'本帧 CPU 周期'),(550,'网络决策周期'),(794,'GPU 绘制周期')]:
        label(x,768,s,19,SOFT)
    label(1068,762,'同一次推理所需周期',18,SOFT)
    label(1068,799,'MAC',18,LILAC,True)
    label(1068,832,'DOT8',18,MINT,True)
    def race(i):
        nonlocal draw
        t=timeline[i]
        img=base.copy()
        draw=ImageDraw.Draw(img)
        raw=Image.fromarray(lut[video[i]])
        img.paste(raw.resize((960,576),Image.Resampling.NEAREST),(48,130))
        for j in range(8):
            x=1068+58*j
            cell(x,247,50,42,TRACK,6)
            v=t['features'][j] if t['features'] else None
            label(x+25,267,'-' if v is None else v,18,INK,True,'m')
        for j,v in enumerate(t['hidden']):
            x=1068+29*j
            cell(x,346,21,54,TRACK,4)
            if v:
                h=max(3,round(v*54/127))
                cell(x,400-h,21,h,MINT,min(h//2,4))
        pad=t['pad']
        for j,text in enumerate(['左转','保持','右转','增压']):
            y=496+j*41
            active=i>0 and [pad&1,not (pad&3),pad&2,pad&16][j]
            value=t['logits'][j] if i else None
            color=MINT if active else SOFT
            label(1068,y,text,20,color)
            cell(1132,y-5,249,10,TRACK,4)
            draw.line((1256,y-10,1256,y+10),fill='#708693',width=2)
            if value:
                width=min(124,max(2,round(abs(value)*124/48000)))
                cell(1257 if value>0 else 1256-width,y-5,width,10,AMBER if value<0 else color,3)
            label(1524,y,'-' if value is None else f'{value:,}',24,color,True,'r')
        cell(1068,647,456,42,'#183b35',8)
        action=['保持','向左','向右'][pad&3]+('  +  增压' if pad&16 else '')
        label(1083,667,'完赛    第一名' if i==475 else action if i else '初始化',19,MINT)
        label(1509,667,f"P{t['rank']} / 9     HP {t['hp']}",19,MINT,True,'r')
        for x,v,col in [(74,f"{i+1:03} / 476",INK),(315,t['clocks'],INK),(550,t['decision'] or '-',MINT),(794,f"{t['gpu']:,}",INK)]:
            label(x,813,v,32,col,True)
        for k,y,c in [('scalar',799,LILAC),('decision',832,MINT)]:
            cell(1137,y-6,298,12,TRACK,5)
            if i:cell(1137,y-6,round(298*t[k]/1500),12,c,5)
            label(1524,y,f"{t[k]:,}" if i else '-',20,c,True,'r')
        draw.line((48,880,1552,880),fill=TRACK,width=5)
        draw.line((48,880,48+round(1504*(i+1)/476),880),fill=MINT,width=5)
        return img
    race(30).save(OUT/'b32-race.png')
    if still:return
    def annotated(shot,title,subtitle):
        nonlocal draw
        img=Image.new('RGB',(W,H),BG)
        draw=ImageDraw.Draw(img)
        stamp()
        label(400,56,title,27)
        label(1552,56,subtitle,23,AMBER,True,'r')
        x=(W-shot.width)//2
        assert x>8 and shot.height<=H-112
        img.paste(shot,(x,102))
        return img
    shots=workbench()
    scenes=[
        (90,'第 30 次决策   /   不增压','INT32   -32,812     |     INT16   +32,724'),
        (60,'执行前   /   4 组带符号乘法','DOT8 r3, r1, r2     |     r3 = -100'),
        (60,'单步提交   /   四路乘积累加到 r3','-100 + 16,384 + 8 - 15 - 127 = 16,150'),
        (90,'475 次推理   /   选择全部一致','MAC   1,490.73   |   DOT8   550.73 CYCLES')]
    tail=HOLD+sum(d for d,*_ in scenes)
    assert COUNT+tail==28*FPS
    samples=(folder/'motor.s16').read_bytes()+bytes(tail*800*2)
    audio=OUT/'b32-demo.s16'
    audio.write_bytes(samples)
    movie=OUT/'Bitfox8-V6.7-demo.mp4'
    cmd=[imageio_ffmpeg.get_ffmpeg_exe(),'-hide_banner','-loglevel','error','-y',
         '-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(FPS),'-i','pipe:0',
         '-f','s16le','-ar',str(RATE),'-ac','1','-i',str(audio),
         '-c:v','libx264','-preset','fast','-threads','4','-crf','15','-pix_fmt','yuv420p',
         '-c:a','aac','-b:a','96k','-movflags','+faststart',str(movie)]
    proc=subprocess.Popen(cmd,stdin=subprocess.PIPE)
    try:
        def push(frame,n=1):
            data=frame.tobytes()
            for _ in range(n):proc.stdin.write(data)
        for i in range(COUNT):push(race(i))
        push(race(COUNT-1),HOLD)
        for n,(shot,(duration,title,subtitle)) in enumerate(zip(shots,scenes)):
            card=annotated(shot,title,subtitle)
            card.save(OUT/f'b32-tour-{n}.png')
            push(card,duration)
    finally:
        proc.stdin.close()
        if proc.wait():raise RuntimeError('B32 video encoder failed')
    print('PASS',movie.name,'840 frames, 476 measured race updates, 380800 signed motor samples, 4 offline debugger views')

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--data',type=Path)
    parser.add_argument('--still',action='store_true')
    parser.add_argument('--font')
    parser.add_argument('--mono')
    opts=parser.parse_args()
    face=find_font(opts.font,['C:/Windows/Fonts/msyhbd.ttc','/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'])
    mono=find_font(opts.mono,['C:/Windows/Fonts/consolab.ttf','/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf',face])
    if opts.data:render(opts.data,face,mono,opts.still)
    else:
        with TemporaryDirectory(prefix='b32-demo-',dir=OUT) as d:
            subprocess.run(['node','sim/b32-race.cjs','--video','--capture',d],cwd=ROOT,check=True)
            render(Path(d),face,mono,opts.still)
