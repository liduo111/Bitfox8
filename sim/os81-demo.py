"""Record a silent bilingual tour from live offline chip runs.

Playwright drives the same workbench as the release HTML. Captions,
the presentation clock and changes in page layout are for the video.
The input clips, activations, traces and measurements all come from
the running lab. Use --stills for unmodified README captures.
"""
import argparse
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
GEN = ROOT/'generated'
PAGE = (GEN/'Bitfox8-V8.1-system.html').as_uri()
MOVIE = GEN/'Bitfox8-V8.1-tour.mp4'
FPS = 24
SECONDS = 8
CSS = """
body{padding-left:344px;overflow:hidden}
.shell{width:calc(100% - 52px)}
header,.bar{height:67px}
.intro,#controls,#strip,#log,footer,#layers{display:none!important}
#workspace{padding-top:21px;gap:16px}
#timeline{height:204px}
#cursorStatus{font-size:14px}
#cursorStatus b{font-size:15px}
body[data-capture=trace] #timeline{height:282px}
body[data-capture=trace] .insn section{padding:18px}
body[data-capture=trace] .insn code{font-size:16px}
body[data-capture=trace] #cursorStatus .engaged{background:#c9f4de}
body[data-capture=trace] #cursorStatus span{border-radius:5px;padding:4px 8px}
body[data-capture=bench] #compare{padding:30px}
body[data-capture=bench] #bench .cards{display:none}
body[data-capture=bench] .meter{padding:13px 6px;font-size:16px}
body[data-capture=bench] .meter.head{font-size:14px}
body[data-capture=bench] #bars p{font-size:16px;line-height:1.6}
body[data-capture=bench] #bars .callout{margin:27px 0;padding:22px}
body[data-capture=bench] #compare:after{content:'Try the live chip trace     ↗     liduo111.github.io/Bitfox8/os81.html';display:block;
 white-space:pre;text-align:center;margin:23px auto 0;background:#d7eee7;padding:19px;color:#165f53;
 font:700 19px var(--mono);border-radius:9px}
body[data-capture=code] #editor{min-height:554px;font-size:16px;line-height:1.6}
#chapter{position:fixed;inset:0 auto 0 0;width:344px;z-index:50;color:#f1fcf4;
 background:var(--night);padding:27px;display:flex;flex-direction:column}
#chapter .id{display:flex;justify-content:space-between;align-items:center;height:25px;
 font:700 15px var(--mono);color:#80efd0;letter-spacing:1.5px}
#chapter .id span{font-size:13px;color:#b9d4d6}
#chapter .steps{margin-top:18px;display:flex;gap:6px}
#chapter .steps i{height:4px;flex:1;border-radius:2px;background:#355156}
#chapter .steps .past{background:var(--cool)}
#chapter .steps .now{background:#ff9d6a}
#chapter .kicker{font:700 16px var(--mono);color:#ffa374;letter-spacing:1.5px;margin-top:69px}
#chapter .title{font-weight:750;font-size:33px;letter-spacing:-1.2px;margin-top:15px}
#chapter .stat{font:700 50px/1.35 var(--mono);color:#68e7c2;letter-spacing:-2.7px;margin:21px 0 3px}
#chapter .unit{font-size:16px;color:#bcd1d2}
#chapter .zh{border-top:1px solid #476468;padding-top:22px;margin-top:28px;font-size:18px;line-height:1.8}
#chapter .en{font-size:17px;color:#d2e5e6;line-height:1.58;margin-top:20px}
#chapter .sign{margin-top:auto;font:14px/1.8 var(--mono);color:#bdd3d1}
#chapter .sign b{color:#ffa374}
#chapter .sign span{font-family:system-ui;font-size:13px}
#chapter .time{position:absolute;height:5px;bottom:0;left:0;background:var(--cool);width:var(--progress)}
*{transition:none!important;animation:none!important;scroll-behavior:auto!important}
"""

CHAPTERS = [
    ('task=motion', 12101, 'MOTION-4    /    01', '四帧看懂动作', '4 × 16²', '合成视频  ·  四项联合预测',
     '芯片只收到像素、参数和程序。它要同时判断形状、水平运动、垂直运动和大小变化。',
     'Four 16 × 16 frames go in. The model predicts shape, horizontal and vertical motion, and a change in size.'),
    ('task=motion&lang=en', 12101, 'FOXRT    /    02', '一条流水线', '9,159', 'GPU 与 NPU 同时忙的拍数',
     'NPU 提取每帧特征。GPU 等到一行数据写完就能读取。红色标记表示 GPU 通知四核继续分类。',
     'N75 publishes complete rows. G7 mixes frames as they arrive. Its nine notifications wake the CPUs.'),
    ('task=motion&tab=trace', 12101, 'PIN TRACE    /    03', '六单元同拍', '21', '四核点积  +  G7  +  N75',
     '观察竖线下方的 DOT、GPU 和 NPU。三个标记同时亮起时，四颗 CPU 核与两个加速器都在发出乘加。',
     'At each selected clock, four CPU dot instructions and both accelerator MAC units issue together.'),
    ('task=tasks&lang=en', 18275, 'FOXOS    /    04', '四核十六任务', '140', '这次启动核对的上下文恢复',
     '一个核有四个任务槽。时间片到期或任务等待事件时，内核保存寄存器和返回地址，挑选下一个任务。',
     'A preemptive scheduler chooses a runnable slot on each core. Writeback pins let the lab check restored registers and PCs.'),
    ('task=relay', 34417, 'QUEUES    /    05', '请求有序交接', '60', '12 个客户端  ×  5 轮请求',
     'H0 负责设备提交。色块表示其余三核发出的请求。选中一格，可以查到入队、取出、设备启动和回执时刻。',
     'H0 dispatches jobs for twelve clients. Each FIFO cell identifies a sender and links to its actual device interval.'),
    ('task=pulse&lang=en', 7761, 'PULSE    /    06', '计算时做备份', '48 KiB', '传感器输入  ·  并发复制',
     'NPU 对传感器数据做投影，GPU 归一化，DMA 同时备份。四核完成归约，得到 293,779。',
     'During the projection and normalization, DMA copies the raw input. The CPUs reduce 12,288 values to a checked sum.'),
    ('task=motion', 12101, 'INFERENCE    /    07', '找出一次误判', '141 / 144', '本批雨幕场景  ·  四项全对',
     '雨幕会遮住一部分形状。红色叉号标出了预测错误的项目，下方给出真实标签。可以逐帧检查输入。',
     'The rain preset has three joint errors in this batch. The red mark shows the missed head and the label below it.'),
    ('task=tasks&tab=code&lang=en', 18275, 'FOX 4.1    /    08', '调度也在芯片上', 'BFX2', 'Fox 源码  +  汇编内核',
     '一个镜像包含任务和内核。浏览器能导出这个镜像、输入和回执，命令行能重新运行并核对结果。',
     'The editor links the application and kernel. Export a boot package, then replay the same transaction in Node.'),
    ('task=duet', 12191, 'DUET    /    09', '视频和滤波共存', '5,687', '320 点滤波的完成时间戳',
     'H1 到 H3 分摊滤波，四核仍参与视频推理。总用时从 19,284 拍降至 12,191 拍。',
     'Three tasks filter sensor data while four cores process video. Total execution falls from 19,284 to 12,191 clocks.'),
    ('task=motion&tab=bench&lang=en', None, 'BENCHMARK    /    10', '同一份程序', '17.00×', '相对四核纯 CPU 的执行加速',
     '相同的 144 段街景输入，2,304 个分数完全一致。计入装载、启动和读回后，冷启动加速为 12.16 倍。',
     'For these 144 street clips, all 2,304 scores agree. Including transfers and launch, the cold speedup is 12.16×.')
]


def load(page, query, clocks):
    page.goto(PAGE+'?'+query)
    if clocks:
        page.wait_for_selector('#state[data-type=done],#state[data-type=error]', state='attached')
        assert page.get_attribute('#state', 'data-type') == 'done', page.text_content('#error')
        assert page.text_content('#metrics .hot') == f'{clocks:,}'
    else:
        page.wait_for_selector('#runBest')
    page.evaluate('document.fonts.ready')


def click(page, selector):
    page.eval_on_selector(selector, 'b=>b.click()')


def change(page, selector, value):
    page.eval_on_selector(selector, """(e,v)=>{e.value=v;e.dispatchEvent(new Event('input'))}""", value)


def stills(p):
    p.set_viewport_size({'width': 1390, 'height': 1100})
    for name, query, ticks in [('motion', 'task=motion', 12101), ('motion-en', 'task=motion&lang=en', 12101),
                               ('relay', 'task=relay', 34417), ('relay-en', 'task=relay&lang=en', 34417),
                               ('duet', 'task=duet', 12191), ('duet-en', 'task=duet&lang=en', 12191),
                               ('trace', 'task=motion&tab=trace&lang=en', 12101),
                               ('tasks', 'task=tasks', 18275), ('bench', 'tab=bench', None)]:
        load(p, query, ticks)
        if name == 'trace':
            click(p, '#together')
            assert p.locator('#inspect section').count() == 4
        bottom = '#inspect' if name == 'trace' else '#bench' if name == 'bench' else '#chronicle'
        h = p.locator(bottom).evaluate('e=>Math.ceil(e.getBoundingClientRect().bottom)+16')
        p.screenshot(path=GEN/('os81-'+name+'.png'), full_page=True,
                     clip={'x': 0, 'y': 0, 'width': 1390, 'height': h})
        print('PASS FoxOS still', name, h, flush=True)

def chapter(p, index, entry):
    query, ticks, kicker, title, stat, unit, zh, en = entry
    load(p, query, ticks)
    if index == 7:
        click(p, '#mistake')
        p.wait_for_selector('#state[data-type=done]', state='attached')
        assert '141 / 144' in p.text_content('#workStatus')
        assert p.locator('#predictions .miss').count()
    if index == 3:
        p.select_option('#zoom', '256')
        click(p, '#together')
    stage = {3: 'trace', 8: 'code', 10: 'bench'}.get(index, 'lab')
    p.add_style_tag(content=CSS)
    p.evaluate("""([i,stage,kicker,title,stat,unit,zh,en])=>{
      document.body.dataset.capture=stage;
      const box=document.createElement('aside');
      box.id='chapter';
      box.innerHTML='<div class="id">BITFOX 8 / SYSTEM <span>'+String(i).padStart(2,'0')+' / 10</span></div>'+
        '<div class="steps"></div><div class="kicker"></div><div class="title"></div>'+
        '<div class="stat"></div><div class="unit"></div><div class="zh"></div><div class="en"></div>'+
        '<div class="sign"><b>V8.1.0　/　RTL REPLAY</b><br><span>电路仿真 · 按演示节奏回放</span><br>github.com/liduo111/Bitfox8</div>'+
        '<div class="time"></div>';
      for(let j=1;j<=10;j++){
        const e=document.createElement("i");
        e.className=j===i?'now':j<i?'past':'';
        box.querySelector('.steps').append(e);
      }
      for(const [k,v] of Object.entries({kicker,title,stat,unit,zh,en}))box.querySelector('.'+k).textContent=v;
      document.body.append(box);
      window.scrollTo(0,0);
    }""", [index, stage, kicker.split('/')[0].strip(), title, stat, unit, zh, en])
    p.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
    assert p.evaluate("""()=>{const c=document.querySelector('#chapter');
       return c.scrollHeight<=innerHeight+1 && c.scrollWidth<=c.clientWidth+1}"""), index
    end = {3: '#inspect', 8: '#code', 10: '#compare'}.get(index, '#chronicle')
    bottom = p.locator(end).evaluate('e=>e.getBoundingClientRect().bottom')
    assert bottom < 900, (index, bottom)


def record(p, pipe, preview):
    frames = 0
    for index, entry in enumerate(CHAPTERS, 1):
        chapter(p, index, entry)
        length = FPS*SECONDS
        end = p.get_attribute('#clock', 'max')
        steps = 1 if preview else (96 if index in (2, 4, 6, 8, 9) else 48)
        for k in range(steps):
            ratio = .53 if preview else k/(steps-1)
            p.eval_on_selector('#chapter', "(e,x)=>e.style.setProperty('--progress',x+'%')", 100*ratio)
            if index in (1, 7):
                if index == 1:
                    change(p, '#pick', [0,9,66,7][min(3,int(ratio*4))])
                if index == 7 and k and k%16 == 0:
                    click(p, '#mistake')
                click(p, '#film [data-i="'+str(min(15,int(ratio*16))%4)+'"]')
            if index in (2, 4):
                change(p, '#clock', max(1, round(ratio*int(end))))
            if index == 3 and k%6 == 0:
                click(p, '#together')
                assert 'DOT 4' in p.inner_text('#cursorStatus')
                assert 'GPU MAC' in p.inner_text('#cursorStatus') and 'NPU MAC' in p.inner_text('#cursorStatus')
            if index == 5:
                # Follow the actual ticket order into the corresponding
                # busy interval, using target and device timestamps.
                p.evaluate("""ratio=>{
                  const q=document.querySelectorAll('#pipes button');
                  q[Math.min(q.length-1,Math.floor(ratio*q.length))].click();
                  const e=document.getElementById('clock');
                  e.value=Number(document.getElementById('relayJump').textContent.replace(/[^0-9]/g,''));
                  e.dispatchEvent(new Event('input'));
                }""", ratio)
            if index == 6:
                if k == steps//2:
                    click(p, '#sensorSwitch')
                change(p, '#channel', int(ratio*32)%32)
                change(p, '#clock', max(1, round(ratio*int(end))))
            if index == 8:
                if k == steps//2:
                    p.select_option('#source', 'foxos.b32')
                p.eval_on_selector('#editor', '(e,a)=>{e.scrollTop=(e.scrollHeight-e.clientHeight)*a}',
                                   (ratio*2%1)*(.2 if k>=steps//2 else 1))
            if index == 9:
                change(p, '#sample', round(ratio*319))
                change(p, '#clock', max(1, round(ratio*int(end))))
            if index == 10:
                if k == 8:
                    p.select_option('#tune', 'common')
                elif k == 18:
                    p.select_option('#tune', 'dev-pick')
                elif k == 31:
                    p.select_option('#measure', 'total')
                    p.eval_on_selector('#chapter', """e=>{
                       e.querySelector('.stat').textContent='12.16×';
                       e.querySelector('.unit').textContent='冷启动总加速  ·  含传输';
                    }""")
            if preview:
                p.screenshot(path=GEN/f'os81-film-{index}.png')
            else:
                image = p.screenshot()
                for _ in range(length//steps):
                    pipe.write(image)
            frames += length//steps
        print('PASS FoxOS chapter', index, entry[3], flush=True)
    return frames


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--stills', action='store_true')
    parser.add_argument('--preview', action='store_true')
    opts = parser.parse_args()
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', headless=True, args=['--mute-audio'])
        p = browser.new_page(offline=True, viewport={'width': 1600, 'height': 900},
                             reduced_motion='reduce', device_scale_factor=1 if opts.stills or opts.preview else 1.2)
        p.on('pageerror', lambda e: errors.append(str(e)))
        p.set_default_timeout(120000)
        ff = None
        if not (opts.stills or opts.preview):
            import imageio_ffmpeg
            ff = subprocess.Popen([imageio_ffmpeg.get_ffmpeg_exe(), '-loglevel', 'error', '-y', '-f', 'image2pipe',
                '-framerate', str(FPS), '-vcodec', 'png', '-i', 'pipe:0', '-an', '-pix_fmt', 'yuv420p',
                '-c:v', 'libx264', '-threads', '3', '-preset', 'medium', '-crf', '15',
                '-movflags', '+faststart', str(MOVIE)], stdin=subprocess.PIPE)
        try:
            if opts.stills:
                stills(p)
            else:
                frames = record(p, ff.stdin if ff else None, opts.preview)
                assert frames == FPS * len(CHAPTERS) * SECONDS
            assert not errors, errors
        finally:
            browser.close()
            if ff:
                ff.stdin.close()
                if ff.wait():
                    raise RuntimeError('video encoder failed')
    print('PASS FoxOS capture')


if __name__ == '__main__':
    main()
