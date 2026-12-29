"""Capture the shipped SoC lab, advancing real RTL events by hand.
Chrome, Playwright and imageio-ffmpeg. No network resources or soundtrack.
"""
import argparse
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

GEN = Path(__file__).resolve().parents[1]/'generated'
URL = (GEN/'Bitfox8-V6.9.html').as_uri()+'?lab=soc&mode=banks&pitch=64'
FPS = 24
CSS = """
#socLab[open]{display:grid;width:100vw;height:100vh;max-width:100vw;max-height:100vh;align-items:center;
 grid-template-columns:313px minmax(0,1fr);gap:30px;padding:18px 30px;margin:0;border:0;border-radius:0;
 background:radial-gradient(ellipse at 0 55%,#20373f 0%,#0a161f 47%,#08131b 100%)}
#socLab .sShell{border:1px solid #445660;overflow:hidden;border-radius:14px;background:#0f181e}
#socLab :focus{outline:none}
#socLab aside{display:flex;flex-direction:column;height:734px;padding:0 10px 0 7px;align-items:start}
#socLab aside>*{margin:0}
#socLab aside .vID{font:bold 28px var(--mono);letter-spacing:-1px;color:#fff3d9}
#socLab aside .vID i{font-style:normal;color:#67e1bf}
#socLab aside #vSection{font:16px var(--mono);margin-top:12px;color:#a7bcbe;letter-spacing:1px}
#socLab #vIndex{color:#6ae7c4;font:600 16px var(--mono);letter-spacing:1.5px;margin:87px 0 16px}
#socLab #vHead{white-space:pre-wrap;font:700 36px/1.42 "Microsoft YaHei UI",sans-serif;letter-spacing:-1px;color:#f6f5e8}
#socLab #vValue{margin-top:40px;color:#ffad76;font:bold 46px var(--mono);letter-spacing:-2px}
#socLab #vUnit{font-size:16px;color:#b6cccf;margin-top:3px}
#socLab #vNote{color:#e4f0ed;font:19px/1.8 "Microsoft YaHei UI",sans-serif;margin-top:27px;text-wrap:pretty}
#socLab #vCode{margin-top:auto;color:#9db5bd;font:15px/1.6 var(--mono)}
#socLab #vStrip{display:flex;gap:7px;width:100%;margin-top:16px}
#vStrip i{background:#34494f;height:5px;border-radius:4px;flex:1}
#vStrip i.lit{background:#69e9c4}
"""

def record(page, pipe):
    page.goto(URL)
    page.add_style_tag(content=CSS)
    page.evaluate("""()=>{
      const side=document.createElement('aside');
      side.innerHTML='<div class="vID">BITFOX 8 <i>V6.9</i></div>'+
       '<div id="vSection">SoC / RTL SIMULATION</div>'+
       '<div id="vIndex"></div><div id="vHead"></div><div id="vValue"></div>'+
       '<div id="vUnit"></div><div id="vNote"></div>'+
       '<div id="vCode">B32  +  2D DMA<br>256 KiB   /   4 BANKS</div><div id="vStrip"></div>';
      $('#socLab').prepend(side);
      document.activeElement.blur();
    }""")
    frames=0

    def caption(n, heading, value, unit, note):
        name = ['BANKS', 'DMA', 'ATOMICS', 'MATRIX', 'INFERENCE'][n-1]
        page.evaluate("""([n,label,head,v,unit,note])=>{
          $('#vIndex').textContent='0'+n+' / 05  ·  '+label;
          $('#vHead').textContent=head;$('#vValue').textContent=v;
          $('#vUnit').textContent=unit;$('#vNote').textContent=note;
          $('#vStrip').innerHTML=Array.from({length:5},(_,i)=>'<i class="'+(i<n?'lit':'')+'"></i>').join('');
        }""",[n,name,heading,value,unit,note])

    def take(count,still=None):
        nonlocal frames
        if pipe is not None or still:
            assert page.evaluate("!$('#sError').textContent && $('#socLab').scrollHeight<=900 && $('#socLab').scrollWidth<=1600")
            png=page.screenshot(animations='disabled')
            if still:
                (GEN/('soc-film-'+still+'.png')).write_bytes(png)
            if pipe is not None:
                for _ in range(count):
                    pipe.write(png)
        frames+=count

    def tab(mode):
        page.click('[data-soc='+mode+']')

    def click(name):
        page.click('#s'+name)

    def sweep(at,count):
        for i in range(count):
            if pipe is not None:
                page.evaluate("""v=>{const e=$('#sCursor');e.value=v;e.dispatchEvent(new Event('input'))}""",at+i)
            take(3)

    # 8 s of bank arbitration, then 8 s comparing transfer sizes.
    caption(1,'四个端口\n都在等谁？','1,514','端口等待拍数之和','两路 DMA 共搬 4 KiB。行距 64 字节，每一行都排到 BANK 0。')
    take(24,'conflict')
    sweep(15,24)
    click('Pitch80')
    caption(1,'把每行起点\n再挪 16 字节','519 → 138','提交到轮询完成 · 周期','行距换成 80 字节，四个存储体各处理 128 次请求。等待降到零。')
    take(24,'banks')
    sweep(15,24)
    tab('copy')
    page.select_option('#sSize','16')
    caption(2,'先搬一块\n16 字节的数据','1.30×','复制加速比','短任务里，提交命令和确认完成的开销很显眼。')
    take(72)
    page.select_option('#sSize','1024')
    caption(2,'再复制 1 KiB\n同时读写','16.68×','1,551 拍 → 93 拍','计入上传、读取完成记录和下载，整个过程从 3,093 拍降至 247 拍。')
    take(24,'copy')
    sweep(37,32)

    tab('tickets')
    caption(3,'两个端口\n共用一个计数器','0 … 63','64 个唯一票号','每次取号先返回旧值，下一拍写回新值。蓝色的 W 就是原子写回。')
    take(36,'lock')
    sweep(8,20)
    click('Split')
    caption(3,'分开计数\n就能并行','64 拍','两组独立票号','两个存储体同时工作。每一组内部唯一，组与组之间允许相同票号。')
    take(24)
    sweep(8,16)

    # Each click executes the next SHOW on the processor before capture.
    page.evaluate("""()=>{$('[data-soc=matrix]').click();$('#sRun').click()}""")
    caption(4,'16 KiB 本地内存\n装得下吗？','96 KiB','两个输入矩阵和一份输出','共享内存保存完整矩阵。DMA 预取下一块，CPU 同时用 DOT8 计算当前块。')
    take(24)
    for pos in range(32):
        click('Block')
        if pos==16:
            caption(4,'逐块回写\n128 × 128','524,288','条四路 DOT8 指令','热图来自 B32 的实际计算结果。绿色表示正数，橙色表示负数。')
        if pos==31:
            caption(4,'从共享内存\n读回整个矩阵','16,384','个结果全部吻合','从上传到读回共 2,438,005 拍。程序装载和人工暂停单独计时。')
        take(5, {15:'tiles',31:'done'}.get(pos))
    take(56)
    tab('digits')
    caption(5,'一次上传\n连续识别十张图','47,824','输入、执行和读回 · 周期','权重只传一次。十组分数由 B32 计算，点选输入就能查看每一类的得分。')
    for i in range(10):
        click('Image'+str(i))
        if i==5:
            caption(5,'从像素到分数\n逐项检查','100 / 100','输出分数一致','十张合成样本的 240 个隐藏层值和 100 个输出分数都与参考计算吻合。')
        take(16, 'digits' if i==7 else None)
    take(8)
    assert frames==40*FPS,frames
    return frames

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--still', action='store_true')
    movie=GEN/'Bitfox8-V6.9-demo.mp4'
    errors=[]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome', headless=True, args=['--mute-audio'])
        page=browser.new_page(viewport={'width':1600,'height':900},offline=True)
        page.on('pageerror',lambda e:errors.append(str(e)))
        ff=None
        if not parser.parse_args().still:
            import imageio_ffmpeg
            ff=subprocess.Popen([imageio_ffmpeg.get_ffmpeg_exe(),'-loglevel','error','-y',
                '-f','image2pipe','-framerate',str(FPS),'-vcodec','png','-i','pipe:0',
                '-an','-c:v','libx264','-threads','4','-preset','fast','-crf','14',
                '-pix_fmt','yuv420p','-movflags','+faststart',str(movie)],stdin=subprocess.PIPE)
        try:
            frames=record(page,ff.stdin if ff else None)
            assert not errors,errors
        finally:
            browser.close()
            if ff:
                ff.stdin.close()
                if ff.wait()!=0:
                    raise RuntimeError('Video encoder failed')
    print('PASS',frames,'frames, 40 seconds of offline RTL replay')

if __name__=='__main__':
    main()
