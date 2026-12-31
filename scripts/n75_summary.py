"""Produce a self-contained bilingual N75 comparison from reviewed measurements."""
import csv
import json
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GEN, REPORTS = ROOT / 'generated', ROOT / 'reports'
DATA = json.loads((GEN / 'n75.json').read_text(encoding='utf8'))
# Keep the recorded baseline independent of the bundled release.
V = '8.0.0'
LAB = 'https://liduo111.github.io/Bitfox8/?lab=npu&amp;v=' + V
REPO = 'https://github.com/liduo111/Bitfox8/blob/v' + V + '/'


def rows(name):
    with (REPORTS / name).open(encoding='utf8') as data:
        return list(csv.DictReader(data))


# Compare the human-readable timing table against the lab's machine-readable
# counters before using either input. No simulation takes place in the report.
TIMES = rows('n75.csv')
DEVICES = rows('n75-devices.csv')
SCALE = rows('n75-scale.csv')
ENGINES = {'B32': 'cpu', 'G7': 'gpu', 'N75': 'npu',
           'N75-resident': 'warm', 'N75-stream': 'stream'}
NAMES = ('B32', 'G7', 'N75 R4', 'N75 R8', 'N75 R16', 'N75 R32', 'B32 SoC')


def check():
    seen = set()
    for row in TIMES:
        name = 'matrix' if row['task'] == 'gemm-128' else row['task'].split('-')[1]
        key = ENGINES[row['engine']]
        item = DATA['jobs'][name][key]
        assert (name, key) not in seen
        seen.add((name, key))
        assert int(row['macs']) == DATA['jobs'][name]['macs']
        for field in 'cycles boot input run output total cold'.split():
            assert int(row[field]) == item[field], (name, key, field)
        assert item['total'] == item['input'] + item['run'] + item['output']
        assert item['cold'] == item['boot'] + item['total']
    assert len(seen) == 18 and len(SCALE) == 16 and len(DEVICES) == 7
    for name, column in [('matrix', 'gemm128'), ('2000', 'digits2000')]:
        job = DATA['jobs'][name]
        assert min(job['waveSweep']) == job['gpu']['cycles']
        for k, idx in [('cpu', 0), ('gpu', 1), ('npu', 4)]:
            assert int(DEVICES[idx][column + '_cycles']) == job[k]['cycles']
        for row in SCALE:
            if row['task'] != name or int(row['reuse']):
                continue
            part = next(x for x in DEVICES if x['module'] == 'bf_n75-r' + row['rows'])
            assert part[column + '_cycles'] == row['cycles']


def table(headers, values, focus=()):
    def cells(tag, data):
        return ''.join(f'<{tag}>{escape(str(v))}</{tag}>' for v in data)
    html = '<div class="scroll"><table><thead><tr>' + cells('th', headers) + '</tr></thead><tbody>'
    for i, row in enumerate(values):
        cls = ' class="focus"' if i in focus else ''
        html += f'<tr{cls}>' + cells('td', row) + '</tr>'
    return html + '</tbody></table></div>'


def bars(j):
    base = j['npu']['total']
    sections = []
    for key, caption, segments in [
        ('npu', 'A', [(j['npu'][k], color) for k, color in
                      [('input', 'in'), ('run', 'core'), ('output', 'out')]]),
        ('stream', 'B', [(j['stream']['input'], 'in'), (j['stream']['combined'], 'mix')])
    ]:
        bands = ''.join(f'<span class="{c}" style="width:{100*x/base:.5f}%">{x:,}</span>' for x, c in segments)
        sections.append(f'<div class="bar"><b>{caption}</b><div>{bands}</div><strong>{j[key]["total"]:,}</strong></div>')
    return ''.join(sections)


def make(zh):
    def t(c, e):
        return c if zh else e

    full = DATA['jobs']['2000']
    matrix = DATA['jobs']['matrix']
    lines = []
    for name, label in [('matrix', '128³'), ('1', t('1 张', '1 image')),
                        ('10', t('10 张', '10 images')), ('2000', t('2,000 张', '2,000 images'))]:
        j = DATA['jobs'][name]
        for metric, title in [('cycles', t('核心', 'Core')), ('total', t('含传输', 'With I/O'))]:
            ticks = [j[k][metric] for k in ('cpu', 'gpu', 'npu')]
            lines.append([label, title, *(f'{v:,}' for v in ticks),
                          f'{ticks[0]/ticks[2]:,.2f}×', f'{ticks[1]/ticks[2]:,.2f}×'])
    timing = table([t('任务', 'Workload'), t('范围', 'Window'), 'B32', 'G7', 'N75 R16',
                    'B32 / N75', 'G7 / N75'], lines, [0, 6])
    hardware = table(
        [t('模块', 'Block'), 'LC', 'LUT', 'FF', 'DSP48', 'RAMB36',
         t('矩阵 / DSP', 'GEMM / DSP'), t('推理 / DSP', 'Batch / DSP')],
        [[name, *(f'{int(row[k]):,}' for k in ['estimated_lc', 'lut1_to_6', 'ff', 'dsp48', 'ramb36']),
          *(f'{float(row[k]):.3f}' if row[k] else '—'
            for k in ['gemm128_mac_per_clock_dsp', 'digits2000_mac_per_clock_dsp'])]
         for name, row in zip(NAMES, DEVICES)], [4])
    sizes = []
    for i in range(2, 6):
        unit = DEVICES[i]
        speed = []
        for name in ('matrix', '2000'):
            r = next(q for q in SCALE if q['task'] == name and not int(q['reuse'])
                     and 'N75 R' + q['rows'] == NAMES[i])
            speed.extend([f'{int(r["cycles"]):,}', f'{float(r["useful_fraction"]):.2%}'])
        sizes.append([NAMES[i], *speed, f'{float(unit["gemm128_mac_per_clock_klc"]):.2f}',
                      f'{float(unit["digits2000_mac_per_clock_klc"]):.2f}'])
    scaling = table([t('阵列', 'Array'), t('矩阵周期', 'GEMM clocks'), t('有效率', 'Useful'),
                     t('推理周期', 'Batch clocks'), t('有效率', 'Useful'),
                     t('矩阵 / kLC', 'GEMM / kLC'), t('推理 / kLC', 'Batch / kLC')], sizes, [2])
    return f"""
<article lang="{'zh-CN' if zh else 'en'}">
<header>
<small>BITFOX 8 &nbsp; / &nbsp; V{V} &nbsp; · &nbsp; INT8</small>
<h1>{t('同一份数据，三种处理器', 'One workload, three processors')}</h1>
<p>{t('用同一个矩阵和同一批图像，比较 B32 处理器、G7 通用计算 GPU 与 N75 神经网络处理器。',
      'B32 CPU, G7 programmable GPU and N75 neural processor run identical matrices and image data.')}</p>
<div class="metrics">
<div><b>{matrix['gpu']['cycles']/matrix['npu']['cycles']:.2f}×</b>{t('矩阵核心加速', 'Matrix core speedup')}</div>
<div><b>{full['gpu']['cycles']/full['npu']['cycles']:.2f}×</b>{t('批量推理核心加速', 'Batch core speedup')}</div>
<div><b>{full['gpu']['total']/full['npu']['total']:.2f}×</b>{t('批量推理含传输加速', 'Batch speedup with I/O')}</div>
</div>
<p class="base">{t('均为 N75 R16 相对 G7 的周期比，假设同频。数据来自 RTL 仿真与 XC7 综合，尚无实板时序和功耗结果。',
'Ratios compare R16 against G7 at equal clock rates. RTL simulation and XC7 synthesis only. Board timing and power remain unmeasured.')}</p>
</header>
<section>
<h2>01　{t('得到相同结果要多久', 'Clocks to the same result')}</h2>
<p>{t('矩阵为 128 × 128 × 128 有符号 INT8，16,384 个 INT32 结果逐项一致。数字识别使用 64 → 24 → 10 网络。三者的 48,000 个隐藏值、20,000 个分数和 2,000 个分类编号一致，答对 1,984 张合成图片。',
'All 16,384 INT32 results of the signed 128³ product agree. The 64 → 24 → 10 classifier gives identical 48,000 hidden activations, 20,000 scores and 2,000 decisions, with 1,984 correct synthetic images.')}</p>
{timing}
<p class="note">{t('G7 逐任务实测 1 至 4 组并发后取最优。核心时间含内部访存和首次装权重，含传输另计主机上传、启动、轮询和读回。冷启动还需加入程序或描述符装载。单张只用到 R16 峰值的 1.93%。',
'G7 uses the fastest of one to four waves per task. Core clocks include internal traffic and initial weights. I/O adds upload, control and download. Cold setup adds code or descriptor loading. One image uses just 1.93% of R16 peak.')}</p>
</section>
<section>
<h2>02　{t('提前读回能省多少时间', 'Reading completed rows early')}</h2>
<p>{t('A 等全部计算完成再读。B 只改变 N75 的主机调度，已写完的输出可提早读。输入和输出的字节数不变，两个图各自使用同一线性刻度。',
'A waits for completion. B drains committed N75 output during execution. Each chart uses one linear scale. Both schedules transfer the same number of bytes.')}</p>
<div class="key"><i class="in"></i>{t('输入','Input')}<i class="core"></i>{t('执行','Run')}<i class="out"></i>{t('读回','Readback')}<i class="mix"></i>{t('执行与读回合计','Run and readback')}</div>
<h3>128³　−{1-matrix['stream']['total']/matrix['npu']['total']:.1%}</h3>{bars(matrix)}
<h3>{t('2,000 张图像','2,000 images')}　−{1-full['stream']['total']/full['npu']['total']:.1%}</h3>{bars(full)}
<p class="note">{t('AXI4 与 N75 争用存储体，推理核心用时由 3,836 增至 6,500 拍。但 96,000 字节中有 94,080 字节在确认完成前就已读回。仿真逐条检查所有读请求都晚于对应写入。',
'Contention raises inference core time from 3,836 to 6,500 clocks. The host drains 94,080 of 96,000 bytes before observing completion. The pin test checks every read request against previous writes.')}</p>
</section>
<section class="next">
<h2>03　{t('同样一拍，付出多少硬件', 'Hardware cost per clock')}</h2>
<p>{t('按 XC7 系列独立综合。LC 为估算逻辑单元，LUT 为 LUT1 至 LUT6，FF 为触发器。右两列为每拍每个 DSP 的有效乘加数。',
'Independent XC7 mappings. LC estimates logic cells, LUT sums LUT1 through LUT6 and FF counts flip-flops. The last columns show useful MACs per clock per mapped DSP.')}</p>
{hardware}
<p class="note">{t('单核数据不含共享内存。G7 包含浮点和混合精度电路。最后一行已包含 B32、G7、N75 R16、DMA、存储器与控制器，未计显示和光栅化模块。各行不能相加估算整机。',
'Individual modules exclude shared memory. G7 includes floating-point hardware. The last row already includes B32, G7, R16, DMA, memory and controllers. It excludes display and raster blocks. Do not sum rows.')}</p>
</section>
<section>
<h2>04　{t('为什么默认选择 16 行', 'Why the default is 16 rows')}</h2>
{scaling}
<p>{t('有效率等于实际需要的乘加次数除以周期与阵列峰值的乘积，扣除填充。最后两列按每千个估算逻辑单元计算每拍有效乘加数。R16 在两个任务上均领先。R4 每个 DSP 的效率最高。R32 的矩阵已达到 4 个存储体的 1,536 拍读写下限。',
'Useful utilization excludes padding. The last columns count useful MACs per clock per thousand estimated logic cells. R16 leads on both. R4 leads per DSP. R32 reaches the 1,536-clock memory floor for the matrix.')}</p>
<p class="note">{t('R16 每拍最多完成 16 × 8 × 8 次乘加，两个有符号乘法共享一个 DSP。双缓冲和交错权重存储体支持数据复用。INT8 任务可融合偏置、量化与激活。宿主机处理卷积窗口排布。',
'R16 issues 16 × 8 × 8 MACs per clock with two signed products per DSP. Double buffers and interleaved weight banks support reuse. INT8 jobs fuse bias, quantization and activation. Convolution window layout runs on the host.')}</p>
</section>
<footer>
<a href="{LAB}">{t('打开实验台','Open the lab')} ↗</a>
<a href="{LAB}&amp;tab=io">{t('总线追踪','Bus trace')} ↗</a>
<a href="{REPO}guides/n75.md">{t('协议与复现','Protocol and tests')} ↗</a>
<a href="{REPO}reports/n75.csv">{t('周期表','Clock data')} ↗</a>
<a href="{REPO}reports/xc7-npu.txt">{t('综合报告','Synthesis')} ↗</a>
</footer>
</article>"""


STYLE = """
*{box-sizing:border-box}
body{margin:0;background:#edf2f5;color:#122a39;font:15px/1.65 system-ui,"Microsoft YaHei UI",sans-serif;--mono:Consolas,monospace}
body>input{position:absolute;left:-200vw}
#zh:checked~[lang=en],#en:checked~[lang=zh-CN]{display:none}
nav,article{max-width:1040px;margin:auto}
nav{display:flex;gap:4px;align-items:center;justify-content:flex-end;padding:15px 0}
nav b{margin-right:auto;letter-spacing:.13em;font:700 14px var(--mono)}
label{cursor:pointer;padding:4px 13px;font-size:14px;border-radius:6px}
#zh:checked~nav [for=zh],#en:checked~nav [for=en]{background:#133342;color:white}
#zh:focus-visible~nav [for=zh],#en:focus-visible~nav [for=en]{outline:2px solid #00a794}
article{overflow:hidden;background:white;border-radius:17px;box-shadow:0 12px 50px #172c4012;margin-bottom:40px}
header,section,footer{padding:26px 4%}
header{color:#f6fbff;background:#102934}
small,.metrics b{color:#74f3c9;letter-spacing:.08em;font-weight:700}
h1,h2,h3,p{margin:0}
h1{font-size:clamp(25px,3.55vw,42px);margin:10px 0;line-height:1.2}
h2{font-size:clamp(19px,2.2vw,24px);line-height:1.35}
h3{font-size:15px;margin:15px 0 3px}
p{margin:11px 0}
p:last-child{margin-bottom:0}
.base,.note{font-size:13px;line-height:1.7}
.base{color:#bed2da}
.note{color:#536a77}
.metrics{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin:19px 0}
.metrics div{display:grid;gap:4px;font-size:14px;border-left:1px solid #40626c;padding-left:16px;align-content:start}
.metrics b{font:700 clamp(19px,3.4vw,36px) var(--mono);letter-spacing:-.03em}
section,footer{border-bottom:1px solid #d4dee3}
.scroll{overflow-x:auto;margin:15px 0 10px}
table{width:100%;border-collapse:collapse;font:14px var(--mono);white-space:nowrap;font-variant-numeric:tabular-nums}
th,td{text-align:right;padding:10px 11px;border-bottom:1px solid #e2e9ed}
th{font:600 13px system-ui;color:#4b6270;background:#eff4f6}
th:first-child,td:first-child{text-align:left;font-weight:650}
.focus{background:#e8faf3;color:#086349;font-weight:750}
.bar{display:grid;grid-template-columns:14px 1fr 66px;gap:9px;margin:6px 0;align-items:center;font:14px var(--mono)}
.bar div{display:flex;overflow:hidden;background:#f1f5f7;border-radius:5px}
.bar span{padding:5px 0;text-align:center;color:white;white-space:nowrap}
.bar strong{text-align:right}
.key{display:flex;flex-wrap:wrap;align-items:center;gap:5px;font-size:13px}
.key i{width:10px;height:10px;border-radius:2px;margin-left:12px}
.key i:first-child{margin-left:0}
.in{background:#5563a5}.core{background:#00705c}.out{background:#276799}.mix{background:#116573}
footer{display:flex;flex-wrap:wrap;gap:22px;background:#f6f9fa}
a{color:#076a59;font-weight:600;text-underline-offset:4px}
@media(max-width:1070px){body{padding:0 12px}}
@media(max-width:650px){body{font-size:14px;padding:0 6px}.metrics{gap:7px}
.metrics div{font-size:12px;padding-left:5px}.key i{margin-left:3px}nav b{font-size:12px}
section,header,footer{padding:20px 13px}.bar{grid-template-columns:9px 1fr 47px;font-size:11px;gap:5px}
th,td{padding:8px}.bar span{font-size:10px}table{font-size:13px}footer{gap:14px}}
@page{size:A4;margin:12mm}
@media print{
 body{background:white;padding:0;print-color-adjust:exact;-webkit-print-color-adjust:exact;font-size:11px}
 nav{display:none}article{box-shadow:none;border-radius:0;margin:0}
 header,section,footer{padding:12px}header{padding:18px}
 .metrics{margin:9px 0}.metrics b{font-size:24px}.metrics div{font-size:12px}
 .next{break-before:page}h1{font-size:26px}h2{font-size:17px}
 th,td,th:first-child{font-size:11px;padding:6px}
 p,.scroll{margin:7px 0}.note,.base,.bar,.key{font-size:11px}
 .bar span{font-size:11px;padding:3px}h3{font-size:12px;margin:8px 0 2px}
}
"""


if __name__ == '__main__':
    check()
    html = f"""<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Bitfox 8 · V{V} · N75 / CPU, GPU and NPU</title><style>{STYLE}</style>
</head><body>
<input type="radio" name="language" id="zh" checked><input type="radio" name="language" id="en">
<nav><b>BITFOX 8　/　N75</b><label for="zh">简体中文</label><label for="en">English</label></nav>
{make(True)}
{make(False)}
</body></html>
"""
    target = GEN / ('Bitfox8-V' + V.rsplit('.', 1)[0] + '-report.html')
    target.write_bytes(html.encode('utf8'))
    print('PASS', target.name, len(TIMES), 'timings,', len(DEVICES), 'mappings,', len(SCALE), 'RTL samples')
