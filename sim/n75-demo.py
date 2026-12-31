"""Record a silent, 64-second tour of the actual offline N75 lab.

Install Playwright and imageio-ffmpeg. Chrome runs offline. Only the
annotation column is added. All outputs and plots come from the app.
"""
import argparse
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

GEN=Path(__file__).resolve().parents[1]/'generated'
PAGE=(GEN/'Bitfox8-V8.1.html').as_uri()+'?lab=npu'
FPS=24
CSS="""
#n75Lab[open]{width:100vw;height:100vh;max-width:none;max-height:none;margin:0;outline:none;
  padding:15px 16px 15px 26px;border:0;border-radius:0;display:grid;
  grid-template-columns:285px minmax(0,1fr);gap:23px;background:#091117}
#tourScreen{display:flex;flex-direction:column;min-height:0;min-width:0;
  background:#0d171e;border:1px solid #34495e;border-radius:15px;overflow:hidden}
#tourRail{display:flex;flex-direction:column;min-height:0;padding:15px 0;
  font:16px/1.6 "Microsoft YaHei UI",sans-serif;color:#ebf2fa}
#tourBrand{font:800 25px/1.45 var(--mono);letter-spacing:1px}
#tourBrand span,#tourStep{color:#71e6c6}
#tourStep{margin-top:105px;font:700 15px var(--mono)}
#tourTitle{font:700 33px/1.46 "Microsoft YaHei UI",sans-serif;white-space:pre-line;
  margin-top:17px;letter-spacing:0}
#tourValue{margin-top:42px;font:750 43px/1.3 var(--mono);color:#ffbe84;letter-spacing:-1.4px}
#tourNote{margin-top:30px;font-size:18px;line-height:1.86;color:#cfdeeb}
#tourUnit{font-size:15px;color:#adc1d8}
#tourFooter{margin-top:auto;color:#9cb1ca;font:14px/1.6 var(--mono)}
#tourTicks{display:flex;gap:6px;margin:15px 0 3px}#tourTicks span{height:5px;flex:1;
  border-radius:4px;background:#344965}
#tourTicks .lit{background:#69dfc5}
#n75Lab .tourFocus{outline:2px solid #eac48b;outline-offset:2px}
#n75Lab .nbody{padding:13px 16px}
#n75Lab .ntop{min-height:52px;padding:10px 16px}
#n75Lab #n75Close{display:none}
#n75Lab .ncard{padding:14px}
#n75Lab .nnum{font-size:31px}
#n75Lab #tourScreen{outline:none}
#n75Lab :is(#n75Form,#n75Bars,#n75Scaling).tourFocus{outline-offset:6px;border-radius:5px}
#n75Lab :is(button,input){caret-color:transparent}
#n75Lab #tourNote{margin-right:4px}
#tourScreen{font-family:system-ui,"Microsoft YaHei UI",sans-serif}
"""

def record(p,pipe):
    p.goto(PAGE,timeout=120000)

    def done(custom=False):
        name = 'n75CustomStatus' if custom else 'n75Status'
        p.wait_for_function("""id=>{
            const e=document.getElementById(id);
            return e.textContent.includes('通过')||e.classList.contains('nerror');
        }""",arg=name,timeout=180000)
        assert '通过' in p.inner_text('#'+name), p.inner_text('#'+name)

    done()
    p.add_style_tag(content=CSS)
    p.evaluate("""()=>{
      const root=document.querySelector('#n75Lab'),shell=document.createElement('div'),rail=document.createElement('div');
      shell.id='tourScreen';rail.id='tourRail';
      while(root.firstChild)shell.appendChild(root.firstChild);
      rail.innerHTML='<div id="tourBrand">BITFOX <span>8</span> / V8.1</div><div id="tourStep"></div>'+
        '<div id="tourTitle"></div><div id="tourValue"></div><div id="tourUnit"></div>'+
        '<div id="tourNote"></div><div id="tourFooter">B32 + G7 + N75<br>OFFLINE RTL SIMULATION<br>INT8 · 16 × 8 × 8 MAC</div>'+
        '<div id="tourTicks"></div>';
      root.append(rail,shell);
    }""")
    frames=0
    def caption(i,tag,title,value,unit,note,focus):
        p.evaluate("""([i,tag,title,value,unit,note,focus])=>{
          const e=id=>document.getElementById('tour'+id);
          e('Step').textContent='0'+i+' / 08   '+tag;
          e('Title').textContent=title;e('Value').textContent=value;
          e('Unit').textContent=unit;e('Note').textContent=note;
          e('Ticks').innerHTML=Array.from({length:8},(_,j)=>'<span class="'+(j<i?'lit':'')+'"></span>').join('');
          for(const s of document.querySelectorAll('.tourFocus'))s.classList.remove('tourFocus');
          document.querySelector(focus).classList.add('tourFocus');
        }""",[i,tag,title,value,unit,note,focus])
    def take(count,key=None):
        nonlocal frames
        if pipe or key:
            png=p.screenshot(type='png',animations='disabled')
            if key:(GEN/('n75-tour-'+key+'.png')).write_bytes(png)
            if pipe:
                for _ in range(count):pipe.write(png)
        frames+=count
    def click(selector):
        p.click(selector)
        p.mouse.move(30, 30)

    def seek(value):
        p.locator('#n75Seek').evaluate("""(el,v)=>{
            el.value=v;el.dispatchEvent(new Event('input'));
        }""", value)

    def sweep(start, finish, count=48, hold=3):
        for j in range(count):
            seek(round(start + (finish - start) * j / (count - 1)))
            take(hold)

    assert '7.86' in p.inner_text('#n75GPUgain')
    caption(1,'INFERENCE','同一批图像\n交给三颗处理器','7.86×','N75 vs G7 · core clocks',
            '2,000 张图，同一组权重。GPU 用四组并发，NPU 首次装载权重。把第一批的计算逐拍展开。','.nbench')
    seek(22)
    take(48,'batch')
    sweep(22, 69)

    caption(2,'ERROR ANALYSIS','找出它们\n一起认错的图','99.2%','1,984 / 2,000 · synthetic',
            '每张图都检查 24 个隐藏值和 10 个分类分数。三颗处理器的结果逐项一致，包括这 16 次错误。','.nresult')
    for j in range(4):
        click('#n75Wrong')
        assert '错例' in p.inner_text('#n75Truth')
        take(48,'mistake' if not j else None)

    click('[data-ntime="total"]')
    assert '2.45' in p.inner_text('#n75GPUgain')
    caption(3,'TRANSFERS','把输入和输出\n一起算进来','2.45×','N75 vs G7 · with I/O',
            '核心只用 3,836 拍。加上上传、控制与读回，总共 18,104 拍。大头已经转到数据搬运。','#n75Bars')
    take(72,'total')
    click('[data-npage="io"]')
    p.wait_for_function("!document.querySelector('#n75IoCSV').disabled",timeout=150000)
    assert '14,859' in p.inner_text('#n75IoBars')
    caption(3,'TRANSFERS','前面算完的\n可以先读回来','−17.9%','18,104 → 14,859 clocks',
            '同一批 96,000 字节输出。NPU 写后面的数据，主机同时读取已完成的部分，节省 3,245 拍。','#n75IoBars')
    take(24,'io')
    for j in range(32):
        p.locator('#n75IoSeek').evaluate(" (el,v)=>{el.value=v;el.dispatchEvent(new Event('input'))}",160+196*j)
        take(3)
    click('[data-npage="compare"]')

    click('[data-ntime="cycles"]')
    click('[data-ncase="matrix"]')
    done()
    assert '4.11' in p.inner_text('#n75GPUgain')
    caption(4,'GEMM','128 阶矩阵\n每个格子都核对','2,141','Core clocks · 4.11× vs G7',
            '一拍最多 1,024 次有符号乘加。点选一个格子，可以追踪它所在的输出分块。','.nresult')
    take(48,'matrix')
    for x,y in [(0.23,0.15),(0.76,0.33),(0.37,0.56),(0.84,0.80)]:
        rect=p.locator('#n75Heat').bounding_box()
        p.mouse.click(rect['x']+rect['width']*x,rect['y']+rect['height']*y)
        p.mouse.move(30,30)
        take(36)

    caption(5,'DATAFLOW','让读取、计算\n和写回重叠','95.66%','Useful MACs / peak · GEMM',
            '两路有符号乘法共享一个 DSP。八个权重存储体并行供数，输入双缓冲提前取下一批。','.ndie')
    seek(0)
    take(24,'array')
    sweep(1, 248, 56, 3)

    click('#n75Explain')
    click('[data-nscale="matrix"]')
    caption(6,'SCALING','多加一倍 DSP\n还能快多少','1,536','R32 · memory floor',
            '同一矩阵，32 行版已经用满共享内存带宽。默认 16 行版在两个任务上每千逻辑单元的吞吐都最高。','#n75Scaling')
    for j in range(4):
        p.locator('#n75Scaling button').nth(j).click()
        p.mouse.move(30,30)
        take([16,16,24,40][j],'area' if j==3 else None)
    assert '1,536' in p.inner_text('#n75Floor')
    click('#n75ToWaves')
    assert '100.0%' in p.inner_text('#n75WaveStats')
    caption(6,'SCALING','每一拍都在\n读取或写入','100%','R32 · bus occupancy',
            '四组独立 Icarus 波形。蓝色是读取，橙色是写出。32 行版虽然还有空闲算力，总线已经没有空闲时钟。','.nwcard')
    take(42,'waves')
    click('#n75WaveJump')
    for j in range(18):
        p.locator('#n75WaveSeek').evaluate(" (e,v)=>{e.value=v;e.dispatchEvent(new Event('input'))}",100+5*j)
        take(3,'wave-detail' if j==8 else None)

    click('[data-npage="custom"]')
    done(True)
    caption(7,'PROGRAMMING','换一个网络\n让 B32 来调度','Fox 2','BFX2 · host + CPU replay',
            '改一组尺寸，生成并运行驱动程序。两次提交都逐项核对，还能导出源码、机器码和输入数据。','#n75Form')
    take(84,'program')
    for key,value in [('m','128'), ('k','64'), ('h','32'), ('n','16')]:
        p.fill(f'#n75Form input[name={key}]',value)
        take(6)
    click('#n75Form button')
    done(True)
    assert 'npu_shape(128, 64, 32, 16)' in p.inner_text('#n75Code')
    take(84,'custom')
    click('[data-npage="vision"]')
    p.wait_for_function("!document.querySelector('#n75VSave').disabled",timeout=120000)
    click('[data-nspatial="single"]')
    p.wait_for_function("!document.querySelector('#n75VSave').disabled",timeout=120000)
    assert '40,099' in p.inner_text('#n75VStats')
    caption(8,'VISION','把赛车画面\n交给八个卷积核','40,099','Device clocks · one pixel per row',
            'B8 和 V6 先画出赛道，主机缩小画面。N75 算出 38,400 个数。亮绿和橙色标出方向相反的边缘。','#n75VMap')
    take(72,'vision-single')
    click('[data-nspatial="auto"]')
    p.wait_for_function("!document.querySelector('#n75VSave').disabled",timeout=120000)
    assert '13,389' in p.inner_text('#n75VStats')
    caption(8,'VISION','一行共享\n六个窗口的像素','13,389','Device clocks · 3 × 2 windows',
            '同一帧图，合并窗口后传输量减少 66.2%。多做了一些乘零运算，但更快拿到了完全相同的结果。','#n75VStats')
    take(48,'vision')
    for c in [2,3,6]:
        click(f'[data-nfilter="{c}"]')
        take(24)
    assert frames == 64 * FPS,frames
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
            target=GEN/'Bitfox8-V8.1-n75-tour.mp4'
            ff=subprocess.Popen([imageio_ffmpeg.get_ffmpeg_exe(),'-loglevel','error','-y','-f','image2pipe',
                '-framerate',str(FPS),'-vcodec','png','-i','pipe:0','-an','-pix_fmt','yuv420p',
                '-c:v','libx264','-threads','3','-preset','fast','-crf','16','-movflags','+faststart',str(target)],stdin=subprocess.PIPE)
        try:
            frames=record(p,ff.stdin if ff else None)
            assert not errors,errors
        finally:
            browser.close()
            if ff:
                ff.stdin.close()
                if ff.wait():raise RuntimeError('video encoder failed')
    print('PASS',frames,'frames · 64 seconds of offline RTL replay')

if __name__=='__main__':main()
