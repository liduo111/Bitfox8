"""Record Fox 2 on the B32 CPU. All race frames, sound and matrix stores
come from the project model. Install Pillow, numpy and imageio-ffmpeg.
--data reuses a capture from node sim/fox2-bench.cjs --video --capture DIR.
"""
import argparse
import json
import subprocess
from functools import lru_cache
from pathlib import Path
from tempfile import TemporaryDirectory

import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT=Path(__file__).resolve().parents[1]
OUT=ROOT/'generated'
W,H=1600,900
BG,INK,SOFT,EDGE='#0b131b','#f0f6f8','#a3b9c9','#2a3b49'
PANEL,TRACK,PAD='#13202c','#243744','#192c38'
MINT,SKY,AMBER,FOX='#67eac4','#9bbdfc','#ffb26f','#ff784c'
FPS,RATE=30,24000
COUNT,HOLD,MATRIX,TAIL=476,64,270,150
MODES=['hand','tuned','fast']
LABELS=['V6.6  手写 DOT8','手写汇编  /  展开','Fox 2.0  /  快速']
COLORS=[SKY,AMBER,MINT]

def find_font(path,options):
    for f in [path,*options]:
        if f and Path(f).is_file():return str(f)
    raise FileNotFoundError('Pass --font and --mono to select local font files')

def render(folder,face,mono,still):
    stats=json.loads((OUT/'fox2-stats.json').read_text(encoding='utf8'))
    timeline=json.loads((folder/'frames.json').read_text(encoding='utf8'))
    assert len(timeline)==COUNT and timeline[-1]['total']==stats['ridge']['fast']['cycles']
    assert timeline[30]['logits']==[12136,1876,-14730,-32812]
    assert timeline[-1]['hp']==3 and timeline[-1]['rank']==1
    for k in MODES:assert sum(t['costs'][k] for t in timeline)==stats['ridge'][k]['kernel']
    assert (folder/'race.rgb565').stat().st_size==COUNT*320*192*2
    assert (folder/'motor.s16').stat().st_size==COUNT*800*2
    stores=OUT/'fox2-timeline.json'
    subprocess.run(['node','sim/fox2-timeline.cjs',stores],cwd=ROOT,check=True)
    data=json.loads(stores.read_text(encoding='utf8'))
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
        if w>0 and h>0:draw.rounded_rectangle((x,y,x+w-1,y+h-1),min(w//2,h//2,radius),fill=c)
    def rule(x,y,width):
        draw.line((x,y,x+width,y),fill=EDGE,width=2)
    def page(scene,title,hint):
        nonlocal draw
        img=Image.new('RGB',(W,H),BG)
        draw=ImageDraw.Draw(img)
        cell(48,31,42,42,MINT,10)
        cell(57,40,24,24,BG,5)
        cell(63,46,12,12,MINT,2)
        for i in (61,69,77):
            for off in (26,70):draw.line((i,off,i,off+7),fill=MINT,width=3)
        label(108,53,'BITFOX 8',34,INK,True)
        cell(280,34,84,36,'#372a24',7)
        label(322,52,'V7.0',23,AMBER,True,'m')
        label(406,52,scene,23,SOFT,True)
        label(505,52,title,30)
        label(1552,52,hint,22,MINT,True,'r')
        return img
    def progress(n):
        cell(48,878,1504,5,TRACK,2)
        cell(48,878,round(1504*n/(COUNT+HOLD+MATRIX+TAIL)),5,MINT,2)
    draw=None
    base=page('01/03','神经网络赛车  /  每一帧都由 Fox 程序驱动','RIDGELINE.FOX2   >   B32   >   GPU')
    cell(48,106,960,74)
    label(74,143,'云脊竞速',28)
    label(224,144,'INT8    8 > 16 > 4',24,SKY,True)
    cell(1030,106,522,348)
    label(1060,147,'本次决策',26)
    label(1522,148,'SIGNED  INT32',19,SOFT,True,'r')
    rule(1060,179,462)
    cell(1030,474,522,294)
    label(1060,516,'同一次推理的 CPU 周期',25)
    rule(1060,546,462)
    for j,k in enumerate(MODES):
        y=582+j*55
        label(1060,y,LABELS[j],19,COLORS[j])
        cell(1252,y-6,185,12,TRACK,4)
    for x,name in [(48,'场景更新'),(294,'本帧 CPU 周期'),(540,'本帧 GPU 周期'),(786,'累计 CPU 周期')]:
        cell(x,783,222,78)
        label(x+16,804,name,17,SOFT)
    cell(1030,783,522,78,'#13332f')
    def race(i,time):
        nonlocal draw
        img=base.copy()
        draw=ImageDraw.Draw(img)
        t=timeline[i]
        img.paste(Image.fromarray(lut[video[i]]).resize((960,576),Image.Resampling.NEAREST),(48,192))
        label(978,144,f"P{t['rank']} / 9      HP {t['hp']}",26,MINT,True,'r')
        pad=t['proposal']
        for j,action in enumerate(['向左','保持','向右','增压']):
            y=214+j*45
            active=i and [pad&1,not (pad&3),pad&2,pad&16][j]
            v=t['logits'][j] if i else None
            label(1060,y,action,21,MINT if active else SOFT)
            cell(1136,y-6,242,12,TRACK,4)
            draw.line((1257,y-10,1257,y+10),fill='#7792a3',width=2)
            if v:
                w=min(121,max(2,round(abs(v)*121/48000)))
                cell(1257 if v>0 else 1257-w,y-6,w,12,AMBER if v<0 else MINT,3)
            label(1522,y,f'{v:,}' if i else '-',24,MINT if active else INK,True,'r')
        cell(1058,384,466,49,'#1c3642',8)
        action=['保持','向左','向右'][pad&3]+('  +  增压' if pad&16 else '')
        label(1076,408,'完赛    /    第一名' if i==475 else action if i else '正在初始化',22,MINT)
        label(1505,408,f'{i} / 475',22,SKY,True,'r')
        for j,k in enumerate(MODES):
            y=582+j*55
            v=t['costs'][k]
            cell(1252,y-6,round(185*v/560),12,COLORS[j],4)
            label(1522,y,v if i else '-',25,COLORS[j],True,'r')
        label(1060,740,'计时包含特征提取、两层网络与按键选择',18,SOFT)
        for x,val in [(64,f'{i+1} / 476'),(310,t['cpu']),(556,f"{t['gpu']:,}"),(802,f"{t['total']:,}")]:
            label(x,838,val,28,INK,True)
        extra=t['costs']['fast']-t['costs']['tuned']
        label(1060,822,'Fox 相对手写展开版' if i else '装载参数并提交首帧',22,MINT)
        label(1522,822,f'+{extra} 周期' if i else 'BFX2',26,MINT,False,'r')
        progress(time)
        return img
    matrix=page('02/03','矩阵乘法  /  同一时钟下的写回进度','MATRIX.FOX2   >   32 x 32   /   B32')
    label(48,134,'同一组 INT8 输入，1,024 个 INT32 输出。一个格子代表写入 SRAM 的一个结果。',24,SOFT)
    coordinates=[48,556,1064]
    for j,x in enumerate(coordinates):
        cell(x,182,488,592)
        label(x+20,223,LABELS[j],24,COLORS[j])
        for i in range(1024):cell(x+20+i%32*14,264+i//32*14,13,13,TRACK,1)
        cell(x+20,724,448,5,'#203240',2)
    label(48,824,'按内核计数器回放',22,SOFT)
    label(1552,824,'负值  ▪  橙色      正值  ▪  绿色',21,SOFT,False,'r')
    high=max(t['value'] for t in data['fast']['stores'])
    low=min(t['value'] for t in data['fast']['stores'])
    for mode in MODES:
        for entry in data[mode]['stores']:
            val=entry['value']
            ratio=(val/(high if val>=0 else low))**.5
            tint=(255,155,94) if val<0 else (89,238,201)
            entry['color']=tuple(round(a*(1-ratio)+b*ratio) for a,b in zip((35,55,75),tint))
    def grid(frame):
        nonlocal draw
        img=matrix.copy()
        draw=ImageDraw.Draw(img)
        maximum=data['hand']['kernel']
        start,end=data['tuned']['kernel'],data['fast']['kernel']
        if frame<84:current=round(start*frame/84)
        elif frame<126:current=start+round((end-start)*(frame-84)/42)
        else:current=end+round((maximum-end)*min(1,(frame-126)/98))
        label(1552,135,f'{current:,} / {maximum:,}',26,INK,True,'r')
        for x,k,c in zip(coordinates,MODES,COLORS):
            done=0
            for e in data[k]['stores']:
                if e['at']>current:break
                i=e['index']
                cell(x+20+i%32*14,264+i//32*14,13,13,e['color'],1)
                done+=1
            label(x+468,224,f'{done:,} / 1,024',21,c,True,'r')
            cell(x+20,724,round(448*done/1024),5,c,2)
            finished=current>=data[k]['kernel']
            label(x+20,751,'完成' if finished else '计算中',19,c)
            label(x+468,751,f"{min(data[k]['kernel'],current):,} cycles",20,INK,True,'r')
        if current<start:msg='快速版与展开版复用输入，每组算四列'
        elif current<end:msg='慢放  /  手写展开版完成，Fox 还需 '+str(end-current)+' 个周期'
        elif current<maximum:msg='快速版与展开版都已完成，原版继续计算'
        else:msg='三组结果逐项一致，Fox 多用 126 个周期'
        label(800,824,msg,24,MINT,False,'m')
        progress(COUNT+HOLD+frame)
        return img
    def recap():
        nonlocal draw
        img=page('03/03','Fox 2.0 与手写汇编相差多少','B32   /   RTL SIMULATION')
        label(48,142,'两项任务，七种实现。下表比较使用四路 DOT8 的三种版本。',26,SOFT)
        for j,(key,name,unit) in enumerate([('ridge','神经网络赛车','平均每次决策'),('matrix','32 × 32 矩阵','整段矩阵运算')]):
            x=48+j*765
            rec=stats[key]
            cell(x,198,739,514)
            label(x+32,252,name,35)
            label(x+707,255,unit+'  /  CPU 周期',20,SOFT,False,'r')
            rule(x+32,303,675)
            for i,(k,color) in enumerate(zip(MODES,COLORS)):
                y=360+i*77
                n=rec[k]['kernel']
                label(x+32,y,LABELS[i],21,color)
                cell(x+229,y-7,267,14,TRACK,6)
                cell(x+229,y-7,round(267*n/rec['hand']['kernel']),14,color,6)
                label(x+707,y,f'{n/475:.2f}' if not j else f'{n:,}',33,color,True,'r')
            cell(x+31,579,677,97,'#153530',10)
            label(x+55,628,'Fox 比手写展开版多用',24,MINT)
            delta=100*(rec['fast']['kernel']/rec['tuned']['kernel']-1)
            label(x+683,628,f'{delta:.2f}%',48,MINT,True,'r')
        label(48,773,'475 次决策、所有游戏像素和 1,024 个矩阵结果均一致。',25)
        label(48,828,'数据来自仿真。计时排除装载、GPU 绘制及矩阵输入生成。',22,SOFT)
        label(1552,825,'github.com/liduo111/Bitfox8',23,SKY,True,'r')
        progress(COUNT+HOLD+MATRIX+TAIL)
        return img
    race(30,31).save(OUT/'fox2-preview.png')
    grid(132).save(OUT/'fox2-stores.png')
    end=recap()
    end.save(OUT/'fox2-results.png')
    if still:return
    total=COUNT+HOLD+MATRIX+TAIL
    samples=(folder/'motor.s16').read_bytes()+bytes((total-COUNT)*800*2)
    audio=OUT/'fox2-demo.s16'
    audio.write_bytes(samples)
    movie=OUT/'Bitfox8-V7.0-fox2.mp4'
    cmd=[imageio_ffmpeg.get_ffmpeg_exe(),'-hide_banner','-loglevel','error','-y',
         '-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(FPS),'-i','pipe:0',
         '-f','s16le','-ar',str(RATE),'-ac','1','-i',str(audio),
         '-c:v','libx264','-preset','fast','-threads','4','-crf','15','-pix_fmt','yuv420p',
         '-c:a','aac','-b:a','96k','-movflags','+faststart',str(movie)]
    proc=subprocess.Popen(cmd,stdin=subprocess.PIPE)
    try:
        def push(frame,n=1):
            raw=frame.tobytes()
            for _ in range(n):proc.stdin.write(raw)
        for i in range(COUNT):push(race(i,i+1))
        push(race(COUNT-1,COUNT),HOLD)
        for i in range(MATRIX):push(grid(i))
        push(end,TAIL)
    finally:
        proc.stdin.close()
        if proc.wait():raise RuntimeError('Fox 2 video encoder failed')
    print('PASS',movie.name,total,'frames, 476 GPU updates, 380800 motor samples, 3072 timestamped stores')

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
        with TemporaryDirectory(prefix='fox2-demo-',dir=OUT) as d:
            subprocess.run(['node','sim/fox2-bench.cjs','--video','--capture',d],cwd=ROOT,check=True)
            render(Path(d),face,mono,opts.still)
