"""Run the FoxOS lab offline or against the published project root."""
import argparse
import json
import subprocess
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
GEN = ROOT / 'generated'
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--url', help='public project root, ending in /')
parser.add_argument('--release', default='8.1.0')
opts = parser.parse_args()
version = '?v=' + opts.release + '&'
lab = (opts.url + 'os81.html' if opts.url else (GEN/'Bitfox8-V8.1-system.html').as_uri()) + version
home = (opts.url if opts.url else (GEN/'Bitfox8-V8.1.html').as_uri()) + version
errors = []


def check(ui, clocks=None, state='done'):
    ui.locator('#state:is([data-type=done],[data-type=timeout],[data-type=error])').wait_for(state='attached')
    assert ui.locator('#state').get_attribute('data-type') == state, (
        ui.locator('#status').text_content(), ui.locator('#error').text_content())
    if clocks:
        assert ui.locator('#metrics .hot').inner_text() == f'{clocks:,}', ui.locator('#metrics').inner_text()


def download(selector):
    with page.expect_download() as event:
        page.locator(selector).click()
    return Path(event.value.path()).read_bytes()


def package(task, clocks):
    with ZipFile(BytesIO(download('#export'))) as z:
        assert z.testzip() is None
        manifest = json.loads(z.read('boot.json'))
        assert manifest['execution'] == clocks and manifest['system'] == 1
        assert manifest['words'] * 4 == len(z.read('output.bin'))
        assert ('kernel.bfg7' in z.namelist()) == (task != 'tasks')
        assert z.read('program.bfx2')[:4] == b'BFX2'
        if not opts.url:
            with TemporaryDirectory() as temp:
                z.extractall(temp)
                result = json.loads(subprocess.check_output(['node', 'tools/foxos.cjs', 'replay', temp, '--json'], cwd=ROOT))
                assert result['verified'] and result['clocks']['total'] == manifest['total']
        return z.read('program.bfx2')


def geometry():
    for width in [1280, 1024, 840, 700, 414, 375, 320]:
        page.set_viewport_size({'width': width, 'height': 836})
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'), (width, page.title())
        clipped = page.evaluate("""[...document.querySelectorAll('button')].filter(
            b=>b.offsetWidth && b.clientWidth+2<b.scrollWidth).map(b=>b.textContent)""")
        assert not clipped, (width, page.title(), clipped)
    page.set_viewport_size({'width': 1400, 'height': 980})


def paint(selector):
    assert page.locator(selector).evaluate("""c=>{
      const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
      return c.clientWidth>0 && new Set(new Uint32Array(d.buffer)).size>3;
    }"""), selector


with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', headless=True, args=['--mute-audio'])
    page = browser.new_page(offline=not opts.url, viewport={'width': 1400, 'height': 980},
                            reduced_motion='reduce')
    page.on('pageerror', lambda e: errors.append(str(e)))
    L = page.locator

    def click(key):
        L(key).click()

    def tab(key):
        click('[data-page=' + key + ']')

    page.goto(lab + 'clip=10&tick=117')
    check(page, 12101)
    assert L('#at').input_value() == '117'
    assert ('17,348' in L('#metrics').inner_text() and '3,072' in L('#metrics').inner_text()
            and '144 / 144' in L('#workStatus').inner_text())
    assert L('#pick').input_value() == '10' and L('#predictions .win').count() == 4
    assert L('#layers canvas').count() >= 4 and L('#scores code').count() == 16
    for canvas in ['#video', '#timeline', '#stage0']:
        paint(canvas)
    click('#nextClip')
    assert L('#pick').input_value() == '11'
    click('#prevClip')
    click('#film button:last-child')
    assert L('#link').is_visible() == bool(opts.url)
    binary = package('motion', 12101)
    geometry()
    click('#locale')
    assert L('html').get_attribute('lang') == 'en'
    click('#together')
    assert 'DOT 4' in L('#cursorStatus').inner_text()
    assert 'GPU MAC' in L('#cursorStatus').inner_text() and 'NPU MAC' in L('#cursorStatus').inner_text()
    click('#drill')
    assert L('#inspect section').count() == 4 and L('#inspect code').count() == 4
    assert L('#together').inner_text().endswith('21')
    tick = int(L('#at').input_value())
    click('#next')
    assert int(L('#at').input_value()) == tick + 1
    click('#back')
    assert int(L('#clock').input_value()) == tick
    for level in ['2048', '256', '64']:
        L('#zoom').select_option(level)
        paint('#timeline')
    for event in ['irq', 'task', 'publish', 'mmio']:
        L('#filter').select_option(event)
        row = L('#eventRows button').first
        n = row.get_attribute('data-clock')
        row.click()
        assert L('#at').input_value() == n
    trace = json.loads(download('#traceSave'))
    assert trace['trace']['counts']['sixMAC'] == 21 and trace['summary']['clocks']['total'] == 17348
    geometry()
    tab('code')
    assert binary == download('#binary')
    L('#source').select_option('foxos.b32')
    assert not L('#editor').is_editable() and L('#restore').is_disabled()
    L('#source').select_option('temporal.g7')
    assert L('#editor').is_editable()
    geometry()
    tab('lab')
    click('#mistake')
    check(page, 12110)
    assert '141 / 144' in L('#workStatus').inner_text()
    assert L('#scene').input_value() == 'rain' and L('#predictions .miss').count()
    click('#locate')
    assert L('#inspect').is_visible()
    print('PASS FoxOS offline UI, real clips and errors, hidden layers, pin cursor, events and downloads', flush=True)

    tab('lab')
    click('#advanced')
    clips = download('#savePixels')
    assert len(clips) == 144 * 1024 and max(clips) <= 127
    L('#pick').fill('0')
    logits = L('#scores code').all_text_contents()

    def upload(raw):
        L('#pixelsFile').set_input_files({'name': 'my-clips.bin', 'mimeType': 'application/octet-stream',
                                          'buffer': raw})

    for bad in (b'', bytes(1023), bytes(145*1024), bytes([128]) * 1024):
        upload(bad)
        L('#pixelError').wait_for()
        assert L('#scores code').all_text_contents() == logits
    upload(clips)
    L('#clearPixels').wait_for()
    check(page, 12110)
    assert 'Unlabeled' in L('#workStatus').inner_text() and L('#mistake').is_hidden()
    assert L('#predictions b').all_text_contents() == ['']*4
    assert L('#scores code').all_text_contents() == logits and download('#savePixels') == clips
    assert L('#link').is_disabled() and L('#scene').is_hidden() and L('#count').is_disabled()
    assert package('motion', 12110) == binary
    geometry()
    upload(clips[:1024])
    page.wait_for_function("document.getElementById('count').value==='1'")
    check(page)
    assert L('#scores code').all_text_contents() == logits
    click('#clearPixels')
    assert L('#count').input_value() == '144' and L('#count').is_enabled()
    click('#run')
    check(page, 12110)
    assert '141 / 144' in L('#workStatus').inner_text()
    print('PASS unlabeled pixel round trip, one-clip tail, rejected files and selected clock', flush=True)

    tab('bench')
    assert L('#bars .meter').count() == 6 and L('#map [data-variant]').count() == 72
    assert '24,128' in L('#bars').inner_text() and '99.59%' in L('#accuracy').inner_text()
    L('#tune').select_option('common')
    assert '39,629' in L('#bars').inner_text() and '19,295' in L('#bars').inner_text()
    L('#measure').select_option('total')
    assert '17,348' in L('#bars').inner_text()
    geometry()
    click('[data-variant="0"]')
    assert '14,592' in L('#choice').inner_text()
    click('#runCell')
    check(page, 14592)
    assert L('#seed').input_value() == '812'
    if not L('#details').is_visible():
        click('#advanced')
    click('#defaults')
    L('#resident').check()
    click('#run')
    check(page, 12101)
    assert '14,375' in L('#metrics').inner_text() and L('#export').is_disabled()
    L('#fault').select_option('npu')
    click('#run')
    check(page, state='timeout')
    assert L('#export').is_disabled() and '0x208' in L('#visual').inner_text()
    assert not L('#resident').is_checked() and L('#resident').is_disabled()
    click('#retry')
    check(page, 12101)
    L('#snapshot').check()
    L('#port').select_option('line')
    L('#order').select_option('reversed')
    L('#policy').select_option('pipeline')
    L('#count').fill('17')
    click('#run')
    check(page)
    assert 'DMA copy' in L('#status').inner_text()
    L('#policy').select_option('cpu')
    click('[data-core="2"]')
    click('#run')
    check(page)
    assert 'DOT16' in L('#metrics').inner_text() and '2P' in L('#metrics').inner_text()
    click('#defaults')
    L('#count').fill('0')
    click('#run')
    check(page, state='error')
    assert 'count' in L('#error').inner_text()
    click('#defaults')
    print('PASS schedule search, independent tunings, warm boot, timeout suppression and retry, DMA and CPU', flush=True)

    click('[data-task=duet]')
    check(page, 12191)
    assert '12,096' in L('#metrics').inner_text() and '5,687' in L('#metrics').inner_text()
    assert L('#duetWave polyline').count() == 2 and L('[data-duet-row]').count() == 4
    assert L('#cores').is_hidden()
    L('#sample').fill('319')
    assert 'H3' in L('#sampleValue').inner_text() and '#320' in L('#sampleValue').inner_text()
    combined = package('duet', 12191)
    geometry()
    click('[data-when="5687"]')
    assert L('#inspect').is_visible() and L('#at').input_value() == '5687'
    tab('lab')
    click('[data-duet-row="0"]')
    check(page, 19284)
    assert L('#duetPolicy').input_value() == 'serial' and L('.duetBar').count() == 2
    tab('code')
    assert download('#binary') == combined
    assert 'void video_task()' in L('#editor').input_value()
    tab('lab')
    L('#duetSlice').select_option('64')
    L('#duetPolicy').select_option('stripe')
    click('#run')
    check(page, 17673)
    click('[data-duet-row="2"]')
    check(page, 12927)
    L('#samples').fill('17')
    click('#run')
    check(page, state='error')
    click('#defaults')
    print('PASS Duet dual workload, FIR waveform, completion cursor, fixed image and placement crossover', flush=True)

    click('[data-task=pulse]')
    check(page, 7761)
    assert '293,779' in L('#workStatus').inner_text() and '895' in L('#metrics').inner_text()
    paint('#sensorCanvas')
    paint('#pulseLine')
    L('#sensorCanvas').click(position={'x': 1, 'y': 1})
    assert 'CH 00' in L('#sensorNum').inner_text()
    output = L('#sensorCanvas').evaluate('el=>el.toDataURL()')
    click('#sensorSwitch')
    assert L('#sensorCanvas').evaluate('el=>el.toDataURL()') != output
    package('pulse', 7761)
    geometry()

    click('[data-task=relay]')
    check(page, 34417)
    assert L('#pipes .pipe').count() == 3 and L('#pipes [data-ticket]').count() == 60
    assert L('.relayLog tbody tr').count() == 60
    assert '4,356' in L('#metrics').inner_text()
    package('relay', 34417)
    geometry()
    click('#together')
    assert 'DMA busy' in L('#cursorStatus').inner_text()
    click('#relayJump')
    assert L('#inspect').is_visible()
    tab('lab')
    L('#placement').select_option('shared')
    click('#run')
    check(page, 49658)
    L('#placement').select_option('split')
    L('#width').select_option('1')
    click('#run')
    check(page, 63928)
    L('#width').select_option('3')
    if not L('#details').is_visible():
        click('#advanced')
    L('#recover').check()
    click('#run')
    check(page, 36013)
    assert L('#pipes .failed').count() == 1 and L('#pipes .failed.chosen').count() == 1
    assert L('.relayLog tbody tr').count() == 61 and '0x08' in L('.relayLog').inner_text()
    click('#defaults')
    print('PASS Relay job receipts, three-device overlap, shared and dedicated dispatch, NPU retry', flush=True)

    click('[data-task=tasks]')
    check(page, 18275)
    assert L('.taskmap button').count() == 16
    assert all('✓' in b for b in L('.taskmap button').all_inner_texts())
    assert L('#layers code').count() == 64 and '140' in L('#workStatus').inner_text()
    geometry()
    package('tasks', 18275)
    L('#slice').select_option('128')
    click('#run')
    check(page, 30822)
    L('.taskmap button').last.click()
    assert L('#inspect').is_visible()
    tab('code')
    original = L('#editor').input_value()
    L('#editor').fill('this is not a FoxOS program')
    click('#compile')
    check(page, state='error')
    assert L('#error').inner_text() and L('#export').is_disabled()
    click('#restore')
    assert original == L('#editor').input_value()
    L('#editor').fill('use os; use threads; void main(){shared_set(thread_id()*16,42+thread_id());}')
    click('#compile')
    check(page)
    assert L('#layers code').all_inner_texts()[0:16:4] == ['0000002A','0000002B','0000002C','0000002D']
    package('tasks', int(L('#metrics .hot').inner_text().replace(',', '')))
    tab('code')
    L('#editor').fill('use os; use threads; void main(){while(1){os_sleep(2000);}}')
    click('#compile')
    L('#run.stop').click()
    check(page, state='error')
    assert 'stopped' in L('#error').inner_text()
    click('#restore')
    click('#compile')
    check(page, 30822)
    print('PASS Pulse waveform, 16 tasks, quantum, diagnostics, source edits, raw memory, stop and restart', flush=True)

    page.goto(lab + 'task=pulse&tab=bench')
    assert L('#bench').is_visible()
    tab('lab')
    check(page, 7761)
    page.goto(lab + 'task=tasks&tab=code')
    check(page, 18275)
    assert L('#editor').is_visible()
    page.goto(home + 'lab=system&task=tasks&lang=en&slice=256')
    frame = page.frame_locator('#systemView')
    check(frame, 21994)
    assert frame.locator('html').get_attribute('lang') == 'en'
    frame.locator('#exit').click()
    L('#systemLab').wait_for(state='hidden')
    page.wait_for_function("document.activeElement.id==='openSystem'")
    for height in [540, 768, 915]:
        for width in [1920, 1480, 1440, 1310, 1110, 950, 893, 845, 720, 610, 412, 390, 352, 320]:
            page.set_viewport_size({'width': width, 'height': height})
            assert page.evaluate("""()=>{
              const head=document.querySelector('header'),b=document.querySelector('#openSystem').getBoundingClientRect();
              const name=document.querySelector('header h1').getBoundingClientRect();
              return head.scrollWidth<=head.clientWidth+1&&name.right<=b.left+1&&b.width>10;
            }"""), (width, height)
    click('#openSystem')
    check(frame, 21994)
    frame.locator('#exit').click()
    click('#openQ8')
    assert L('#q8Lab').is_visible()
    page.goto(home)
    click('#openSystem')
    check(frame, 12101)
    assert not errors, errors
    browser.close()
    print('PASS lab deep links, offline console, focus, mobile layouts and Q8 launcher', flush=True)
