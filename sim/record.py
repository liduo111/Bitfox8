"""Optional deterministic silent capture of the local page. Run from the root."""
from pathlib import Path
import subprocess,sys
import imageio_ffmpeg
from playwright.sync_api import sync_playwright
W,H,FPS=1280,800,24
target=Path('generated/Bitfox8-V3-demo.mp4')
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome',headless=True)
    pg=b.new_page(viewport={'width':W,'height':H})
    pg.add_init_script('window.requestAnimationFrame=f=>1')
    errors=[]
    pg.on('pageerror',lambda e:errors.append(str(e)))
    pg.goto(Path('generated/Bitfox8-V3.html').resolve().as_uri())
    cmd=[imageio_ffmpeg.get_ffmpeg_exe(),'-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate',str(FPS),'-vcodec','mjpeg','-i','pipe:0','-c:v','libx264','-threads','4','-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',str(target)]
    encoder=subprocess.Popen(cmd,stdin=subprocess.PIPE)
    for i in range(FPS*18):
        pg.evaluate('''i=>{
            if(i===84){mode(1);setPlaying(false)}
            if(i>=84&&i<144){slider.value=Math.round(160-130*Math.sin((i-84)/60*2*Math.PI));wipe()}
            if(i===144){mode(2);setPlaying(true)}
            if(i===192){mode(0);boot(1)}
            if(i===300){mode(0);boot(2)}
            if(i===382)directional(2,true);
            if(i===383)directional(2,false);
            if(i!==0&&i!==192&&i!==300&&playing)advance();
            if(document.body.scrollHeight>800)throw Error('Layout clipped');
        }''',i)
        if i in [16,94,160,248,340]:
            pg.screenshot(path='generated/video'+str(i)+'.png')
            print('video frame',i,flush=True)
        encoder.stdin.write(pg.screenshot(type='jpeg',quality=94))
    encoder.stdin.close()
    assert encoder.wait()==0 and not errors,errors
    b.close()
print(target,target.stat().st_size)
