"""Exercise the same V6.9 workbench from a local file or GitHub Pages."""
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

target = sys.argv[1] if len(sys.argv) > 1 else 'generated/Bitfox8-V6.9.html'
offline = not target.startswith('https://')
url = Path(target).resolve().as_uri() if offline else target
templates = json.loads(Path('experiments/digits/model.json').read_bytes())['examples']
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', headless=True, args=['--mute-audio'])
    pg = browser.new_page(viewport={'width': 1360, 'height': 920}, offline=offline, has_touch=True)
    pg.set_default_timeout(20000)
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    wait, ev = pg.wait_for_function, pg.evaluate

    def go(name, extra=''):
        pg.goto(url + ('&' if '?' in url else '?') + 'lab=fox2&example=' + name + extra, timeout=90000)
        wait('$("#fox2Lab").open')
        assert pg.inner_text('.version') == 'V6.9'

    def loc(name):
        return pg.locator('#x' + name)

    def text(name):
        return loc(name).text_content()

    def click(name):
        loc(name).click()

    def tab(name):
        pg.locator('[data-x-tab=' + name + ']').click()

    def labels(name):
        return loc(name).locator('b').all_text_contents()

    def state(label='已停机'):
        wait('s=>$("#xState").textContent===s', arg=label)

    def save(name):
        with pg.expect_download() as result:
            click(name)
        return result.value.path().read_bytes()

    def upload(name, data):
        loc('Upload').set_input_files({'name': name, 'mimeType': 'application/octet-stream', 'buffer': data})
        wait('$("#xNote").textContent.includes("已装入")')
        state('已暂停')

    def snap(name):
        pg.mouse.move(2, 2)
        pg.screenshot(path='generated/runtime-' + name + '.png', animations='disabled')

    def resize(w):
        pg.set_viewport_size({'width': w, 'height': 800 if w <= 880 else 920})
        pg.wait_for_timeout(50)

    def layout():
        items = ev("""()=>Array.from(document.querySelectorAll(
          '#fox2Lab,.xShell,.xHead,.xTools,.xChoose,.xTransport,.xTabs,.xPane,.xLine,.xSourceFoot,#xRuntime,#xTasks,#xDigits,#xLogits,#xSeek,.xPen,#xExamples,.xMetrics'))
          .filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1)
          .map(e=>[e.id||e.className,e.scrollWidth,e.clientWidth])""")
        assert not items, (pg.viewport_size, items)

    go('heap', '&phase=5')
    state('已暂停')
    assert labels('HeapStats') == ['640', '384', '256']
    assert '320 B' in text('HeapHeadline') and '失败' in text('HeapHeadline')
    assert text('Block').count(' 22') == 64
    assert labels('RTStats')[0] == '2,726'
    snap('heap')
    click('Next')
    assert labels('HeapStats') == ['512', '512', '384']
    click('Frame')
    tag = text('BlockTitle')
    assert tag.startswith('#2') and text('Block').count(' 11') == 64
    click('Next')
    assert '旧句柄' in text('HeapHeadline') and text('BlockTitle') == tag
    loc('Blocks').locator('button').first.click()
    click('BlockGo')
    assert loc('Address').input_value() == '0x0020'
    assert '11111111' in text('Words')
    tab('live')
    click('Prev')
    assert text('MomentLabel') == '7 / 10'
    loc('Moment').press('End')
    assert labels('HeapStats') == ['0', '1,024', '1,024']
    click('Frame')
    state()
    assert labels('RTStats')[0] == '6,070'
    for w in (980, 890, 880, 390, 320):
        resize(w)
        layout()
    print('PASS 10 heap steps, failure and recovery, stale write, byte inspector, SRAM jump and replay', flush=True)

    resize(1360)
    go('buffers', '&phase=4')
    state('已暂停')
    assert labels('HeapStats') == ['6,144', '2,048', '2,048']
    assert '43,219' in text('BufferNote') and text('BufferValue') == '43,890'
    assert labels('RTStats')[:2] == ['60,555', '8,192']
    snap('buffers')
    loc('BufHeat').press('ArrowLeft')
    assert text('BufferValue') == '69,118' and text('BufferTitle') == 'C[31][31]'
    csv = save('BufferCsv')
    assert len(csv.splitlines()) == 32 and len(csv.splitlines()[0].split(b',')) == 32
    assert csv.strip().endswith(b',69118')
    loc('Blocks').locator('button').first.click()
    assert loc('BackHeat').is_visible()
    click('BackHeat')
    assert loc('BufHeat').is_visible()
    click('Next')
    assert labels('HeapStats')[0] == '4,096' and save('BufferCsv') == csv
    assert save('Binary') == Path('generated/fox2-buffers.bfx2').read_bytes()
    for w in (1360, 980, 880, 590, 360, 320):
        resize(w)
        layout()
    resize(1360)
    click('Frame')
    click('Frame')
    state()
    assert labels('CostKeys') == ['2,760', '14,442', '43,219', '611']
    assert labels('RTStats')[0] == '61,032'
    snap('cost')
    click('CostCompare')
    assert '43,219' in labels('Bars') and len(labels('Bars')) == 8
    click('Verify')
    wait('$("#xVerified").textContent.includes("复测通过")')
    assert '动态版 43,219' in text('Verified')
    snap('compare')
    tab('live')
    click('Dot')
    state('断点')
    assert loc('Module').input_value() == 'lib/tensor.fox2'
    assert 'dot8(' in loc('Editor').input_value() and loc('Editor').evaluate('t=>t.readOnly')
    assert 'DOT8' in text('Current') and 'lib/tensor.fox2' in text('Current')
    assert ' × ' in text('Lanes') and text('Lanes').endswith('20,863')
    snap('library')
    pc = text('Current').split()[0]
    tab('memory')
    mapping = json.loads(save('Map'))
    tab('debug')
    row = mapping['listing'][int(pc, 16)//4]
    assert 'dot8(' in loc('Editor').input_value().splitlines()[row['fileLine']-1]
    assert save('Save') == Path('site/buffers.fox2').read_bytes()
    click('Step')
    assert text('Current').split()[0] != pc
    assert '20,863' in labels('Registers')
    click('Src')
    assert not loc('Editor').evaluate('t=>t.readOnly')
    click('Lib')
    loc('Module').select_option('lib/memory.fox2')
    assert 'HEAP_BYTES = 8192' in loc('Editor').input_value()
    loc('Editor').evaluate("""e=>{const p=e.value.indexOf('if (!length || length > HEAP_BYTES)');
                               if(p<0)throw Error('Missing alloc'); e.setSelectionRange(p,p)}""")
    loc('Editor').press('F9')
    click('Build')
    state('断点')
    assert 'lib/memory.fox2' in text('Current') and 'alloc' in text('Current')
    print('PASS 1,024 dynamic results, CSV, binary, source attribution, library breakpoints, load and DOT8 step', flush=True)

    go('signal', '&phase=110')
    state('已暂停')
    assert text('Tick') == 'tick 110' and '55 / 64' in text('Samples')
    assert '休眠 2' in text('Tasks') and '55 次调用' in text('Tasks')
    snap('signal')
    assert 'task_filter' in text('Tasks')
    click('Play')
    state()
    assert '3 / 3 完成' in text('TaskTitle') and '18,547' in text('Samples')
    assert labels('RTStats')[0] == '62,057' and '0 B 存活' in text('RTFoot')
    loc('Moment').press('Home')
    assert text('Tick') == 'tick 1' and '1 / 64' in text('Samples')
    data = save('Binary')
    upload('renamed.bfx2', data)
    click('Frame')
    assert text('Tick') == 'tick 1'
    assert not loc('Lib').is_visible()
    print('PASS three cooperative tasks, Q15 samples, scheduler replay and recovered cartridge layout', flush=True)

    go('digits')
    state()
    assert text('Digit') == '7'
    assert labels('RTStats') == ['3,608', '444', '11,669']
    snap('digits')
    for k in range(10):
        loc('Examples').locator('button').nth(k).click()
        state()
        assert text('Digit') == str(k)
        assert text('Logits .xBest b') == str(k)
        assert save('KeyFile') == bytes([32] + templates[k])
    loc('Mode').select_option('scalar')
    state()
    assert labels('RTStats')[1] == '0'
    loc('Mode').select_option('fast')
    state()
    box = loc('Pad').bounding_box()
    mouse = pg.mouse

    def pt(x, y):
        return box['x'] + x*box['width']/8, box['y'] + y*box['height']/8

    # Draw a new 7. A pointer-down on a template starts a clean sheet.
    mouse.move(*pt(1.2, 1.2))
    mouse.down()
    mouse.move(*pt(6.4, 1.2), steps=11)
    mouse.move(*pt(3, 6.8), steps=11)
    mouse.up()
    assert text('Digit') == '—'
    freehand = save('KeyFile')
    assert freehand[0] == 32 and len(freehand) == 65 and list(freehand[1:]) not in templates
    click('Predict')
    state()
    assert text('Digit') == '7' and '64 / 64' in text('RTSub')
    snap('ink')
    click('PadClear')
    click('Predict')
    state()
    assert text('Digit') == '—' and text('Received') == '空白输入'
    click('PadUndo')
    assert save('KeyFile') == freehand
    upload('reader.bfx2', Path('generated/fox2-digits.bfx2').read_bytes())
    click('Play')
    state()
    assert text('Digit') == '7'
    print('PASS 10 KEY streams, original freehand 7, empty input, undo, assembly import and inference modes', flush=True)
    go('digits', '&sample=3')
    state()
    assert text('Digit') == '3'
    for w in (1360, 1080, 900, 880, 660, 590, 420, 390, 360, 320):
        resize(w)
        layout()
        if w == 360:
            snap('phone')
    loc('PadClear').tap()
    loc('Pad').tap(position={'x': 29, 'y': 20})
    tap = save('KeyFile')
    assert 1 <= sum(bool(n) for n in tap[1:]) <= 8
    loc('Pad').press('ArrowRight')
    loc('Pad').press('Space')
    assert 63 in save('KeyFile')[1:]
    click('RTLib')
    assert loc('Editor').is_visible() and loc('Editor').evaluate('e=>e.readOnly')
    layout()
    click('Src')
    assert 'u32 classify' in loc('Editor').input_value()
    print('PASS 320..1360 px, touch, keyboard, mobile source and read-only library', flush=True)
    resize(1360)
    submit = 'use memory(32);\nu32 h;\nvoid main(){h=alloc(11); show();free(h);}'
    upload('custom.fox2', submit.encode())
    click('Frame')
    assert labels('HeapStats') == ['16', '16', '16']
    assert not loc('Seek').is_visible()
    click('Frame')
    state()
    assert labels('HeapStats') == ['0', '32', '32']
    loc('Editor').fill('use memory(31); void main(){}')
    click('Build')
    assert '容量' in text('Note')
    loc('Editor').fill('use math; i32 result; void main(){ result=q15_mul(16384,8192); }')
    click('Build')
    state()
    assert '4,096' in text('Result') and not loc('Runtime').is_visible()
    assert not errors, errors
    browser.close()
    print('PASS custom Fox source, memory alignment, diagnostics and math-only output, zero page errors')
