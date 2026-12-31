"""Offline and deployed N75 workbench regression, with real worker runs."""
from pathlib import Path
import base64
import csv
import io
import json
import struct
import sys
from playwright.sync_api import sync_playwright

target = sys.argv[1] if len(sys.argv) > 1 else 'generated/Bitfox8-V8.1.html'
local = not target.startswith('https://')
url = Path(target).resolve().as_uri() if local else target
ref = json.loads(Path('generated/n75.json').read_text(encoding='utf8'))
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', headless=True, args=['--mute-audio'])
    page = browser.new_page(viewport={'width': 1440, 'height': 900}, offline=local)
    page.set_default_timeout(30000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))

    def ready(custom=False):
        if custom:
            page.wait_for_function("""!document.querySelector('#n75CustomData').hidden ||
                document.querySelector('#n75CustomStatus').classList.contains('nerror')""", timeout=120000)
            status = page.inner_text('#n75CustomStatus')
        else:
            page.wait_for_function("""(!document.querySelector('#n75Export').disabled &&
                !document.querySelector('#n75Run').textContent.includes('停止')) ||
                document.querySelector('#n75Status').classList.contains('nerror')""", timeout=120000)
            status = page.inner_text('#n75Status')
        assert '通过' in status and not errors, (status, errors)

    def fits():
        assert page.evaluate("""() => {
            const d=document.querySelector('#n75Lab');
            return d.scrollWidth <= d.clientWidth + 1 && document.body.scrollWidth <= innerWidth+1;
        }"""), page.viewport_size

    def get(ext, field='#n75Export'):
        with page.expect_download() as download:
            page.select_option(field, ext)
        return Path(download.value.path()).read_bytes()

    def pick(case):
        page.click(f'[data-ncase="{case}"]')
        ready()

    def verify(name):
        data = json.loads(get('json'))
        assert data['task'] == name
        for device in ('cpu', 'gpu', 'npu', 'warm'):
            s = data['job'][device]
            gold = ref['jobs'][name][device]
            for key in ('input', 'run', 'output', 'cycles', 'cold', 'total'):
                assert s[key] == gold[key], (name, device, key, s[key])
        assert data['live']['gpu'] and data['live']['npu']

    page.goto(url + ('&' if '?' in url else '?') + 'lab=npu', timeout=120000)
    ready()
    assert '1,984' in page.inner_text('#n75Match')
    assert '7.86' in page.inner_text('#n75GPUgain')
    assert 'B32 已测记录' in page.inner_text('#n75Origin')
    assert '90.4%' == page.inner_text('#n75Useful')
    verify('2000')
    fits()
    page.screenshot(path='generated/n75-digits.png')
    with page.context.expect_page() as opened:
        page.click('#n75Batches')
    viewer = opened.value
    viewer.wait_for_selector('#plot circle')
    assert viewer.inner_text('#choice') == '97'
    assert viewer.locator('#samples').text_content().strip().encode() + b'\n' == Path('reports/n75-batch.csv').read_bytes()
    if local:
        assert viewer.url.startswith('blob:')
    viewer.close()
    assert len(get('hidden')) == 48000 and len(get('output')) == 96000
    assert len(get('input')) == 130048
    trace = list(csv.DictReader(io.StringIO(get('trace').decode())))
    assert len(trace) == 3836 and trace[-1]['done'] == '1'
    assert sum(int(row['issue']) for row in trace) == 3750
    assert sum(int(row['quant']) for row in trace) == 1500
    page.click('#n75Wrong')
    assert '错例' in page.inner_text('#n75Truth')
    assert int(page.input_value('#n75Idx')) > 1
    page.click('#n75Next')
    page.fill('#n75Idx', '2000')
    page.press('#n75Idx', 'Enter')
    page.locator('#n75Idx').blur()
    assert page.is_disabled('#n75Next')
    page.click('[data-ntime="total"]')
    assert '18,104' in page.inner_text('#n75Bars')
    page.click('[data-ntime="cold"]')
    assert '18,131' in page.inner_text('#n75Bars')
    page.click('[data-ntime="cycles"]')
    page.click('#n75Forward')
    t = int(page.input_value('#n75Seek'))
    page.click('#n75Back')
    assert int(page.input_value('#n75Seek')) == t - 1
    page.click('#n75Play')
    page.wait_for_function("t=>Number(document.querySelector('#n75Seek').value)>t", arg=t)
    page.click('#n75Play')
    page.click('#n75CPU')
    assert '停止' in page.inner_text('#n75Run')
    page.click('#n75Run')
    assert '停止' in page.inner_text('#n75Status')
    pick('matrix')
    verify('matrix')
    assert '-8,124' in page.inner_text('#n75Cell')
    assert len(get('csv').splitlines()) == 5
    page.screenshot(path='generated/n75-matrix.png')
    page.click('[data-npage="vision"]')

    def vision_ready(count, clocks):
        page.wait_for_function("""!document.querySelector('#n75VSave').disabled ||
            document.querySelector('#n75VStatus').classList.contains('nerror')""", timeout=120000)
        status = page.inner_text('#n75VStatus')
        assert '通过' in status and f'{count:,}' in status and not errors, (status, errors)
        assert '一致' in page.inner_text('#n75VSum')
        assert f'{clocks:,}' in page.inner_text('#n75VStats')
        assert page.locator('#n75VChannels button').count() == 8
        with page.expect_download() as export:
            page.click('#n75VSave')
        buf = Path(export.value.path()).read_bytes()
        assert len(buf) == count * 4
        return buf

    first = vision_ready(38400, 13389)
    assert '800 × 60 × 48' in page.inner_text('#n75VLayout')
    assert '398' in page.inner_text('#n75VSource')
    page.mouse.move(46, 90)
    page.screenshot(path='generated/n75-vision.png')
    page.click('[data-nspatial="single"]')
    assert first == vision_ready(38400, 40099)
    page.locator('#n75VMap').click(position={'x': 1, 'y': 1})
    assert 'INT32' in page.inner_text('#n75VResult') and '一致' in page.inner_text('#n75VSum')
    page.press('#n75VMap', 'ArrowRight')
    assert page.inner_text('#n75VPixel').startswith('X 1 ')
    page.click('[data-nfilter="6"]')
    assert page.is_disabled('#n75VEdit')
    page.click('[data-nfilter="3"]')
    page.click('[data-nshade="abs"]')
    assert '绝对值' in page.inner_text('#n75VRange')
    page.click('#n75VEdit')
    copied = struct.unpack('<38400i', vision_ready(38400, 40099))
    assert copied[7::8] == copied[3::8]
    coeffs = page.locator('#n75VWeights input')
    coeffs.first.fill('64')
    assert not page.locator('#n75VKernel').evaluate('e=>e.checkValidity()')
    for index in range(9):
        coeffs.nth(index).fill('0')
    page.click('#n75VKernel button')
    zero = struct.unpack('<38400i', vision_ready(38400, 40099))
    assert not any(zero[7::8])
    assert zero[3::8] == copied[3::8]
    page.click('[data-nspatial="auto"]')
    assert struct.unpack('<38400i', vision_ready(38400, 13389)) == zero
    page.select_option('#n75VFrame', '12')
    assert struct.unpack('<38400i', vision_ready(38400, 13389))[0::8] != zero[0::8]
    page.click('[data-nres="128"]')
    large = vision_ready(98304, 32997)
    assert '768 × 108 × 128' in page.inner_text('#n75VLayout')
    assert not any(struct.unpack('<98304i', large)[7::8])
    for width in [1366, 1031, 950, 816, 814, 691, 690, 375, 320]:
        page.set_viewport_size({'width': width, 'height': 820})
        fits()
    page.set_viewport_size({'width': 1440, 'height': 900})
    page.click('[data-npage="io"]')

    def check_io(name):
        page.wait_for_function("""!document.querySelector('#n75IoCSV').disabled ||
            document.querySelector('#n75IoStatus').classList.contains('nerror')""", timeout=120000)
        assert '通过' in page.inner_text('#n75IoStatus'), page.inner_text('#n75IoStatus')
        job = ref['jobs'][name]
        flow = job['stream']
        assert f"{flow['total']:,}" in page.inner_text('#n75IoBars')
        assert f"{job['npu']['total']:,}" in page.inner_text('#n75IoBars')
        assert f"{flow['earlyBytes']:,}" in page.inner_text('#n75IoWhy')
        with page.expect_download() as export:
            page.click('#n75IoCSV')
        data = Path(export.value.path()).read_text(encoding='utf8')
        rows = list(csv.DictReader(io.StringIO(data)))
        assert len(rows) == flow['combined']
        assert all(i == int(r['clock']) for i, r in enumerate(rows))
        assert sum(int(r['npu_write_bytes']) for r in rows) == flow['writes'] * 16
        assert sum(int(r['axi_read_bytes']) for r in rows) == flow['writes'] * 16
        assert any(int(r['npu_write_bytes']) and int(r['axi_read_bytes']) for r in rows)
        index = int(page.input_value('#n75IoSeek'))
        page.click('#n75IoNext')
        assert int(page.input_value('#n75IoSeek')) == index + 1
        page.click('#n75IoPrev')
        assert int(page.input_value('#n75IoSeek')) == index
        fits()

    check_io('matrix')
    page.click('[data-nio="2000"]')
    check_io('2000')
    page.mouse.move(49, 90)
    page.screenshot(path='generated/n75-io.png')
    for width in [1366, 1031, 950, 816, 737, 691, 690, 412, 360, 320]:
        page.set_viewport_size({'width': width, 'height': 820})
        fits()
    page.set_viewport_size({'width': 1440, 'height': 900})
    page.click('[data-npage="waves"]')
    waves = json.loads(Path('reports/n75-waves.json').read_text(encoding='utf8'))
    assert page.locator('#n75WaveBands canvas').count() == 4
    assert '98.7%' in page.inner_text('#n75WaveStats') and '+7.2%' in page.inner_text('#n75WaveStats')
    page.mouse.move(44, 56)
    page.screenshot(path='generated/n75-waves.png')
    page.click('#n75WaveJump')
    assert page.locator('[data-nzoom="128"]').get_attribute('aria-pressed') == 'true'
    assert '等待操作数' in page.inner_text('#n75WaveBands') or '写回背压' in page.inner_text('#n75WaveBands')
    t = int(page.input_value('#n75WaveSeek'))
    page.click('#n75WavePrev')
    assert int(page.input_value('#n75WaveSeek')) == t - 1
    page.click('#n75WaveNext')
    assert int(page.input_value('#n75WaveSeek')) == t
    page.click('[data-nzoom="32"]')
    page.locator('#n75WaveBands canvas').last.click()
    assert abs(int(page.input_value('#n75WaveSeek')) - t) <= 1
    page.press('#n75WaveSeek', 'End')
    assert page.inner_text('#n75WaveBands').count('已完成') == 3
    page.click('[data-nzoom="0"]')
    signals = 0
    for task in ['2000', 'matrix']:
        page.click(f'[data-nwave="{task}"]')
        for reuse in ['0', '1']:
            page.click(f'[data-nreuse="{reuse}"]')
            if task == 'matrix':
                assert '100.0%' in page.inner_text('#n75WaveStats')
            with page.expect_download() as export:
                page.click('#n75WaveCSV')
            with Path(export.value.path()).open(encoding='utf8') as f:
                entries = csv.reader(f)
                assert next(entries)[-1] == 'tile'
                for rows in ['4', '8', '16', '32']:
                    raw = base64.b64decode(waves['-'.join((task, reuse, rows))])
                    for i, value in enumerate(raw):
                        item = next(entries)
                        assert item[:4] == [rows, task, reuse, str(i)]
                        assert sum(int(v) << j for j, v in enumerate(item[4:])) == value
                    signals += len(raw)
                assert next(entries, None) is None
    assert signals == 91748
    for width in [1280, 1031, 944, 816, 815, 691, 690, 397, 390, 320]:
        page.set_viewport_size({'width': width, 'height': 820})
        fits()
    page.set_viewport_size({'width': 1440, 'height': 900})
    page.click('#n75WaveArea')
    assert '1,536' in page.inner_text('#n75Scaling')
    page.click('#n75ToWaves')
    assert '100.0%' in page.inner_text('#n75WaveStats')
    page.click('[data-npage="compare"]')
    page.click('#n75Explain')
    assert page.locator('#n75Table tbody tr').count() == 7
    page.locator('#n75Scaling button').last.click()
    assert '1,536' in page.inner_text('#n75Floor')
    page.click('[data-nscale="2000"]')
    assert '3,578' in page.inner_text('#n75Floor')
    page.screenshot(path='generated/n75-area.png')
    page.click('[data-npage="custom"]')
    ready(True)
    assert 'npu_shape(37, 93, 24, 10)' in page.inner_text('#n75Code')
    assert b'npu_launch' in get('fox2', '#n75Save')
    code = get('bfx2', '#n75Save')
    assert code[:4] == b'BFX2' and len(code) == 12 + 4 * struct.unpack_from('<H', code, 4)[0]
    assert len(get('input', '#n75Save')) == 8640
    page.screenshot(path='generated/n75-custom.png')
    page.fill('input[name=m]', '4096')
    page.click('#n75Form button')
    page.wait_for_selector('#n75CustomStatus.nerror')
    assert page.is_disabled('#n75Save')
    page.fill('input[name=m]', '17')
    page.fill('input[name=h]', '0')
    page.click('#n75Form button')
    ready(True)
    assert 'npu_shape(17, 93, 0, 10)' in page.inner_text('#n75Code')
    page.click('[data-npage="compare"]')
    pick('10')
    verify('10')
    assert 'B32 本次实跑' in page.inner_text('#n75Origin')
    pick('1')
    verify('1')
    pick('draw')
    page.click('#n75Clear')
    page.click('#n75Infer')
    ready()
    assert page.inner_text('#n75Prediction') == '空'
    page.locator('#n75Image').click(position={'x': 53, 'y': 42})
    page.click('#n75Infer')
    ready()
    assert page.inner_text('#n75Prediction') in list('0123456789')
    for width in [1366, 1172, 1031, 940, 768, 590, 390, 320]:
        page.set_viewport_size({'width': width, 'height': 820})
        fits()
    page.click('[data-npage="area"]')
    fits()
    page.click('[data-npage="custom"]')
    fits()
    page.click('#n75Close')
    for width in [1440, 1366, 1280, 1050, 960, 800, 690, 591, 590, 390, 320]:
        page.set_viewport_size({'width': width, 'height': 768})
        assert page.evaluate("""() => {
            const h=document.querySelector('header'),a=[...h.children].filter(n=>n.offsetWidth)
                .map(n=>n.getBoundingClientRect());
            return h.scrollWidth<=h.clientWidth+1 && !a.some((n,i)=>a.slice(i+1).some(o=>
                Math.min(n.right,o.right)>Math.max(n.left,o.left)+1 &&
                Math.min(n.bottom,o.bottom)>Math.max(n.top,o.top)+1));
        }"""), width
    page.click('#openN75')
    assert page.is_visible('#n75Lab')
    page.keyboard.press('Escape')
    assert page.is_hidden('#n75Lab') and not errors, errors
    browser.close()
print('PASS N75 UI, 4 workloads, 150 batch sizes, race frames, custom filters, spatial tiles, 91748 waveform clocks, timing boundaries, trace, overlapped readback, wrong samples, drawing, scale, Fox host, files and mobile')
