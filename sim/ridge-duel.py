"""Render synchronized race telemetry, using the RGB565/PCM streams from ridge-duel.cjs."""
from pathlib import Path
from tempfile import TemporaryDirectory
from functools import lru_cache
import argparse
import json
import subprocess

import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'generated'
WIDTH, HEIGHT = 1440, 810
WHITE, MUTED, LINE = '#f4f3ec', '#acc2ca', '#354951'
ORANGE, AQUA = '#ff985c', '#52ead6'
BG, SURFACE = '#0a171e', '#11252e'
HOLD = 90

def locate(given, names):
    for name in ([given] if given else names):
        if Path(name).is_file():
            return name
    raise FileNotFoundError('Please supply --font with a Chinese TrueType or OpenType font')

def lookup():
    word = np.arange(65536, dtype=np.int32)
    return np.column_stack([((word >> 11) * 255 + 15) // 31,
                            (((word >> 5) & 63) * 255 + 31) // 63,
                            ((word & 31) * 255 + 15) // 31]).astype(np.uint8)

def render(folder, face):
    timeline = json.loads((folder / 'race.json').read_text())
    cpu, host = timeline['cpu'], timeline['host']
    count = len(cpu)
    assert count == len(host) == 476
    lut = lookup()
    sources = ['cpu', 'host']
    raw = [np.memmap(folder / (s + '.rgb565'), dtype='<u2', mode='r',
                     shape=(count, 384, 640)) for s in sources]
    tracks = [np.fromfile(folder / (s + '.s16'), dtype='<i2') for s in sources]
    assert all(len(t) == count * 800 for t in tracks)
    audio = folder / 'stereo.s16'
    np.pad(np.stack(tracks, axis=1), ((0, HOLD * 800), (0, 0))).astype('<i2').tofile(audio)
    cmd = [imageio_ffmpeg.get_ffmpeg_exe(), '-hide_banner', '-loglevel', 'error', '-y',
           '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{WIDTH}x{HEIGHT}', '-r', '30',
           '-i', 'pipe:0', '-f', 's16le', '-ar', '24000', '-ac', '2', '-i', str(audio),
           '-c:v', 'libx264', '-threads', '4', '-preset', 'fast', '-crf', '15',
           '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '144k', '-movflags', '+faststart',
           str(OUT / 'Bitfox8-V6.9-duel.mp4')]

    @lru_cache(None)
    def font(size):
        return ImageFont.truetype(face, size)

    def label(x, y, text, size, color=WHITE, anchor='lm'):
        draw.text((x, y), str(text), font=font(size), fill=color, anchor=anchor)

    def column(i):
        return 142 + round(890 * i / (count - 1))

    def points(data):
        return [(column(i), 702 - round(item['x'] * 1.13)) for i, item in enumerate(data)]

    lines = [points(cpu), points(host)]
    delta = np.abs(np.array([c['x'] - n['x'] for c, n in zip(cpu, host)]))
    changed = np.cumsum(delta > 0)
    max_gap = np.maximum.accumulate(delta)
    base = Image.new('RGB', (WIDTH, HEIGHT), BG)
    draw = ImageDraw.Draw(base)
    label(48, 40, 'BITFOX', 32)
    label(177, 40, '8', 32, ORANGE)
    label(226, 40, '云脊竞速    /    双路同步回放', 25)
    label(753, 40, 'V6.9     ·     CPU + GPU     /     RTL 仿真', 18, MUTED)
    for x, color, title, subtitle in [
            (56, ORANGE, 'CPU 规则驾驶', '8 位游戏固件   /   ROM 06'),
            (744, AQUA, '神经网络驾驶', '主机计算   /   INT8   8 → 16 → 4')]:
        draw.rounded_rectangle((x-10, 83, x+649, 585), 14, fill=SURFACE)
        draw.rectangle((x+6, 100, x+12, 124), fill=color)
        label(x+26, 110, title, 23, color)
        label(x+630, 110, subtitle, 17, MUTED, 'rm')
        for dx, name in [(5, '横向位置'), (159, 'CPU 指令'), (322, '三角形'), (472, '绘制时钟')]:
            label(x+dx, 553, name, 16, MUTED)
    label(48, 616, '横向位置', 21)
    label(166, 616, '中线为 0，向右为正', 16, MUTED)
    label(1035, 616, '按游戏更新次数对齐', 16, MUTED, 'rm')
    for xpos, name, shade in [(505, 'CPU', ORANGE), (614, 'INT8', AQUA)]:
        draw.line((xpos, 617, xpos + 24, 617), fill=shade, width=4)
        label(xpos + 35, 616, name, 16, shade)
    for y, name in [(657, '+40'), (702, '0'), (747, '−40')]:
        label(115, y, name, 16, MUTED, 'rm')
        draw.line((142, y, 1032, y), fill=LINE, width=1)
    for n in [1, 120, 240, 360, 476]:
        x = column(n - 1)
        draw.line((x, 652, x, 753), fill=LINE)
        label(x, 775, str(n), 16, MUTED, 'mm')
    for pts in lines:
        draw.line(pts, fill='#30424a', width=3)
    draw.line((1081, 605, 1081, 783), fill=LINE, width=2)
    label(1119, 620, '横向位置不同的帧数', 17, MUTED)
    label(1119, 721, '当前差值', 16, MUTED)
    label(1260, 721, '最大差值', 16, MUTED)
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as movie:
        for i in range(count):
            canvas = base.copy()
            draw = ImageDraw.Draw(canvas)
            label(1390, 39, f'{i+1:03d} / {count}    ·    {(i+1)/30:05.2f} s', 23, WHITE, 'rm')
            draw.line((0, 74, WIDTH * (i+1) // count, 74), fill=ORANGE, width=3)
            for k, (x, color, state) in enumerate([(56, ORANGE, cpu[i]), (744, AQUA, host[i])]):
                # Each panel comes directly from its own 640 x 384 scanout.
                canvas.paste(Image.fromarray(lut[raw[k][i]]), (x, 136))
                for dx, value in [(123, f"{state['x']:+d}" if state['x'] else "0"), (285, state['instructions']),
                                  (426, state['triangles']), (632, f"{state['clocks']:,}")]:
                    label(x+dx, 553, value, 21, color if dx == 123 else WHITE, 'rm')
                if i:
                    draw.line(lines[k][:i+1], fill=color, width=6 if not k else 2, joint='curve')
            x = column(i)
            draw.line((x, 649, x, 755), fill=WHITE, width=1)
            for pts, color, size in [(lines[0], ORANGE, 7), (lines[1], AQUA, 4)]:
                x, y = pts[i]
                draw.ellipse((x-size, y-size, x+size, y+size), fill=color)
            label(1119, 664, f'{changed[i]} / {i+1}', 34)
            label(1119, 758, delta[i], 26, AQUA)
            label(1260, 758, max_gap[i], 26, ORANGE)
            if i == 208:
                canvas.save(OUT / 'duel.png')
            frame = canvas.tobytes()
            movie.stdin.write(frame)
        for _ in range(HOLD):
            movie.stdin.write(frame)
        movie.stdin.close()
        if movie.wait():
            raise RuntimeError('FFmpeg encoding failed')
    print('PASS', count, 'synchronized frame pairs, stereo PCM and', HOLD, 'result frames')

if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--font', help='Chinese font file for the instrument labels')
    args = cli.parse_args()
    font_file = locate(args.font, ['C:/Windows/Fonts/msyhbd.ttc',
        '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc',
        '/System/Library/Fonts/PingFang.ttc'])
    with TemporaryDirectory(dir=OUT, prefix='duel-') as tmp:
        subprocess.run(['node', 'sim/ridge-duel.cjs', tmp], cwd=ROOT, check=True)
        render(Path(tmp), font_file)
