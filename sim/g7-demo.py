"""Silent 48-second walkthrough of the offline G7 model and actual outputs.
The side captions use measured counts, while controls move through captured
clock samples. No network assets, browser GPU kernels or replacement pixels.
"""
import argparse
from pathlib import Path
import subprocess
from playwright.sync_api import sync_playwright

GEN=Path(__file__).resolve().parents[1]/'generated'
URL=(GEN/'Bitfox8-V7.5.html').as_uri()+'?lab=g7&mode=matrix'
FPS=24
CSS="""
#g7Lab[open]{display:grid;width:100vw;height:100vh;max-width:100vw;max-height:100vh;
 margin:0;border:0;border-radius:0;grid-template-columns:310px minmax(0,1fr);
 padding:14px 28px;align-items:center;gap:26px;background:
 radial-gradient(ellipse at -12% 50%,#1e354a 0%,#0b1320 55%,#070e19 100%)}
#g7Shell{border-radius:15px;background:#0c1420;overflow:hidden;border:1px solid #43566c}
#g7Lab :focus{outline:none}
#g7Lab .g7Head{padding:9px 18px}
#g7Lab .g7Body{padding:13px 18px;gap:10px}
#g7Lab .g7Card{padding:13px 16px}
#g7Lab .g7Hero{margin:5px 0 8px}
#g7Lab .g7Hero b{font-size:38px}
#g7Lab .g7Tabs button{padding-block:10px}
#g7Lab .g7Row{gap:11px}
#g7Table{margin:8px 0}
#g7Lab #g7Editor textarea,#g7Lab #g7Nums{height:238px;line-height:18px}
#g7Lab #g7Dump{line-height:1.55}
#g7Lab[data-mode=code] #g7Footnote{display:none}
#g7Lab aside{display:flex;flex-direction:column;align-items:stretch;height:768px;padding:0 5px}
#vBrand{font:bold 28px var(--mono);color:#fff8e7;letter-spacing:-1px}
#vBrand b,#vStep{color:#61e4c4}
#vType,#vStep,#vCode{font:16px/1.6 var(--mono);letter-spacing:1px}
#vType,#vCode{color:#a1b7ce;margin-top:7px}
#vStep{font-weight:bold;margin-top:83px;margin-bottom:12px}
#vHead{font:700 35px/1.42 "Microsoft YaHei UI",sans-serif;white-space:pre-line}
#vValue{font:700 47px/1.2 var(--mono);letter-spacing:-1.5px;color:#ffc086;margin-top:34px}
#vUnit{font-size:16px;color:#b4c7df;margin-top:4px}
#vText{font-size:19px;line-height:1.8;color:#e0e9f4;margin-top:27px;text-wrap:balance}
#vCode{margin-top:auto;font-size:14px}
#vBar{display:flex;gap:7px;margin-top:16px}
#vBar i{flex:1;border-radius:4px;background:#344a60;height:5px}#vBar i.lit{background:#61e4c4}
"""

def record(page,pipe):
    frames=0
    page.goto(URL)
    page.add_style_tag(content=CSS)
    def done():
        page.wait_for_function("$('#g7Lab').dataset.ready==='true'||!$('#g7Error').hidden",timeout=120000)
        assert not page.locator('#g7Error').text_content()
    done()
    page.evaluate("""()=>{
       const root=$('#g7Lab'),shell=document.createElement('div'),intro=document.createElement('aside');
       shell.id='g7Shell';
       while(root.firstChild)shell.appendChild(root.firstChild);
       intro.innerHTML='<div id="vBrand">BITFOX 8 <b>V7.5</b></div><div id="vType">G7 / COMPUTE GPU</div>'+
        '<div id="vStep"></div><div id="vHead"></div><div id="vValue"></div><div id="vUnit"></div>'+
        '<div id="vText"></div><div id="vCode">64 SIMD LANES · INT8 / INT32<br>RTL SIMULATION · SAME CLOCK</div><div id="vBar"></div>';
       root.append(intro,shell);
    }""")
    def caption(n,head,value,unit,note):
        label=['MATRIX','PIPELINE','INFERENCE','BATCH','FRACTAL','ASSEMBLY'][n-1]
        page.evaluate("""([n,label,head,value,unit,note])=>{
            $('#vStep').textContent='0'+n+' / 06  ·  '+label;
            $('#vHead').textContent=head;$('#vValue').textContent=value;
            $('#vUnit').textContent=unit;$('#vText').textContent=note;
            $('#vBar').innerHTML=Array.from({length:6},(_,i)=>'<i class="'+(i<n?'lit':'')+'"></i>').join('');
        }""",[n,label,head,value,unit,note])

    def take(count,still=None):
        nonlocal frames
        if pipe is not None or still:
            metrics=page.evaluate("""()=>{
              document.activeElement.blur();
              const e=$('#g7Lab');
              return [e.scrollWidth,e.scrollHeight,$('#g7Error').textContent,$('#g7Shell').clientHeight]
            }""")
            assert metrics[0]<=1600 and metrics[1]<=900 and not metrics[2] and metrics[3]<874,metrics
            png=page.screenshot(animations='disabled')
            if still:(GEN/('g7-film-'+still+'.png')).write_bytes(png)
            if pipe is not None:
                for _ in range(count):pipe.write(png)
        frames+=count

    def tab(name):
        page.click('[data-g7='+name+']')
        done()

    def change(name,val):
        page.select_option('#g7'+name,str(val))
        done()

    def slide(name,value):
        page.evaluate("""([n,v])=>{
          const s=$('#g7'+n);s.value=v;s.dispatchEvent(new Event('input'))
        }""",[name,value])

    def sweep(lo,step,count,hold):
        for i in range(count):
            if pipe is not None:slide('Cursor',lo+step*i)
            take(hold)

    def speed():
        return page.locator('#g7Speed').text_content()

    # 1. Equal transfers, and a second view of the same counters.
    assert speed()=='162.33×'
    caption(1,'同一道矩阵题\nB32 和 G7','162.33×','计入上传和读回的同频加速比','输入两个 128 × 128 矩阵。B32 用了 2,438,005 拍，G7 用了 15,019 拍。')
    take(48,'matrix')
    sweep(900,105,16,3)
    page.click('[data-gtime=cycles]')
    assert speed()=='276.27×'
    caption(1,'只看执行时间\n差距有多大？',speed(),'CPU 与 GPU 执行周期之比','两边输入相同，16,384 个输出逐个核对。加上传输后，读回结果的成本更加明显。')
    sweep(2580,201,32,3)

    # 2. Residency is different from width. Show the same kernel twice.
    page.click('[data-gtime=total]')
    page.locator('#g7Groups button').first.click()
    done()
    caption(2,'一个组\n独自读写和计算','12,308','单组运行 · G7 执行周期','每组有 64 路。只有一组时，读取操作数期间乘加管线会出现空档。')
    take(36,'one')
    sweep(1900,200,20,3)
    page.locator('#g7Groups button').last.click()
    done()
    caption(2,'切到四组\n交错执行','93.1%','乘加拍数占执行周期的比例','同一套乘法器，四组轮流使用。每次写回都有 64 个 INT32 结果。')
    sweep(440,135,32,3)
    # 3. A real ten-image inference run. Eight images share one wave.
    tab('digits')
    assert speed()=='59.78×'
    caption(3,'从 64 个像素\n到 10 个分数',speed(),'十张图片 · 含传输','左边是同频周期对比。右边每条横线对应一个类别，得分最高的类别就是预测结果。')
    for i in range(5):
        slide('Sample',i)
        take(20)
    caption(3,'检查每一个\n隐藏层输出','240 / 240','10 张图 × 24 个激活值','隐藏层以 8 位整数保存在片内。下面是写回寄存器的通道值，按时钟采样。')
    for i in range(5,9):
        slide('Sample',i)
        take(23,'digits' if i==7 else None)
    # 4. The large case includes mistakes by the model.
    change('Batch',2000)
    assert speed()=='182.55×'
    caption(4,'一次送入\n两千张图片',speed(),'整个批次 · 含传输','权重只需上传一次。G7 用 51,824 拍交回全部结果，其中 37,555 拍在执行程序。')
    for i in [2,289,456,712,935]:
        slide('Sample',i);take(20)
    caption(4,'模型也会\n认错数字','16 / 2,000','合成测试集中的错误预测','这 16 张图，两个处理器算出的分数相同，也都选错了类别。')
    for i in range(4):
        page.click('#g7Miss');take(23,'miss' if i==1 else None)
    # 5. The shader is ordinary integer assembly with an atomic queue.
    tab('fractal')
    change('Size',256)
    caption(5,'没有矩阵指令\n也能算图像','40,960','每幅图的像素数','一张票领取 64 个像素。G7 用整数运算完成复数迭代和着色，浏览器读回 RGB。')
    take(56,'julia')
    change('View','coast');take(40)
    caption(5,'每一组完成后\n继续领取任务','640','个动态分配的任务','每个像素需要的迭代次数不同。右侧列出了四组实际发射的指令数。')
    change('View','spiral');take(48)
    change('View','islands');take(48,'islands')
    # 6. Change an immediate, rerun and show an actual readback.
    tab('code')
    page.evaluate("$('#g7Source').scrollTop=120")
    caption(6,'改一行汇编\n看结果怎么变','12','条指令 · 4 个线程组','这个程序读入 256 个整数。先乘三加七，再与通道编号做异或，最后把负数清零。')
    take(48,'code')
    sweep(35,2,16,3)
    src=page.input_value('#g7Source')
    page.fill('#g7Source',src.replace('v4, v4, 7','v4, v4, 70'))
    page.press('#g7Source','Control+Enter')
    done()
    page.evaluate("$('#g7Source').scrollTop=120")
    caption(6,'把 7 改成 70\n再次装载','256','个输出字 · 从共享内存读回','同一份 Verilog 电路可以换程序。打开 G7 内核编辑器，试试自己的指令。')
    take(96,'edit')
    assert frames==48*FPS,frames
    return frames

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--still', action='store_true')
    movie=GEN/'Bitfox8-V7.5-demo.mp4'
    errors=[]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel='chrome', headless=True, args=['--mute-audio'])
        page=browser.new_page(viewport={'width':1600,'height':900},offline=True,device_scale_factor=1.2)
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
    print('PASS',frames,'frames, 48 seconds of offline RTL replay')

if __name__=='__main__':
    main()
