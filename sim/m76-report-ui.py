"""Verify the two languages, clock comparisons, bank metrics and every CSV export."""
import csv
from pathlib import Path
import sys
from urllib.parse import parse_qs, urlsplit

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
    with source('sweep').open(encoding='utf8', newline='') as f:
        measured = {(r['task'], int(r['rows']), int(r['duplex']), int(r['latency']), int(r['stalls'])):
                    (int(r['clocks']), int(r['other_clocks'])) for r in csv.DictReader(f) if r['route']=='flow'}
    assert len(measured)==224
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
        for i,task in enumerate(['matrix','2000']):
            page.locator('#scenario button').nth(i).click()
            for j,n in enumerate([16,32]):
                page.locator('#array button').nth(j).click()
                for dual in [0,1]:
                    page.locator('#link button').nth(dual).click()
                    assert page.locator('#matrix button[aria-pressed=true]').count()==1
                    cells=page.locator('#matrix button').all_text_contents()
                    assert len(cells)==28
                    links=page.locator('#matrix button').evaluate_all("""buttons=>buttons.map(b=>{
                        b.click();
                        return [document.getElementById('spot').href,document.getElementById('compare').innerText];
                    })""")
                    for k,latency in enumerate([1,24,96,128,256,512,768]):
                        for col,stalls in enumerate([0,10,25,40]):
                            a,b=measured[task,n,dual,latency,stalls]
                            assert cells[k*4+col]==f'{b/a:.2f}×'
                            address,details=links[k*4+col]
                            assert f'{b:,} → {a:,}' in details
                            parsed=urlsplit(address)
                            assert parsed.netloc=='liduo111.github.io' and parsed.path=='/Bitfox8/'
                            q=parse_qs(parsed.query)
                            for field,val in dict(lab='memory',tab='flow',route='flow',rows=n,task=task,
                                                  latency=latency,stalls=stalls,duplex=str(bool(dual)).lower()).items():
                                assert q[field]==[str(val)],(q,field)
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
    assert page.locator('#exports button').count()==10
    for key in ['async','area','workloads','transfer','stride','cache','concurrent','cpu','ddr','sweep']:
        with page.expect_download() as d:
            page.get_by_role('button', name=key+'.csv', exact=True).click()
        assert d.value.suggested_filename == source(key).name
        assert d.value.path().read_bytes() == source(key).read_bytes().replace(b'\r\n',b'\n')
    page.goto(url+('&' if '?' in url else '?')+'lang=en', timeout=90000)
    assert page.get_attribute('html','lang')=='en' and '153 clocks' in page.inner_text('#winner')
    assert not errors,errors
    browser.close()
    print('PASS M76 report, both languages, 16 clock profiles, 224 pairs, N75, SRAM, cache, 10 CSVs and',count,'layouts')
