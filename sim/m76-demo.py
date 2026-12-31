"""Record 64 seconds of the offline M76 lab, including its measured clock traces.
Requires Chrome, Playwright and imageio-ffmpeg. The tour is silent.
"""
import argparse
from pathlib import Path
import subprocess

from playwright.sync_api import sync_playwright

GEN = Path(__file__).resolve().parents[1] / 'generated'
PAGE = (GEN / 'Bitfox8-V8.0.html').as_uri()+'?lab=memory'
FPS = 24
CSS = """
#m76Lab[open]{width:100vw;height:100vh;max-width:none;max-height:none;outline:none;
 margin:0;padding:20px;border:none;display:grid;grid-template-columns:280px minmax(0,1fr);
 gap:22px;overflow:hidden;border-radius:0;background:#09131c}
#m76Lab .m76shell{border:1px solid #304354;border-radius:16px;padding:0 17px 16px;
 overflow:hidden;min-width:0;background:#0e1924}
#m76Lab .m76top{padding:11px 0}
#m76Lab .m76nav button{padding-block:10px}
#m76Lab .m76controls{padding-top:11px}
#m76Lab .m76message{padding-block:8px}
#m76Lab .m76stats{margin-bottom:10px}
#m76Lab #m76Stats>div{padding:10px 16px}
#m76Lab #m76Stats b{font-size:28px}
#m76Lab .m76instruments{grid-template-columns:minmax(0,1fr) 333px}
#m76Lab .m76plot{height:250px}
#m76Lab .m76bottom{margin-top:10px}
#m76Lab .m76tools{display:none}
#m76Lab #m76Picture .m76pair{max-width:960px}
#m76Lab #m76Picture:not([hidden])~.m76instruments,#m76Lab #m76Picture:not([hidden])~.m76bottom{display:none}
#m76Lab section{padding:12px 15px}
#m76Lab .m76bottom p{font-size:13px;line-height:1.58}
#m76Lab .m76bar{gap:5px}
#m76Lab .m76bars{gap:6px}
#m76Lab #m76Options{column-gap:12px}
#m76Lab button,#m76Lab select{pointer-events:none}
#m76Lab .m76focus{outline:2px solid #ffc381;outline-offset:2px}
#m76Lab #m76Tables>section:nth-child(n+3){display:none}
#guide76{display:flex;flex-direction:column;min-width:0;padding:13px 8px 12px 4px}
#name76{font:700 25px/1.4 var(--num);letter-spacing:.4px}
#name76 b,#idx76{color:var(--a)}
#idx76{margin-top:112px;font:600 15px var(--num);letter-spacing:.8px}
#label76{font:700 33px/1.44 system-ui;white-space:pre-line;margin-top:17px}
#val76{font:700 47px/1.24 var(--num);letter-spacing:-1.8px;color:var(--b);margin-top:45px}
#unit76{font:14px/1.5 var(--num);color:#acc1d0}
#note76{font:18px/1.84 system-ui;color:#d4e0ed;margin-top:29px}
#foot76{margin-top:auto;font:13px/1.66 var(--num);letter-spacing:.6px;color:#98b1c8}
#pips76{display:flex;gap:5px;margin-top:20px}
#pips76 span{height:5px;border-radius:5px;background:#2d4153;flex:1}
#pips76 span.on{background:var(--a)}
"""


def record(p, pipe):
    frames=0
    p.goto(PAGE,timeout=120000)

    def ready():
        p.wait_for_function("""!document.querySelector('#m76Csv').disabled ||
               document.querySelector('#m76State').className==='error'""",timeout=90000)
        assert '通过' in p.inner_text('#m76State'),p.inner_text('#m76State')
        p.evaluate("document.activeElement.blur()")

    ready()
    p.add_style_tag(content=CSS)
    p.evaluate("""()=>{
      const d=document.querySelector('#m76Lab'),a=document.createElement('div');
      a.id='guide76';
      a.innerHTML='<div id="name76">BITFOX <b>8</b> / V8.0</div><div id="idx76"></div>'+
        '<div id="label76"></div><div id="val76"></div><div id="unit76"></div><div id="note76"></div>'+
        '<div id="foot76">B32　G7　N75　M76<br>RTL SIMULATION<br>github.com/liduo111/Bitfox8</div><div id="pips76"></div>';
      d.prepend(a);
    }""")
    def tab(name):
        p.eval_on_selector('[data-mpage="'+name+'"]','e=>e.click()')
        if name!='bench':ready()

    def change(key,val):
        p.select_option('#m76-'+key,str(val))
        ready()

    def caption(i,part,title,number,metric,desc,focus):
        p.evaluate("""([i,part,title,number,metric,desc,focus])=>{
            const get=k=>document.getElementById(k+'76');
            get('idx').textContent='0'+i+'  /  09    '+part;
            get('label').textContent=title;get('val').textContent=number;
            get('unit').textContent=metric;get('note').textContent=desc;
            get('pips').innerHTML=Array.from({length:9},(_,n)=>'<span class="'+(n<i?'on':'')+'"></span>').join('');
            for(const old of document.querySelectorAll('.m76focus'))old.classList.remove('m76focus');
            document.querySelector(focus).classList.add('m76focus');
            document.activeElement.blur();
        }""",[i,part,title,number,metric,desc,focus])
        p.wait_for_function("""() => {
          const d=document.querySelector('.m76shell');
          const a=document.querySelector('.m76focus').getBoundingClientRect();
          return a.bottom<innerHeight-14 && d.scrollWidth<=d.clientWidth+1;
        }""",timeout=5000)

    def take(n,key=None):
        nonlocal frames
        if pipe or key:
            image=p.screenshot(animations='disabled')
            if key:(GEN/('m76-tour-'+key+'.png')).write_bytes(image)
            if pipe:
                for _ in range(n):pipe.write(image)
        frames+=n

    def scan(sec,key,start=0,stop=None):
        end=int(p.get_attribute('#m76Seek','max'))
        stop=end if stop is None else min(end,stop)
        take(FPS,key)
        for i in range(1,1+(sec-2)*6):
            t=start+round((stop-start)*i/((sec-2)*6))
            if pipe or t==stop:
                p.eval_on_selector('#m76Seek',"""(s,t)=>{s.value=t;s.dispatchEvent(new Event('input'))}""",t)
            take(4)
        take(FPS)

    assert '607' in p.inner_text('#m76Stats')
    caption(1,'CONCURRENCY','八个单元\n共享一片内存','607','CLOCKS TOGETHER',
        'CPU、GPU、NPU 和五路 DMA 同时工作。上面八行是存储分区，下面是设备各自忙碌的时间。','.m76scope')
    scan(8,'joint',22,3250)
    tab('copy')
    assert '127.63' in p.inner_text('#m76Stats')
    caption(2,'COPY','复制相同的\n128 KiB 数据','7.98×','DMA ENGINE SPEEDUP',
        '宽 DMA 一边读下一块，一边写回上一块。有效带宽只计目的地收到的数据。','#m76Compare')
    scan(4,'copy')
    change('path','tile')
    assert '255.75' in p.inner_text('#m76Stats')
    caption(2,'DUPLEX','八个分区\n同时读和写','255.75','B / CLOCK  ·  R + W',
        '现在分别读写两块区域，双向各 128 KiB。青色是读取，橙色是写入，满载持续了 1,024 拍。','.m76probe')
    scan(4,'tile')
    tab('stride')
    assert '3.76' in p.inner_text('#m76Stats')
    caption(3,'BANK MAP','相隔 64 KiB\n也能同时出发','138','CLOCKS  ·  519 BEFORE',
        '将高位行号混入分区选择，两路 DMA 同拍启动。行距为 64 字节时，原先的 1,514 次等待全部消失。','#m76Compare')
    scan(6,'stride')
    tab('cache')
    change('cache','false')
    caption(4,'CACHE OFF','三个请求源\n和宽端口竞争','8,136','WIDE READS  ·  16 B',
        '三个预留核心接口轮流读同一组地址。先绕过缓存，观察宽端口还能读取多少条数据。','#m76Stats')
    scan(3,'bypass')
    change('cache','true')
    assert '15,496' in p.inner_text('#m76Stats')
    caption(4,'CACHE ON','缓存命中\n让出读取机会','15,496','WIDE READS  ·  16 B',
        '启用两级缓存。标量任务用时几乎不变，但 2,944 次二级命中给宽端口留出了空间。','#m76Compare')
    scan(4,'cache')
    tab('ddr')
    caption(5,'EXTERNAL','外存读写\n共用一条通道','62.24','B / CLOCK  ·  SHARED',
        '外存接口宽 512 位。每个方向可有八笔请求在途，模型每拍最多传 64 字节。','#m76Stats')
    scan(3,'ddr')
    change('duplex','true')
    assert '120.69' in p.inner_text('#m76Stats')
    caption(5,'EXTERNAL','允许读和写\n同时传输','120.69','B / CLOCK  ·  DUPLEX',
        '其他条件相同。独立通道显著缩短了时间。这是外存响应模型的结果，板上还要看控制器和实际频率。','#m76Stats')
    scan(4,'duplex')
    tab('flow')
    change('rows',32)
    change('duplex','false')
    assert '3,669' in p.inner_text('#m76Stats')
    caption(6,'INFERENCE','边搬边算\n识别两千张图','3,669','CLOCKS  ·  R32',
        '输入到达后阵列就能发射计算，输出写好一段就交给 DMA。逐项核对隐藏层和分类分数。','.m76scope')
    scan(4,'flow')
    change('duplex','true')
    assert '2,673' in p.inner_text('#m76Stats')
    caption(6,'INFERENCE','相同的网络\n换成双向外存','2,673','CLOCKS  ·  R32',
        '计算阵列完全相同。读写并行减少了等数据的时间，任务提前 996 拍完成。','#m76Compare')
    scan(4,'flow-dual')
    tab('gpu')
    change('task','matrix')
    assert '8,780' in p.inner_text('#m76Stats')
    caption(7,'FOX 3','G7 也要调整\n访存顺序','8,780','G7 CORE CLOCKS',
        '对 698 种程序调度逐个执行和验算。重复运行看核心周期，单次执行还要考虑程序装载。','#m76Stats')
    scan(6,'gpu')
    tab('boot')
    assert '3,080' in p.inner_text('#m76Stats')
    caption(8,'FIRMWARE','让 B32 自己\n调度八组矩阵','768 KiB','INPUT + OUTPUT',
        'Fox 2 固件发起任务，三个预留接口同时申请原子票号。八组结果全部正确，3,080 张票没有重复。','.m76scope')
    scan(3,'boot')
    change('program','fields')
    assert '3,044' in p.inner_text('#m76Stats')
    caption(8,'DMA IMAGE','奇偶行交错\n还原一帧图像','3,044','CLOCKS  ·  159 × 96',
        '一个像素三个字节。B32 用五份描述符移动各行。右侧图像从外存读回，逐字节验证。','#m76Picture')
    take(FPS,'fields')
    for y in range(0,96,4):
        p.eval_on_selector('#m76Line',"""(s,t)=>{s.value=t;s.dispatchEvent(new Event('input'))}""",y)
        take(3)
    tab('bench')
    caption(9,'SCALING','更大的阵列\n何时更快？','1.30×','R32 / R16  ·  FAST MEMORY',
        '这里换用独立双时钟整机验证。外存较快时，R32 吞吐更高。外存最慢时，R16 反而略快。','.m76scale')
    take(4*FPS,'scale')
    p.select_option('#m76Metric','density')
    caption(9,'EFFICIENCY','还要看每份\n逻辑资源的产出','+22.1%','R16 SYSTEM LC vs V7.5',
        '同样的块存储和 DSP，用更多逻辑换来更宽的互连。选择阵列前，先看负载和能提供的带宽。','#m76Tables section:first-child')
    take(3*FPS,'density')
    assert frames==64*FPS,frames
    return frames


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--still',action='store_true')
    opts=parser.parse_args()
    errors=[]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome',headless=True,args=['--mute-audio'])
        p=browser.new_page(viewport={'width':1600,'height':900},offline=True,device_scale_factor=1.2)
        p.on('pageerror',lambda e:errors.append(str(e)))
        ff=None
        if not opts.still:
            import imageio_ffmpeg
            ff=subprocess.Popen([imageio_ffmpeg.get_ffmpeg_exe(),'-loglevel','error','-y','-f','image2pipe',
                '-framerate',str(FPS),'-vcodec','png','-i','pipe:0','-an','-pix_fmt','yuv420p',
                '-c:v','libx264','-threads','3','-preset','fast','-crf','16','-movflags','+faststart',
                str(GEN/'Bitfox8-V8.0-tour.mp4')],stdin=subprocess.PIPE)
        try:
            frames=record(p,ff.stdin if ff else None)
            assert not errors,errors
        finally:
            browser.close()
            if ff:
                ff.stdin.close()
                if ff.wait():raise RuntimeError('video encoder failed')
    print('PASS',frames,'frames, 64 seconds of offline M76 traces')


if __name__=='__main__':
    main()
