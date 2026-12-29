"""Check the bilingual batch viewer, discrete measurements and every budget boundary."""
import csv
from fractions import Fraction
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright

src = Path('reports/n75-batch.csv')
table = [{k: int(v) for k, v in r.items()} for r in csv.DictReader(src.read_text().splitlines())]
assert len(table) == 150
target = sys.argv[1] if len(sys.argv)>1 else 'docs/n75-batch.html'
offline = not target.startswith('https://')
url = Path(target).resolve().as_uri() if offline else target
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', headless=True)
    page = browser.new_page(viewport={'width':1440,'height':1100}, offline=offline)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.goto(url, timeout=90000)
    page.wait_for_selector('#plot circle')
    assert page.inner_text('#choice') == '97'
    assert '995' in page.inner_text('#detail')
    if offline:
        page.screenshot(path='generated/n75-batch.png', full_page=True)
    with page.expect_download() as grab:
        page.click('#csv')
    assert grab.value.path().read_bytes() == src.read_bytes()
    assert page.evaluate('rows') == table
    assert page.locator('#plot circle').count() == 130
    page.click('#apply')
    assert page.inner_text('#select') == '97 张'
    page.select_option('#reuse','1')
    assert page.inner_text('#choice') == '118'
    page.click('#apply')
    page.locator('#slide').press('ArrowRight')
    assert page.inner_text('#select') == '119 张'
    page.fill('#limit', '83')
    assert page.is_disabled('#apply')
    page.fill('#limit', '84')
    assert page.inner_text('#choice') == '1'
    page.fill('#limit', '')
    assert page.is_disabled('#apply')
    page.click('[data-size="24"]')
    assert page.inner_text('#transfer') == '多用 3 拍'
    page.click('[data-size="2000"]')
    assert page.inner_text('#ratio') == '7.86×'
    page.click('[data-time="io"]')
    assert page.inner_text('#ratio') == '2.45×'
    page.click('[data-view="mac"]')
    assert page.locator('#plot circle').count() == 453
    assert page.inner_text('#ratio') == '196.2'
    page.click('[data-view="dsp"]')
    page.click('[data-time="core"]')
    assert page.inner_text('#ratio') == '1.81'
    page.locator('#slide').press('ArrowLeft')
    assert page.inner_text('#select') == '1,999 张'
    page.click('[data-axis="small"]')
    page.locator('#plot').click(position={'x':41,'y':60})
    assert page.inner_text('#select') == '1 张'
    page.click('[data-size="2000"]')
    page.click('#language')
    assert '2,000 images' in page.inner_text('#select')
    for width in [1440,1024,768,390,360,320]:
        page.set_viewport_size({'width':width,'height':844})
        for locale in range(2):
            assert page.evaluate('document.body.scrollWidth <= innerWidth'), width
            assert page.evaluate('!!document.querySelector("#table td")')
            page.click('#language')
    checked = 0
    for reuse, pair in enumerate([('n75_io','stream_io'),('warm_io','warm_stream_io')]):
        for mode in ['auto','seq','flow']:
            cols = {'auto':pair, 'seq':pair[:1], 'flow':pair[1:]}[mode]
            variants = [(min(row[col] for col in cols),row['count']) for row in table]
            budgets = sorted({cycles-d for cycles,n in variants for d in (0,1)})
            expected = []
            for limit in budgets:
                legal = [(Fraction(c,n),c,n) for c,n in variants if c<=limit]
                expected.append(min(legal)[-1] if legal else None)
            actual = page.evaluate("""([keep,policy,budgets])=>{
              document.querySelector('#reuse').value=keep;
              document.querySelector('#drain').value=policy;
              const input=document.querySelector('#limit');
              return budgets.map(cycles=>{
                input.value=cycles;
                input.dispatchEvent(new Event('input'));
                return document.querySelector('#apply').disabled?null:
                  Number(document.querySelector('#choice').textContent.replaceAll(',',''));
              });
            }""",[reuse,mode,budgets])
            assert actual == expected,(reuse,mode)
            checked += len(actual)
    assert not errors, errors
    browser.close()
print('PASS batch viewer, 150 sizes,',checked,'budget boundaries, CSV, 2 languages, 6 viewport widths')
