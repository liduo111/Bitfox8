"""Record a silent, 56-second tour of the actual offline Fox Compute lab.

Install Playwright and imageio-ffmpeg. Chrome runs offline. Only the
annotation column is added. All outputs and plots come from the app.
"""
import argparse
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

GEN=Path(__file__).resolve().parents[1]/'generated'
PAGE=(GEN/'Bitfox8-V8.1.html').as_uri()+'?lab=compute&kernel=classify&tab=profile'
FPS=24
CSS="""
#fcLab[open]{width:100vw;height:100vh;max-width:none;max-height:none;margin:0;
  padding:15px 20px 15px 26px;border:0;border-radius:0;display:grid;
  grid-template-columns:285px minmax(0,1fr);gap:23px;background:#080f1b}
#tourScreen{display:flex;flex-direction:column;min-height:0;min-width:0;
  background:#0c1829;border:1px solid #34495e;border-radius:15px;overflow:hidden}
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
#fcLab .tourFocus{outline:2px solid #eac48b;outline-offset:2px}
#fcLab .fcBody{padding:12px;gap:13px}
#fcLab .fcMetrics div{padding:10px}
#fcLab .fcResults,#fcLab #fcData{gap:10px}
#fcLab #fcClose{display:none}
#fcLab .fcEditor textarea{caret-color:transparent}
"""

def record(p,pipe):
    p.goto(PAGE,timeout=120000)
    def done():
        p.wait_for_function("document.querySelector('#fcLab').dataset.ready==='true'||document.querySelector('#fcState').dataset.kind==='error'",timeout=180000)
        assert '✓' in p.inner_text('#fcState'),p.inner_text('#fcState')
    done()
    p.add_style_tag(content=CSS)
    p.evaluate("""()=>{
      const root=document.querySelector('#fcLab'),shell=document.createElement('div'),rail=document.createElement('div');
      shell.id='tourScreen';rail.id='tourRail';
      while(root.firstChild)shell.appendChild(root.firstChild);
      rail.innerHTML='<div id="tourBrand">BITFOX <span>8</span> / V8.1</div><div id="tourStep"></div>'+
        '<div id="tourTitle"></div><div id="tourValue"></div><div id="tourUnit"></div>'+
        '<div id="tourNote"></div><div id="tourFooter">FOX 3 · B32 + G7<br>OFFLINE RTL SIMULATION<br>01 DEVICE · 64 LOGICAL LANES</div>'+
        '<div id="tourTicks"></div>';
      root.append(rail,shell);
    }""")
    frames=0
    def caption(i,tag,title,value,unit,note,focus):
        p.evaluate("""([i,tag,title,value,unit,note,focus])=>{
          const e=id=>document.getElementById('tour'+id);
          e('Step').textContent='0'+i+' / 07   '+tag;
          e('Title').textContent=title;e('Value').textContent=value;
          e('Unit').textContent=unit;e('Note').textContent=note;
          e('Ticks').innerHTML=Array.from({length:7},(_,j)=>'<span class="'+(j<i?'lit':'')+'"></span>').join('');
          for(const s of document.querySelectorAll('.tourFocus'))s.classList.remove('tourFocus');
          document.querySelector(focus).classList.add('tourFocus');
        }""",[i,tag,title,value,unit,note,focus])
    def take(count,key=None):
        nonlocal frames
        if pipe or key:
            png=p.screenshot(type='png',animations='disabled')
            if key:(GEN/('tour-'+key+'.png')).write_bytes(png)
            if pipe:
                for _ in range(count):pipe.write(png)
        frames+=count
    def pick(name):
        p.select_option('#fcPreset',name)
        done()
        p.mouse.move(35,30)
    def move(id,value):
        p.evaluate("""([id,v])=>{
            const el=document.getElementById('fc'+id);el.value=v;el.dispatchEvent(new Event('input'));
        }""",[id,value])
    def sweep(id,start,finish,n,hold):
        for i in range(n):
            move(id,round(start+(finish-start)*i/max(1,n-1)))
            take(hold)
    def tab(name):
        p.click('[data-fc='+name+']')
        p.mouse.move(30,30)
    assert '30,142' in p.inner_text('#fcMetrics')
    caption(1,'INFERENCE','这张图\n为什么认错了','1,984 / 2,000','Synthetic images · 99.2%','同一份权重，逐个检查 20,000 个分数。黄色是标签，粉色是预测错误的类别。','#fcScores')
    take(48)
    for j in range(4):
        p.click('#fcWrong')
        assert p.locator('#fcLogits .miss').count()==1
        take(36,'digits' if j==0 else None)
    assert '1.511' in p.inner_text('#fcMetrics')
    caption(2,'PROFILER','隐藏层数据\n直接送往下一层','1.511×','45,541 → 30,142 GPU clocks','对照程序将激活写回共享内存，再读回来。直接复用分块，少传输了 384,000 字节。','#fcMetrics')
    p.locator('#fcHotspots button').first.click()
    take(48,'profile')
    sweep('Window',0,117,36,4)
    pick('dense')
    caption(3,'AUTOTUNE','并行组数\n用实测来选','8','Candidates · same inputs','改变驻留组数和分块策略。先核对所有输出，再按含上传和读回的总周期排序。','#fcTune')
    take(54)
    p.click('#fcTune')
    done()
    p.click('#fcCandidates summary')
    assert '17,475' in p.inner_text('#fcCandidates')
    caption(3,'AUTOTUNE','三组驻留\n赢下这次测试','17,475','Clocks including transfers','这次运算的输入为 63 × 61，输出为 63 × 51。四组同时工作时，总开销略高。','#fcCandidates')
    take(138,'tune')
    pick('float')
    assert '1.4210855e-14' in p.inner_text('#fcValue')
    caption(4,'FP32','同一个公式\n两种舍入顺序','2⁻⁴⁶','Fused result · split result 0','先乘后加会舍入两次。这里只在最后舍入一次，恰好保留了抵消后的微小差值。','#fcValue')
    tab('asm')
    take(80,'float')
    tab('lanes')
    for i in [0,3,8,15,19,23,21]:
        move('Write',i)
        take(16)
    pick('mixed')
    tab('profile')
    for name,label,err in [('mixed','FP16','0.0260%'),('bfloat','BF16','0.2118%')]:
        if name!='mixed':pick(name)
        assert err in p.inner_text('#fcNotes')
        p.click('#fcDiff')
        caption(5,'MIXED PRECISION',label+' 输入\nFP32 逐项累加',err,'Relative L2 error · 128³','同一批输入，核心用时均为 132,653 拍。热图按各自的最大绝对误差缩放。','.fcOutput')
        take(36,name)
        sweep('Index',1200,13200,15,4)
    pick('mlp')
    caption(6,'B32 DISPATCH','把神经网络\n交给 CPU 调度','39 → 23 → 24','BF16 weights · FP32 scores','Fox 生成 B32 和 G7 两份机器码。CPU 启动同一个内核两次，并读回第一个输出值。','#fcHost')
    take(60)
    p.click('#fcHost')
    done()
    assert '4,072' in p.inner_text('#fcCPU')
    caption(6,'B32 DISPATCH','程序留在片上\n第二次更快','4,072','B32 clocks · includes G7','第一次调用 6,634 拍，第二次省去程序装载。两次都核对完整的输出数组。','#fcCPU')
    take(132,'b32')
    pick('fractal')
    caption(7,'FOX COMPILER','从一行 Fox\n找到机器指令','10,240','Julia pixels · 128 × 80','每个像素来自 G7 的计算结果。点击机器码定位源语句，也可以回放 64 路写回。','.fcPlot')
    tab('asm')
    p.locator('#fcAsm button').nth(25).click()
    take(48,'fractal')
    sweep('Index',1545,9270,24,3)
    tab('lanes')
    last=int(p.locator('#fcWrite').get_attribute('max'))
    sweep('Write',max(0,last-35),last,24,3)
    assert frames==56*FPS,frames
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
            target=GEN/'Bitfox8-V8.1-compute-tour.mp4'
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
    print('PASS',frames,'frames · 56 seconds of offline RTL replay')

if __name__=='__main__':main()
