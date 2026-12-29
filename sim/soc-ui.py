"""Exercise the V7.4 lab at file:// or on Pages using public controls."""
from pathlib import Path
import csv
import io
import struct
import sys
from playwright.sync_api import sync_playwright

target = sys.argv[1] if len(sys.argv) > 1 else 'generated/Bitfox8-V7.4.html'
offline = not target.startswith('https://')
url = Path(target).resolve().as_uri() if offline else target
url += '&' if '?' in url else '?'
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', headless=True, args=['--mute-audio'])
    pg = browser.new_page(viewport={'width': 1360, 'height': 850}, offline=offline, has_touch=True)
    errors = []
    pg.on('pageerror', lambda e: errors.append(str(e)))
    pg.set_default_timeout(30000)
    ev, wait = pg.evaluate, pg.wait_for_function

    def go(path):
        pg.goto(url + path, timeout=120000)
        assert pg.inner_text('.version') == 'V7.4'
        assert not errors, errors

    def text(name):
        return pg.locator('#s'+name).text_content()

    def click(name):
        pg.click('#s'+name)
        assert not text('Error'), text('Error')

    def tab(name):
        pg.click('[data-soc='+name+']')
        assert not text('Error'), text('Error')
        assert pg.locator('#socLab').get_attribute('data-mode') == name

    def metrics():
        return pg.locator('#sMetrics b').all_text_contents()

    def download(name='Save'):
        with pg.expect_download() as file:
            click(name)
        return file.value.path().read_bytes()

    def rows():
        return list(csv.DictReader(io.StringIO(download().decode())))

    def snap(name):
        ev('document.activeElement.blur()')
        pg.locator('#socLab').screenshot(path='generated/soc-'+name+'.png', animations='disabled')

    go('lab=soc&mode=banks')
    assert metrics() == ['138','0','4','29.68']
    snap('banks')
    click('Pitch64')
    assert metrics() == ['519','1,514','1','7.89']
    snap('conflict')
    data = rows()
    assert sum(r['grant']=='1' for r in data) == 512
    assert sum(r['grant']=='0' for r in data) == 1514
    assert {r['bank'] for r in data if r['port']} == {'0'}
    t = int(pg.input_value('#sCursor'))
    click('Next')
    assert int(pg.input_value('#sCursor')) == t+1
    click('Prev')
    click('Play')
    wait("Number($('#sCursor').value)>"+str(t+1))
    click('Play')
    pg.locator('#sCursor').press('End')
    assert text('Cycle') == '518 / 518'
    click('Pitch80')
    assert sum(r['grant']=='0' for r in rows()) == 0
    print('PASS bank layout switch, sampled grants, retries, CSV and single-cycle controls')

    tab('copy')
    assert metrics() == ['93','1,551','16.68','12.52']
    snap('copy')
    for size,run in [(16,30),(64,33),(256,45),(2048,156)]:
        pg.select_option('#sSize', str(size))
        click('Again')
        assert metrics()[0] == str(run)
    tab('tickets')
    assert metrics() == ['128','64','62','63'], metrics()
    assert sum(r['op']=='ADD' and r['grant']=='1' for r in rows()) == 64
    click('Split')
    assert metrics() == ['64','64','31','31']
    print('PASS five DMA sizes, single-word and independent ticket counters')

    tab('digits')
    assert metrics() == ['47,824','47,610','3,608','3,168']
    for i in range(10):
        click('Image'+str(i))
        assert '预测为 '+str(i) in text('Results')
    click('Image7')
    snap('batch')
    digits = rows()
    assert [int(row['prediction']) for row in digits] == list(range(10))
    assert all(int(row['kernel'])==3608 for row in digits)
    assert download('Source') == Path('site/batch.fox2').read_bytes()

    def finish():
        wait("!$('#sOutput').disabled || !$('#sError').hidden",timeout=120000)
        assert not text('Error'), text('Error')
        assert metrics()[1:3] == ['32','16,384']
        assert len(rows())==32

    tab('matrix')
    click('Run')
    before = int(metrics()[1])
    click('Block')
    assert int(metrics()[1]) == before+1
    click('Run')
    finish()
    assert metrics() == ['2,431,761','32','16,384','2,438,005']
    original = download('Output')
    assert len(original)==65536 and struct.unpack_from('<ii', original) == (-8124,-87487)
    if Path('generated/tile-output.bin').exists():
        assert original == Path('generated/tile-output.bin').read_bytes()
    snap('matrix')
    click('Serial')
    finish()
    assert metrics()[0] == '2,437,089' and download('Output')==original
    pg.select_option('#sSeed','17')
    finish()
    assert download('Output')!=original
    print('PASS 100 real batch scores, serial and prefetch matrix, alternate seed, 65536-byte readback and per-tile export')

    for w in [1920,1360,1080,920,890,880,840,790,610,590,390,320]:
        pg.set_viewport_size({'width':w,'height':840})
        for name in ['banks','copy','tickets','digits','matrix']:
            tab(name)
            if name=='matrix':
                click('Run')
            issues=ev("""()=>[...document.querySelectorAll('body,header,#socLab,.sShell,.sNav,.sPanel,#sMetrics,.sIntro,.sScrub,.sAction')]
             .filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1)
             .map(e=>[e.id||e.className||e.tagName,e.scrollWidth,e.clientWidth])""")
            assert not issues,(name,w,issues)
    click('Close')
    pg.click('#openSoc')
    wait("$('#socLab').open")
    pg.keyboard.press('Escape')
    wait("!$('#socLab').open")
    print('PASS 60 layout checks from 320 to 1920 px and cancellation on close')

    pg.set_viewport_size({'width':1360,'height':920})
    go('lab=fox2&example=tiles')
    wait("$('#xState').textContent==='已停机'||$('#xNote').classList.contains('xBad')", timeout=120000)
    assert 'HLT' in pg.inner_text('#xNote'),pg.inner_text('#xNote')
    assert '8,124' in pg.inner_text('#xResult') and '524,288' in pg.inner_text('#xResult')
    assert not errors,errors
    print('PASS self-booting Fox 2 matrix, 524288 DOT8 and zero page errors')
    browser.close()
