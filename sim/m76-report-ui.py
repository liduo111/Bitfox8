"""Verify the two languages, clock comparisons, bank metrics and every CSV export."""
import csv
from pathlib import Path
import sys

from playwright.sync_api import sync_playwright


def source(key):
    return Path('reports/m76-' + key + '.csv')


def find(key, **fields):
    with source(key).open(encoding='utf8', newline='') as f:
        match = [r for r in csv.DictReader(f) if all(r[k] == str(v) for k,v in fields.items())]
    assert len(match) == 1, (key, fields)
    return match[0]


target = sys.argv[1] if len(sys.argv) > 1 else 'docs/m76.html'
local = not target.startswith('https://')
url = Path(target).resolve().as_uri() if local else target
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', headless=True)
    page = browser.new_page(offline=local, viewport={'width':1380,'height':1000})
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url, timeout=90000)
    assert '153' in page.inner_text('#winner')
    if local:
        page.screenshot(path='generated/m76-report.png')
    count = 0
    for language in ['zh-CN','en']:
        assert page.get_attribute('html','lang') == language
        for width in [320,360,414,590,591,768,840,841,968,1280,1440,1920]:
            page.set_viewport_size({'width':width, 'height':825})
            overflow = page.evaluate("""() => [...document.querySelectorAll(
                'html,.feature,.card,.figure,.readout,.metrics,.metrics div,table,button,select,.tabs'
            )].filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+2).map(e=>e.id||e.tagName)""")
            assert not overflow, (width,language,overflow)
            count += 1
        for mode in [0,1]:
            page.locator('#bus button').nth(mode).click()
            for idx,h in enumerate([3,5,7,11]):
                page.locator('#ratios button').nth(idx).click()
                a,b = [int(find('async', rows=n, ui_half=h, duplex=mode)['system_clocks']) for n in [16,32]]
                assert page.inner_text('#small') == f'{a:,}' and page.inner_text('#big') == f'{b:,}'
                winner = page.inner_text('#winner')
                assert winner.startswith('R16' if a <= b else 'R32') and f'{abs(a-b):,}' in winner
                assert page.locator('#curve polyline').count()==2
                for value,name in [(a,'soc'),(b,'soc-r32')]:
                    logic = int(find('area', design=name)['estimated_lc'])
                    assert f'{8e9/(logic*value):.2f}' in page.inner_text('#density')
        for idx,n in enumerate([16,32]):
            page.locator('#size button').nth(idx).click()
            for j,task in enumerate(['matrix', '2000']):
                entry = page.locator('#jobs article').nth(j).inner_text()
                for mode in ['ddr','flow']:
                    row = find('workloads', task=task, engine='N75-R'+str(n), route=mode)
                    for key in ['core','window','bytes']:
                        assert f"{int(row[key]):,}" in entry, (task,n,mode,key,entry)
        for idx,n in enumerate([16,128,512]):
            page.locator('#lines button').nth(idx).click()
            entry = page.inner_text('#reuse')
            for mode in [0,2]:
                row = find('cache', lines=n, traffic=1, levels=mode)
                assert f"{float(row['tile_B_per_clock']):.2f}" in entry
                assert f"{int(row['sram_reads']):,}" in entry
        for n in [128,512,2048,8192,32768,131072]:
            page.select_option('#bytes', str(n))
            row = find('transfer',bytes=n)
            for key in ['engine_speedup','copy_payload_per_engine_clock','tile_aggregate']:
                assert f"{float(row[key]):.2f}" in page.inner_text('#copy')
        assert 'NaN' not in page.inner_text('body')
        page.click('#lang')
    assert page.locator('#exports button').count()==9
    for key in ['async','area','workloads','transfer','stride','cache','concurrent','cpu','ddr']:
        with page.expect_download() as d:
            page.get_by_role('button', name=key+'.csv', exact=True).click()
        assert d.value.suggested_filename == source(key).name
        assert d.value.path().read_bytes() == source(key).read_bytes().replace(b'\r\n',b'\n')
    page.goto(url+('&' if '?' in url else '?')+'lang=en', timeout=90000)
    assert page.get_attribute('html','lang')=='en' and '153 clocks' in page.inner_text('#winner')
    assert not errors,errors
    browser.close()
    print('PASS M76 report, both languages, 16 clock profiles, N75, SRAM, cache, 9 CSVs and',count,'layouts')
