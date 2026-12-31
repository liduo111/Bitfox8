"""Record the measured Q8 runs with captions, or capture clean README images.

Run after build.py with Playwright, Chrome and imageio-ffmpeg. Movie time
is presentation time. Only the on-screen cycle counters describe the RTL.
"""
import argparse
import json
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
GEN=ROOT/'generated'
PAGE=(GEN/'Bitfox8-V8.1-quad.html').as_uri()
REF=json.loads((ROOT/'reports/q8-bench.json').read_bytes())
FPS=24
CSS="""
body{padding-left:330px;overflow:hidden}
.bar,main{width:calc(100% - 54px)}
header,.bar{height:66px}
main{padding-top:20px}
#setup{margin-bottom:10px}
#guide{background:#13272c;color:#fbfbf1;padding:33px 29px 30px;position:fixed;inset:0 auto 0 0;
 width:330px;display:flex;flex-direction:column;z-index:80;border-right:4px solid #284047}
#guide .eyebrow{display:flex;justify-content:space-between;align-items:center;font:700 16px var(--mono);
 letter-spacing:.08em;color:#71e0c3}
#guide .eyebrow span{font-size:14px;color:#d3dfdb}
#guide .ticks{display:flex;gap:6px;padding-top:18px}
#guide .ticks i{height:4px;flex:1;background:#354c50;border-radius:3px}
#guide .ticks .past{background:#6ae3bf}#guide .ticks .here{background:#ff9560}
#guide .kicker{font:700 16px var(--mono);color:#ffa470;letter-spacing:.08em;margin-top:80px}
#guide .hero{font-weight:750;font-size:34px;letter-spacing:-.03em;margin-top:14px}
#guide .big{font:750 52px/1.2 var(--mono);color:#71e0c3;letter-spacing:-.05em;margin-top:26px}
#guide .unit{font-size:16px;color:#dae7e4;margin:7px 0 29px}
#guide .zh{border-top:1px solid #425655;padding-top:21px;font-size:18px;line-height:1.85}
#guide .en{font-size:16px;color:#bed2ce;line-height:1.55;margin-top:17px}
#guide .foot{border-top:1px solid #425655;margin-top:auto;padding-top:18px;font:14px/1.75 var(--mono);color:#b3ccc6}
#guide .foot b{color:#fcfcf8}
#guide .foot i{color:#ffa470}
body[data-stage=trace] #setup, body[data-stage=trace] #progress,
body[data-stage=code] #setup, body[data-stage=code] #progress{display:none}
body[data-stage=trace] #trace,body[data-stage=code] #code{margin-top:14px}
body[data-stage=code] .ide{height:425px}
body[data-stage=fit] #results>.paper:first-of-type{display:none}
body[data-stage=fit] #results .grid2,body[data-stage=fit] #proof{display:none}
body[data-stage=fit] #layouts td{padding-block:13px}
body[data-stage=fit] #results .title{margin-bottom:22px}
body[data-stage=fit] #results>div.title+.paper{display:none}
body[data-stage=fit] #results>article{display:none}
footer,#method,#phases{display:none}
body[data-stage=trace] #tasks,body[data-stage=code] #tasks{display:none}
body[data-stage=trace] main,body[data-stage=code] main{padding-top:12px}
#progress{opacity:0}
#guide~*{scroll-behavior:auto}
button{transition:none!important}
"""


def load(p,query,ref=None,n=4):
    p.goto(PAGE+'?'+query,timeout=120000)
    if ref:
        p.wait_for_selector('#state[data-type=done], #state[data-type=fail]',timeout=120000)
        assert p.locator('#state').get_attribute('data-type')=='done',p.inner_text('#notice')
        assert int(p.locator('#cursor').get_attribute('max'))==REF[ref]['runs'][n-1]['clocks']
    else:
        p.wait_for_selector('#layouts tbody tr')
        assert p.locator('#layouts tbody tr').count()==8


def slide(p,i,stage,kicker,title,value,unit,zh,en):
    p.add_style_tag(content=CSS)
    p.evaluate("""([i,stage,kicker,title,value,unit,zh,en])=>{
        document.body.dataset.stage=stage;
        let box=document.querySelector('#guide');
        if(!box){box=document.createElement('aside');box.id='guide';document.body.append(box)}
        box.innerHTML='<div class="eyebrow">BITFOX / Q8<span>0'+i+' / 08</span></div>'+
          '<div class="ticks"></div><div class="kicker"></div><div class="hero"></div>'+
          '<div class="big"></div><div class="unit"></div><div class="zh"></div><div class="en"></div>'+
          '<div class="foot"><b>V8.1.0</b>　<i>RTL REPLAY</i><br>电路仿真 · 按演示节奏回放<br>github.com/liduo111/Bitfox8</div>';
        for(let k=1;k<=8;k++){
          const tick=document.createElement('i');tick.className=k<i?'past':k===i?'here':'';
          box.querySelector('.ticks').append(tick);
        }
        for(const [key,word] of Object.entries({kicker,hero:title,big:value,unit,zh,en}))
          box.querySelector('.'+key).textContent=word;
        window.scrollTo(0,0);window.dispatchEvent(new Event('resize'));
    }""",[i,stage,kicker,title,value,unit,zh,en])


def click(p,selector):
    p.eval_on_selector(selector,'e=>e.click()')


def stills(p):
    p.set_viewport_size({'width':1352,'height':886})
    for tag,q,ref in [
        ('matrix','task=matrix','matrix'),('matrix-en','task=matrix&lang=en','matrix'),
        ('signal','task=signal&view=trace','signal'),('digits','task=digits&lang=en','digits'),
        ('fractal','task=fractal','fractal'),('budget','view=results',None)
    ]:
        load(p,q,ref)
        if tag=='signal':
            p.evaluate("""()=>{const e=document.querySelector('#at');e.value=65;
                e.dispatchEvent(new Event('input'));window.scrollTo(0,200)}""")
            assert len(set(p.locator('#decode td:nth-child(2)').all_text_contents()))==4
        if tag=='budget':
            p.fill('#maxDSP','56')
            p.evaluate("""()=>{const box=document.querySelector('#budget').parentElement;
              document.activeElement.blur();window.scrollTo(0,box.offsetTop-50)}""")
            assert '62,288' in p.inner_text('#fit')
        bounds=p.evaluate("""tag=>{
          const e=tag==='signal'?document.querySelector('#trace'):
              tag==='budget'?document.querySelector('#budget').parentElement:
              document.querySelector('#method');
          const b=e.getBoundingClientRect();
          const y=['signal','budget'].includes(tag)?Math.floor(b.top+scrollY-9):0;
          return {x:0,y,width:innerWidth,height:Math.ceil(b.bottom+scrollY+9)-y};
        }""",tag)
        p.screenshot(path=GEN/('q8-'+tag+'.png'),clip=bounds,full_page=True)
        print('PASS Q8 still',tag,flush=True)


def record(p,pipe,preview):
    frames=0
    def grab(repeat=1,index=None):
        nonlocal frames
        if preview:
            if index:
                p.screenshot(path=GEN/('q8-film-'+str(index)+'.png'))
        else:
            buf=p.screenshot()
            for _ in range(repeat):pipe.write(buf)
        frames+=repeat

    def travel(key,lo,hi,seconds,index,stride=2):
        steps=seconds*FPS//stride
        for i in range(steps):
            if not preview or i in [steps//2,steps-1]:
                p.eval_on_selector('#'+key,"(e,x)=>{e.value=x;e.dispatchEvent(new Event('input'))}",
                                   round(lo+(hi-lo)*i/(steps-1)))
            grab(stride,index if i==steps//2 else None)

    for i,n in [(1,1),(2,4)]:
        load(p,'task=matrix&physical='+str(n),'matrix',n)
        run=REF['matrix']['runs'][n-1]
        if n==1:
            slide(p,i,'live','MATRIX   /   1P','一颗核算全图','156,883','执行拍数   ·   128³ INT8',
                '用一颗大核完成 209 万次乘加。每个色块对应一个真实写回的结果，颜色表示写入它的核心。',
                'One P core owns all 16,384 outputs. Color follows the actual writer at the shared memory port.')
        else:
            slide(p,i,'live','MATRIX   /   4P','四核一起算','3.999×','执行加速   ·   39,235 拍',
                '同一份机器码，四核各写 4,096 个结果。计入装载、启动与读回后，全程加速 3.44 倍。',
                'Identical binary, four equal quadrants. Including all transfers, the speedup is 3.44×.')
        travel('cursor',0,run['clocks'],6,i)
        grab(2*FPS)
        print('PASS Q8 shot',i,flush=True)

    load(p,'task=signal','signal')
    click(p,'[data-view=code]')
    slide(p,3,'code','FOX 4   /   SECTIONS','四个独立函数','4 PC','每核一条指令流',
        '平滑、斜率、包络和触发各交给一颗核。一份 Fox 4 程序调度四条独立的计算路径。',
        'Four independent signal functions. Each processor follows its own control flow in the same program.')
    p.evaluate("""()=>{const s=document.querySelector('#source');
        s.scrollTop=s.scrollHeight;document.querySelector('#listing').scrollTop=0}""")
    grab(4*FPS,3)
    click(p,'[data-view=live]')
    p.evaluate("document.body.dataset.stage='live'")
    travel('cursor',0,REF['signal']['runs'][3]['clocks'],3,'3b')
    grab(FPS)
    click(p,'[data-view=trace]')
    slide(p,4,'trace','TRACE   /   4P','同一拍的四颗核','3.306×','四路信号   ·   执行加速',
        '看白线下方的四个 PC。它们在同一个时钟沿分别执行不同指令，橙红色表示等待内存。',
        'The cursor selects one pre-edge sample. Watch the four addresses, instructions and memory stalls.')
    travel('at',25,115,6,4,3)
    grab(2*FPS)
    print('PASS Q8 shots 3–4',flush=True)

    load(p,'task=digits','digits')
    slide(p,5,'live','NEURAL NET   /   4P','识别两千张图','3.982×','64 → 24 → 10   ·   合成数字',
        '每颗核负责 500 张。全部中间激活与输出分数都和参考计算一致。橙色是模型本身认错的 16 张。',
        '500 images per core. All scores match the reference. The model itself misclassifies 16 samples.')
    travel('cursor',0,REF['digits']['runs'][3]['clocks'],4,5)
    for j in range(4):
        click(p,'#probe button')
        grab(FPS,'5b' if j==0 else None)

    load(p,'task=digits&count=1','one')
    slide(p,6,'live','LATENCY   /   4P','只有一张图呢','561','按图片分工   ·   执行拍数',
        '一张图片只能分给一个核，另外三颗核分不到图片。即使同时启动四核，运行时间也没有缩短。',
        'One image leaves no image-level parallelism. Starting all four cores still takes 561 clocks.')
    grab(3*FPS,6)
    load(p,'task=latency&mode=owners','latency')
    slide(p,6,'live','LATENCY   /   4P','拆开同一层','301','按神经元分工   ·   执行拍数',
        '输入不变。先分配 24 个隐藏神经元，再同步计算 10 个类别分数。这次四颗核都有工作。',
        'Same image, new schedule. Distribute neurons within each layer. All ten scores still agree.')
    travel('cursor',0,301,3,'6b')
    grab(2*FPS)

    load(p,'task=fractal&mode=owners','fractal')
    slide(p,7,'live','FRACTAL   /   4P','先做完，先领活','3.999×','Q12 定点运算   ·   动态调度',
        '每个点的迭代次数不同。空闲核从共享队列领取下一个 16 点任务，直到算完 10,240 个点。',
        'A shared atomic counter distributes chunks of 16 points. Uneven work, balanced completion times.')
    travel('cursor',0,REF['fractal']['runs'][3]['clocks'],5,7)
    click(p,'[data-mode=values]')
    grab(3*FPS,'7b')
    print('PASS Q8 shots 5–7',flush=True)

    load(p,'view=results')
    slide(p,8,'fit','ARCHITECTURE   /   XC7','按资源选核心','224','仿真实验   ·   8 种电路',
        'DSP 上限依次为 40、56、80。矩阵最快配置依次是双大核、两大两小和四大核。',
        'Choose the fastest measured matrix run within the CPU budget. XC7 resource estimates exclude routing.')
    for cap,clocks,length in [(40,'77,947',2),(56,'62,288',3),(80,'38,983',3)]:
        p.fill('#maxDSP',str(cap))
        p.evaluate('document.activeElement.blur()')
        assert clocks in p.inner_text('#fit')
        grab(length*FPS,'8-'+str(cap))
    assert frames==64*FPS
    return frames


def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--stills',action='store_true',help='capture six unmodified lab views')
    ap.add_argument('--preview',action='store_true',help='one still for each caption')
    opts=ap.parse_args()
    errors=[]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',headless=True,args=['--mute-audio'])
        p=browser.new_page(offline=True,viewport={'width':1600,'height':900},
                           device_scale_factor=1 if opts.stills or opts.preview else 1.2)
        p.on('pageerror',lambda e:errors.append(str(e)))
        p.set_default_timeout(90000)
        ff=None
        if not (opts.stills or opts.preview):
            import imageio_ffmpeg
            ff=subprocess.Popen([imageio_ffmpeg.get_ffmpeg_exe(),'-loglevel','error','-y','-f','image2pipe',
                '-framerate',str(FPS),'-vcodec','png','-i','pipe:0','-an','-pix_fmt','yuv420p',
                '-c:v','libx264','-threads','2','-preset','fast','-crf','16','-movflags','+faststart',
                str(GEN/'Bitfox8-V8.1-tour.mp4')],stdin=subprocess.PIPE)
        try:
            if opts.stills:stills(p)
            else:
                frames=record(p,ff.stdin if ff else None,opts.preview)
                print('Q8',frames,'frames, 64 seconds',flush=True)
            assert not errors,errors
        finally:
            browser.close()
            if ff:
                ff.stdin.close()
                if ff.wait():raise RuntimeError('video encoder failed')
    print('PASS Q8 capture')


if __name__=='__main__':
    main()
