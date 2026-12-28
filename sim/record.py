"""Deterministic silent tour of the local V5 application."""
from pathlib import Path
import subprocess,imageio_ffmpeg
from playwright.sync_api import sync_playwright
target=Path('generated/Bitfox8-V5.5-demo.mp4')
with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome',headless=True)
    page=browser.new_page(viewport={'width':1280,'height':800})
    page.add_init_script('window.requestAnimationFrame=f=>1')
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(Path('generated/Bitfox8-V5.5.html').resolve().as_uri())
    cmd=[imageio_ffmpeg.get_ffmpeg_exe(),'-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate','20','-vcodec','mjpeg','-i','pipe:0','-c:v','libx264','-threads','3','-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',str(target)]
    encoder=subprocess.Popen(cmd,stdin=subprocess.PIPE)
    for i in range(700):
        change=page.evaluate('''i=>{
            const actions={28:4,95:8,105:2,116:4,173:8,183:2,193:4,247:8,258:2,268:4,344:8,354:2,364:4,434:8,444:2,454:4,464:2,474:4,485:8,495:2,503:4};
            const k=actions[i]||0;
            if(i===564){$("#scope").close();$("#bus").click();return true}
            if(i===610){$('[data-bus="dma"]').click();return true}
            if(i===665){$('[data-bus="fault"]').click();return true}
            if(i===44)document.querySelector('[data-view="wipe"]').click();
            if(i>=44&&i<90){wipe.value=String(Math.round(50+36*Math.sin((i-44)/7)));wipe.oninput()}
            if(i===90)document.querySelector('[data-view="pair"]').click();
            if(i===310||i===335)document.querySelector('#art').click();
            if(i===405)document.querySelector('#inspectGPU').click();
            if(i>405&&i<432)return false;
            if(i===432)document.querySelector('#gpuDialog').close();
            if(k){held=k;lights();step(k,k)}
            else if(i===405)return true;
            else if(held&&!(i-1 in actions)&&!(i-2 in actions)){held=0;lights();step()}
            else if(i===526){$("#probe").click();position(303,145)}
            else if(i===546)position(680,242);
            else if(i>=526)return false;
            else if(m[0]!==3||i%5===0)step();
            else return false;
            return true;
        }''',i)
        if i in [10,40,130,224,295,321,376,408,480,550]:
            print('video frame',i,page.evaluate('[...m.slice(0,7)]'),flush=True)
            page.screenshot(path='generated/tour'+str(i)+'.png')
        if change or i==0:data=page.screenshot(type='jpeg',quality=94)
        encoder.stdin.write(data)
    encoder.stdin.close()
    assert encoder.wait()==0 and not errors,errors
    browser.close()
print(target,target.stat().st_size)
