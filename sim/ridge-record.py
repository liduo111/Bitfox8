"""Record Ridgeline without a browser, using the console's scanout and PCM."""
import argparse
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
import imageio_ffmpeg

root=Path(__file__).resolve().parents[1]
p=argparse.ArgumentParser(description=__doc__)
p.add_argument('--preview',action='store_true',help='also make an animated 320 x 192 preview')
args=p.parse_args()
ff=[imageio_ffmpeg.get_ffmpeg_exe(),'-hide_banner','-loglevel','error','-y']
out=root/'generated'
with TemporaryDirectory(dir=out,prefix='capture-') as tmp:
    subprocess.run(['node','sim/ridge-capture.cjs',tmp],cwd=root,check=True)
    src=ff+['-f','rawvideo','-pixel_format','rgb565le','-video_size','640x384','-framerate','30',
            '-i',str(Path(tmp)/'drive.rgb565')]
    subprocess.run(src+['-f','s16le','-ar','24000','-ac','1','-i',str(Path(tmp)/'drive.s16'),
                    '-vf','scale=1280:768:flags=neighbor','-c:v','libx264','-threads','4',
                    '-preset','fast','-crf','15','-pix_fmt','yuv420p','-c:a','aac','-b:a','96k',
                    '-movflags','+faststart',str(out/'Bitfox8-V8.0-race.mp4')],check=True)
    if args.preview:
        subprocess.run(src+['-t','5.8','-filter_complex',
                       'trim=duration=5.8,fps=15,scale=320:192:flags=neighbor,split[a][b];'
                       '[a]palettegen=max_colors=192[p];[b][p]paletteuse=dither=none',
                       '-loop','0',str(out/'ridgeline.gif')],check=True)
