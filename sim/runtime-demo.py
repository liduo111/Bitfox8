"""Record the V7.4 workbench in Chrome, offline. Requires Playwright and
imageio-ffmpeg. Only the presentation layout and captions change. All
panels use the usual Fox compiler, controls, uploads and B32 model.
"""
import argparse
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'generated'
URL = (OUT / 'Bitfox8-V7.4.html').as_uri() + '?lab=fox2&example='
W, H, FPS = 1600, 900, 30
CSS = """
#fox2Lab {
 --accent:#66ebc5;
 background:linear-gradient(90deg,#09121c 0%,#101e2d 100%);
 width:100vw;height:100vh;max-height:100vh;border:none;border-radius:0;
 font-family:"Microsoft YaHei UI","Noto Sans CJK SC",sans-serif;
}
#fox2Lab:before {
 content:'';position:absolute;inset:0;
 background-image:radial-gradient(#7396b529 1.1px,transparent 1.1px);
 background-size:22px 22px;mask-image:linear-gradient(160deg,#000,transparent 55%);pointer-events:none
}
#fox2Lab :focus{outline:none}
#fox2Lab .xLeft,#fox2Lab .xHead,#fox2Lab .xTools,#fox2Lab .xFoot,#fox2Lab .xTabs,
#xRuntime #xRTLib,#xRuntime #xCostCompare,#xRuntime #xRTFoot,#xRuntime #xBlockGo,
#fox2Lab #xCompare .xReplay,#fox2Lab #xExplain,#xRuntime #xBufferCsv{display:none}
#fox2Lab .xShell{
 position:absolute;right:50px;top:80px;width:852px;height:740px;
 background:#0c151f;border:1px solid #395267;border-radius:22px;
 overflow:hidden;box-shadow:0 15px 70px #02090f80
}
#fox2Lab .xGrid{display:flex;align-items:stretch}
#fox2Lab .xRight{width:100%}
#fox2Lab .xPane{padding:26px 32px;overflow:hidden}
#fox2Lab .xSub,#xRuntime .xSub>span,#xRuntime #xTasks span,#xRuntime #xHeapLegend{font-size:16px}
#fox2Lab .xSub strong,#xRuntime .xSub strong{font-size:23px}
#xRuntime .xSub b,#xRuntime #xHeapHeadline,#xRuntime #xCostKeys>div{font-size:18px}
#xRuntime #xHeapHeadline{margin-top:18px;padding:16px}
#xRuntime #xRTStats{margin-top:18px}
#xRuntime #xWave{margin-bottom:16px}
#xRuntime .xMetrics>div,#xRuntime #xTasks>div,#xRuntime #xTasks b{font-size:16px}
#xRuntime .xMetrics b{font-size:26px}
#fox2Lab #xRuntime #xBlock{font-size:17px}
#xRuntime #xBlocks{height:75px}
#xRuntime #xPad{max-width:331px}
#xRuntime:has(#xBufferResult:not([hidden])) :is(#xRTStats,#xCosts){display:none}
#xRuntime #xCosts{margin-top:10px}
#xRuntime #xLogits>div{font-size:17px;grid-template-columns:28px 1fr 85px;min-height:27px}
#xRuntime #xReceived{font-size:18px}
#fox2Lab #xCompare .xBar{grid-template-columns:147px 1fr 110px;padding:13px 5px}
#fox2Lab #xCompare .xBar>*{font-size:17px}
#xCompare #xEvidence,#xCompare #xVerified{font-size:17px}
#xDebug #xCurrent,#xDebug #xLanes{font-size:18px}
#xDebug #xLanes{white-space:normal}
#xDebug #xTrace{max-height:160px;overflow:hidden}
#film{position:absolute;left:66px;top:78px;width:564px;height:742px}
#film .branding{display:flex;align-items:center;gap:15px;font:italic 950 37px Arial;color:#f4f7f9;letter-spacing:-1px}
#film .branding i{font:700 18px Consolas;color:#ffac79;border:1px solid #945934;border-radius:6px;padding:5px 9px;letter-spacing:1px}
#film .section{position:absolute;top:151px;width:100%;font:700 23px Consolas,monospace;color:var(--accent);letter-spacing:2px}
#film .section:before{content:'';display:inline-block;width:50px;height:4px;margin:0 15px 6px 0;background:var(--accent)}
#film .headline{position:absolute;top:200px;font-size:54px;font-weight:800;color:#eff5fc;letter-spacing:-2px;line-height:1.22}
#film .subhead{position:absolute;top:283px;font:600 22px/1.3 Consolas,monospace;color:#a7bcd2}
#film .copy{position:absolute;top:358px;font-size:24px;line-height:1.65;color:#c3d1dc;white-space:pre-wrap}
#film .fact{position:absolute;top:488px;display:flex;align-items:baseline;gap:18px}
#film .value{font:700 66px/1.1 Consolas,monospace;letter-spacing:-2px;color:var(--accent)}
#film .unit{font-size:20px;color:#ccdeee;font-weight:600}
#film .foot{position:absolute;bottom:0;font:600 18px/1.3 Consolas,monospace;color:#8faac2;letter-spacing:.5px}
#film .steps{display:flex;gap:10px;margin-bottom:16px}
#film .steps i{height:4px;background:#304255;width:105px}
#film .steps .here{background:var(--accent)}
#film .steps .done{background:#8ba6bc}
"""
STAGE = """
({chapter,tag,title,sub,accent})=>{
  const box=document.getElementById('fox2Lab');
  const left=document.createElement('div');
  left.id='film';
  left.innerHTML='<div class="branding">BITFOX 8 <i>V7.4</i></div>'+
    '<div class="section"></div><div class="headline"></div><div class="subhead"></div>'+
    '<div class="copy"></div><div class="fact"><span class="value"></span><span class="unit"></span></div>'+
    '<div class="foot"><div class="steps"></div>FOX 2.0  /  B32  /  RTL SIMULATION</div>';
  left.querySelector('.branding').prepend(box.querySelector('.xHead svg').cloneNode(true));
  left.querySelector('.section').textContent='0'+chapter+'   /   '+tag;
  left.querySelector('.headline').textContent=title;
  left.querySelector('.subhead').textContent=sub;
  for(let i=1;i<=4;i++){
    const p=document.createElement('i');
    p.className=i<chapter?'done':i===chapter?'here':'';
    left.querySelector('.steps').append(p);
  }
  box.style.setProperty('--accent',accent);
  box.prepend(left);
}
"""
CAPTION = """
([a,b,c])=>{
  const area=document.getElementById('film');
  for(const [k,v] of [['copy',a],['value',b],['unit',c]])area.querySelector('.'+k).textContent=v;
}
"""


def record(pg, video, still):
    total = 0

    def open_demo(path, chapter, tag, title, sub, accent):
        pg.goto(URL + path)
        pg.wait_for_function('["已暂停","已停机"].includes($("#xState").textContent)')
        pg.add_style_tag(content=CSS)
        pg.evaluate(STAGE, dict(chapter=chapter, tag=tag, title=title, sub=sub, accent=accent))
        pg.mouse.move(2, 2)

    def caption(a, b, c):
        pg.evaluate(CAPTION, [a, b, c])
        assert pg.evaluate("""()=>{const r=k=>document.querySelector('#film .'+k).getBoundingClientRect();
            return r('headline').bottom<r('subhead').top && r('copy').bottom<r('fact').top &&
                   r('unit').right<document.querySelector('.xShell').getBoundingClientRect().left}""")

    def click(name):
        pg.evaluate('k=>document.getElementById("x"+k).click()', name)

    def text(name):
        return pg.locator('#x' + name).text_content()

    def phase(n):
        pg.evaluate("""n=>{const m=document.getElementById("xMoment");
                    m.value=n; m.dispatchEvent(new Event("change"));}""", n)

    def take(count, key=''):
        nonlocal total
        total += count
        if still and not key:
            return
        frame = pg.screenshot(type='png', animations='disabled')
        if key:
            (OUT / ('runtime-' + key + '.png')).write_bytes(frame)
        if video:
            for _ in range(count):
                video.stdin.write(frame)

    # 10 seconds. Send a new sketch to the same six input lines used by
    # the Icarus test. Each press of Frame runs to the next SHOW.
    open_demo('digits&sample=3', 1, 'INT8 INFERENCE', '写一个数字给芯片', '64 INPUTS   /   24 HIDDEN   /   10 SCORES', '#66ebc5')
    assert text('Digit') == '3'
    caption('B32 把这张例图认成了 3。\n接下来，手写一个 7 让它判断。', '8 × 8', '灰度画板')
    take(63, 'preview')
    click('PadClear')
    box = pg.locator('#xPad').bounding_box()

    def point(x, y):
        pg.mouse.move(box['x'] + x * box['width'] / 8, box['y'] + y * box['height'] / 8)

    caption('先画一横，再向左下方落笔。\n每个像素用 6 位二进制表示。', '0 – 63', '像素亮度')
    point(1.2, 1.2)
    pg.mouse.down()
    for xa, ya, xb, yb in ((1.2, 1.2, 6.4, 1.2), (6.4, 1.2, 3, 6.8)):
        for i in range(1, 13):
            point(xa + (xb-xa)*i/12, ya + (yb-ya)*i/12)
            take(3)
    pg.mouse.up()
    pg.mouse.move(2, 2)
    click('Reset')
    click('Frame')
    for i in range(8):
        for _ in range(8):
            click('Frame')
        assert f'{(i+1)*8} / 64' in text('RTSub')
        caption('每轮由采集任务读取一个像素。\n最后一轮唤醒推理任务。', str(8*(i+1)) + ' / 64', 'KEY 输入')
        take(6)
    click('Frame')
    assert text('Digit') == '7' and '3,608' in text('RTStats') and '444' in text('RTStats')
    caption('左侧是负分，右侧是正分。\nB32 选出最高分，识别结果为 7。', '444', '条 DOT8')
    take(57, 'prediction')
    caption('每条 DOT8 同时完成四组乘加。\n同一输入的标量版需要 11,600 个周期。', '3,608', '推理周期')
    take(60)
    pg.evaluate("""()=>{const m=document.getElementById('xMode'); m.value='scalar';
                     m.dispatchEvent(new Event('change'));}""")
    pg.wait_for_function('$("#xState").textContent==="已停机"')
    assert text('Digit') == '7' and '11,600' in text('RTStats')
    assert total == 10 * FPS

    # 7 seconds. The fifth request fails despite 384 free bytes.
    open_demo('heap&phase=1', 2, 'MEMORY', '看懂内存碎片',
              '1 KiB HEAP   /   16-BYTE ALIGNMENT', '#ffae71')
    for n in range(1, 5):
        if n > 1:
            click('Frame')
        used = pg.locator('#xHeapStats b').first.text_content()
        caption('前三步把堆分成四块。\n释放中间的一块，留下两个空隙。', used, '字节已用')
        take(14)
    click('Frame')
    assert '失败' in text('HeapHeadline')
    caption('申请 320 B。虽然空闲共有 384 B，\n最大的连续空间只有 256 B。', '320 > 256', '申请失败')
    take(56, 'gaps')
    for n in (6, 7):
        click('Frame')
        caption('再释放相邻的一块，空隙连起来了。\n这次能放下 320 B。', '384 B' if n == 6 else '320 B', '连续空闲' if n == 6 else '分配成功')
        take(21)
    click('Frame')
    assert '旧句柄' in text('HeapHeadline')
    caption('同一个地址已经交给了新对象。\n旧句柄尝试写入时被拒绝。', '0x11111111', '首字未变')
    take(32)
    click('Frame')
    click('Frame')
    caption('全部释放，整段堆又可以使用。', '1,024 B', '最大连续空间')
    take(24)
    assert total == 17 * FPS

    # 8 seconds. Every logical tick shows real queue and filter state.
    open_demo('signal&phase=1', 3, 'COOPERATIVE TASKS', '一颗核，三个任务',
              'SAMPLE   /   Q15 LOW-PASS   /   TRACE', '#8dbdff')
    caption('采集、滤波和显示按顺序交替运行。\n它们通过一块环形缓冲区交换数据。', '64 B', '队列')
    take(43)
    for n in range(2, 130):
        click('Frame')
        assert text('Tick') == 'tick ' + str(n)
        if n == 2:
            caption('橙色曲线带有高频扰动。\n绿色曲线来自 B32 上的定点低通滤波器。', 'Q15', '带符号定点数')
        take(1, 'scope' if n == 110 else '')
    click('Frame')
    assert '3 / 3' in text('TaskTitle') and '62,057' in text('RTStats')
    caption('最后一轮取走剩余数据，释放队列。\n64 个样本与独立的数值参考逐项相同。', '129', '轮协作调度')
    take(69)
    assert total == 25 * FPS

    # 11 seconds. Recover the first executed DOT8 and step over it.
    open_demo('buffers&phase=3', 4, 'MATRIX MULTIPLY', '动态矩阵要多花多久？',
              'INT8 × INT8   /   INT32 ACCUMULATION', '#bea8ff')
    caption('输入各占 1 KiB，结果占 4 KiB。\n三块缓冲区都在运行时分配。', '32 × 32', '矩阵乘法')
    take(43)
    click('Dot')
    assert text('State') == '断点' and '20,863' in text('Lanes')
    caption('第一条 DOT8 即将执行。\n四对数字从两个寄存器中拆出。', '20,863', '预期累加结果')
    take(46, 'lanes')
    click('Step')
    assert '20,863' in text('Registers')
    caption('提交这条指令，查看 r8 的新值。', '20,863', '写回 r8')
    take(26)
    phase(4)
    assert '43,219' in text('BufferNote')
    caption('8,192 条 DOT8 完成计算。\n每个色块代表一个 32 位输出。', '1,024', '个结果')
    take(46, 'product')
    phase(6)
    click('Frame')
    assert '61,032' in text('RTStats')
    caption('计入分配、生成输入和全部收尾工作。\n这一次从启动计到停机。', '61,032', '总周期')
    take(54, 'timing')
    click('CostCompare')
    click('Verify')
    pg.wait_for_function('$("#xVerified").textContent.includes("复测通过")')
    assert '动态版 43,219' in text('Verified')
    caption('动态缓冲区需要 43,219 个计算周期。\n固定数组版进一步缩短到 40,161。', '40,035', '手写汇编周期')
    take(53, 'comparison')
    caption('固定数组版 Fox 只多用了 126 个周期。\n全部结果都与手写汇编一致。', '+0.31%', '计算周期差距')
    take(62)
    assert total == 36 * FPS
    return total


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--still', action='store_true', help='only capture the key screens')
    options = parser.parse_args()
    movie = OUT / 'Bitfox8-V7.4-runtime.mp4'
    errors = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel='chrome', headless=True, args=['--mute-audio'])
        pg = browser.new_page(viewport={'width': W, 'height': H}, offline=True)
        pg.set_default_timeout(30000)
        pg.on('pageerror', lambda e: errors.append(str(e)))
        proc = None
        if not options.still:
            import imageio_ffmpeg
            cmd = [imageio_ffmpeg.get_ffmpeg_exe(), '-hide_banner', '-loglevel', 'error', '-y',
                   '-f', 'image2pipe', '-framerate', str(FPS), '-vcodec', 'png', '-i', 'pipe:0',
                   '-c:v', 'libx264', '-threads', '4', '-preset', 'fast', '-crf', '15',
                   '-pix_fmt', 'yuv420p', '-movflags', '+faststart', str(movie)]
            proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
        try:
            total = record(pg, proc, options.still)
            assert not errors, errors
        finally:
            browser.close()
            if proc:
                proc.stdin.close()
                if proc.wait():
                    raise RuntimeError('Encoder failed')
    print('PASS', 'stills' if options.still else movie.name, total, 'frames at', FPS, 'fps, four B32 applications')


if __name__ == '__main__':
    main()
