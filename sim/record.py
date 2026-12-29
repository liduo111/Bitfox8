"""Deterministic silent tour of the V6 application at 20 video frames per second."""
from pathlib import Path
import subprocess,imageio_ffmpeg
from playwright.sync_api import sync_playwright
target=Path('generated/Bitfox8-studio-demo.mp4')
with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome',headless=True)
    page=browser.new_page(viewport={'width':1280,'height':800})
    page.add_init_script('window.requestAnimationFrame=f=>1')
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.goto(Path('generated/Bitfox8-V7.5.html').resolve().as_uri()+'?lab=3d')
    cmd=[imageio_ffmpeg.get_ffmpeg_exe(),'-hide_banner','-loglevel','error','-y','-f','image2pipe','-framerate','20','-vcodec','mjpeg','-i','pipe:0','-c:v','libx264','-threads','3','-preset','veryfast','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',str(target)]
    encoder=subprocess.Popen(cmd,stdin=subprocess.PIPE)
    for i in range(900):
        change=page.evaluate('''i=>{
            const tap=sel=>{$(sel).click();document.activeElement.blur();return true};
            const load=name=>{
                tap('#openShader');tap('[data-look='+name+']');tap('#useLook');
            };
            if(i===0){document.activeElement.blur();setOrbit(true)}
            if(i<160){
                yaw.value=angle(13+Math.round(256*i/160));
                pitch.value=Math.round(5+15*Math.sin(i*Math.PI/80));
                draw3();return true
            }
            if(i===160){tap('[data-model=chip]');setOrbit(true)}
            if(i>=160&&i<250){
                if(i===208)tap('[data-mat=z]');
                yaw.value=angle(-18-(i-160)*2);draw3();return true
            }
            if(i===250){tap('[data-mat=raw]');return tap('[data-model=cross]')}
            if([274,316].includes(i))return tap('#reverse');
            if(i===296)return tap('#depthTest');
            if(i===333)return tap('#depthTest');
            if(i===340){geo.close();return true}
            if(i>=340&&i<366){if(i%6)return false;step();return true}
            if(i===366){step(4);return true}
            if(i>=367&&i<450){step();return true}
            if(i===450){tap('#openShader');return tap('[data-look=pulse]')}
            if(i===475){px6=190;py6=150;showTap();return true}
            if(i===498)return tap('[data-look=neon]');
            if(i===520)return tap('#useLook');
            if(i>520&&i<600){
                if(i===543)tap('button[data-view=wipe]');
                if(i>=543&&i<584){wipe.value=String(Math.round(50+40*Math.sin((i-543)/6.5)));wipe.oninput()}
                if(i===584)tap('button[data-view=pair]');
                step();return true
            }
            if(i===600)return tap('#inspectGPU');
            if(i===632){$('.packetList').scrollTop=99999;return true}
            if(i===655){$('#gpuDialog').close();tap('#bus');return tap('[data-bus=shader]')}
            if(i===687){busSelect(1);return true}
            if(i===715){
                fabric.close();step(8);step(2);step(2);step(2);step(4);load('pulse');
                if(m[0]!==4)throw Error('Sky launch');
                return true
            }
            if(i===805){
                step(8);step(2);step(4);load('ice');
                if(m[0]!==5)throw Error('Guard launch');
                return true
            }
            if(i>715&&i<870){step();return true}
            if(i===870)return tap('#openMesh');
            if(i>870&&i<893){yaw.value=angle(13+Math.round(12*Math.sin((i-870)*Math.PI/22)));draw3();return true}
            return false;
        }''',i)
        if i in [0,169,220,250,305,350,410,480,534,566,601,677,787,845,899]:
            print('video frame',i,page.evaluate('[...m.slice(0,7)]'),flush=True)
            page.screenshot(path='generated/tour'+str(i)+'.png')
        if change or i==0:data=page.screenshot(type='jpeg',quality=95)
        encoder.stdin.write(data)
    encoder.stdin.close()
    assert encoder.wait()==0 and not errors,errors
    browser.close()
print(target,target.stat().st_size)
