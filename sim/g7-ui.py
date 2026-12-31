"""Run live G7 and B32 in Chrome. Offline by default, optionally check Pages."""
import csv
import io
import json
from pathlib import Path
import struct
import sys
from playwright.sync_api import sync_playwright

target=sys.argv[1] if len(sys.argv)>1 else 'generated/Bitfox8-V8.1.html'
offline=not target.startswith('https://')
url=Path(target).resolve().as_uri() if offline else target
url+='&' if '?' in url else '?'
ref=json.loads(Path('generated/g7.json').read_text())
widths=[1920,1360,1110,1071,1024,951,920,891,890,840,736,701,679,612,591,590,525,414,390,360,320]
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True,args=['--mute-audio'])
    pg=browser.new_page(viewport={'width':1360,'height':1030},offline=offline,has_touch=True)
    pg.set_default_timeout(30000)
    errors=[]
    pg.on('pageerror',lambda e:errors.append(str(e)))
    ev,wait=pg.evaluate,pg.wait_for_function
    def text(k):
        return pg.locator('#g7'+k).text_content()
    def click(k):
        pg.click('#g7'+k)
    def go(params):
        pg.goto(url+params,timeout=120000)
        assert pg.inner_text('.version')=='V8.1'
        assert not errors,errors
    def done():
        wait("document.querySelector('#g7Lab').dataset.ready==='true'||!document.querySelector('#g7Error').hidden",timeout=180000)
        assert not text('Error'),text('Error')
        assert not errors,errors
    def tab(k):
        pg.click('[data-g7='+k+']')
        done()
        assert pg.locator('#g7Lab').get_attribute('data-mode')==k
    def change(k,v):
        pg.select_option('#g7'+k,str(v))
        done()
    def download(k):
        with pg.expect_download() as download:
            pg.select_option('#g7Export',k)
        return download.value.path().read_bytes()
    def rows(k):
        return list(csv.DictReader(io.StringIO(download(k).decode())))
    def snap(k):
        ev("document.activeElement.blur();document.querySelector('#g7Lab').scrollTop=0")
        pg.locator('#g7Lab').screenshot(path='generated/g7-'+k+'.png',animations='disabled')
    def match(s):
        t=json.loads(download('stats'))
        assert s==t['gpu'],t['gpu']
        assert text('Speed')==format(t['cpu']['total']/s['total'],'.2f')+'×'
    def rerun():
        click('Cpu')
        done()
        assert '现场核对' in text('Base'),text('Base')
        assert json.loads(download('stats'))['localCPU']
    def layout(name):
        for width in widths:
            pg.set_viewport_size({'width':width,'height':840})
            issues=ev("""()=>[...document.querySelectorAll('body,header,#g7Lab,.g7Row,.g7Body,.g7Card,.g7Tabs,.g7Controls,.g7Intro,.g7Scrub,.g7Between,.g7Head,#g7Counters,#g7Issue,#g7Scores,.g7Samples')]
             .filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1)
             .map(e=>[e.id||e.className||e.tagName,e.scrollWidth,e.clientWidth])""")
            assert not issues,(name,width,issues)
        pg.set_viewport_size({'width':1360,'height':1030})
    go('lab=g7&mode=matrix')
    done()
    mat=ref['matrix']
    match(mat['gpu']['panels'][3])
    assert '-8,124'==text('CellValue') and text('Cell')=='C[0, 0]'
    assert '8,802' in text('Counters')
    snap('matrix')
    for tag in ['cycles','cold','total']:
        pg.click('[data-gtime='+tag+']')
        value=mat['cpu'][tag]/mat['gpu']['panels'][3][tag]
        assert text('Speed')==format(value,'.2f')+'×'
    data=download('bin')
    assert len(data)==65536 and struct.unpack_from('<ii',data)==(-8124,-87487)
    trace=rows('trace')
    assert len(trace)==8802 and sum(1 for x in trace if x['mac_wave'])==8192
    assert sum(int(x['read']) for x in trace)==2048
    assert sum(int(x['store']) for x in trace)==4096
    assert sum(1 for x in trace if x['vd'])==256
    assert any(x['lane0']=='-8124' and x['lane1']=='-87487' for x in trace)
    assert download('image')==Path('generated/g7-panels.bfg7').read_bytes()
    assert download('source')==Path('site/panels.g7').read_bytes()
    assert len(rows('csv'))==128
    pg.locator('#g7Map').click(position={'x':85,'y':89})
    assert text('Cell')!='C[0, 0]'
    cell=text('Cell').split('[')[1].split(']')[0]
    y,x=map(int,cell.split(','))
    assert int(text('CellValue').replace(',',''))==struct.unpack_from('<i',data,4*(128*y+x))[0]
    click('Near');click('Forward');tick=text('Tick')
    click('Prev');assert tick!=text('Tick')
    click('Next');assert tick==text('Tick')
    click('Play')
    wait("t=>document.querySelector('#g7Tick').textContent!==t",arg=tick)
    click('Play');click('Full')
    # Pin the documented store immediately after a writeback. The number
    # of animation frames between Play and Pause varies across machines.
    pg.locator('#g7Cursor').evaluate("e=>{e.value=3151;e.dispatchEvent(new Event('input'))}")
    lanes=pg.locator('#g7Lanes')
    box=lanes.bounding_box()
    lanes.click(position={'x':box['width']*1.5/8,'y':box['height']*6.5/8})
    assert text('Tick')=='T 3,151' and text('Reg')=='W0 · v1 · T 3,150'
    assert 'Lane 49' in text('Lane') and text('Cell')=='C[38, 25]' and text('CellValue')=='-41,990'
    assert trace[3150]['lane49']=='-41990' and trace[3151]['mac_wave']=='3'
    snap('pipeline')
    layout('matrix')
    for name in ['stream','matmul','panels']:
        change('Strategy',name)
        for w in range(1,5):
            pg.locator('#g7Groups button').nth(w-1).click();done()
            match(mat['gpu'][name][w-1]);assert download('bin')==data
    print('PASS 12 live matrix schedules, 8802 trace rows, wave selection, block-to-lane mapping and exports')
    click('Cpu');click('Cancel')
    assert not json.loads(download('stats'))['localCPU']
    rerun()
    tab('digits')
    b=ref['digits']
    match(b[1]['gpu'][1]);assert '预测 7' in text('Guess')
    assert [int(r['prediction']) for r in rows('csv')]==list(range(10))
    snap('digits')
    pg.locator('#g7Hidden').click(position={'x':2,'y':2})
    assert text('HiddenValue')=='H[0] = '+rows('csv')[7]['h0']
    rerun()
    click('Later');assert '预测 8' in text('Guess')
    click('Earlier')
    layout('digits')
    change('Batch',1);match(b[0]['gpu'][0]);rerun()
    change('Batch',2000);match(b[2]['gpu'][3])
    assert '1,984 / 2,000' in text('Check') and not pg.is_visible('#g7Detail')
    click('Miss')
    assert text('Guess').split()[-1]!=text('Guess').split()[1]
    snap('errors')
    scores=rows('csv')
    assert len(scores)==2000 and sum(t['prediction']==t['label'] for t in scores)==1984
    rerun()
    print('PASS B32 replay and cancellation, identical outputs for matrix, 1, 10 and 2000 images, 16 classification errors')
    tab('fractal')
    assert '10,240' in text('Check')
    assert download('png')[:8]==b'\x89PNG\r\n\x1a\n'
    original=download('bin')
    if Path('generated/g7-pixels.bin').exists():
        assert original==Path('generated/g7-pixels.bin').read_bytes()
    assert len(original)==40960 and len(set(original[3::4]))>13
    layout('fractal')
    change('Size',256)
    assert '40,960' in text('Check')
    snap('julia')
    for view in ['coast','spiral','islands']:
        change('View',view)
        assert len(download('bin'))==163840
    pg.focus('#g7Iter');pg.keyboard.press('ArrowRight');done()
    assert text('Limit')=='32'
    snap('islands')
    tab('code')
    layout('code');snap('code')
    src=Path('site/vector.g7').read_text(encoding='utf8')
    assert pg.input_value('#g7Source')==src
    image=download('image')
    assert image==Path('generated/g7-vector.bfg7').read_bytes()
    raw=download('bin')
    for i in range(256):
        assert struct.unpack_from('<i',raw,4*i)[0]==max(0,(3*(17*i-1275)+7)^(i&63))
    pg.fill('#g7Source',src.replace('v4, v4, 7','v4, v4, 70'))
    pg.press('#g7Source','Control+Enter');done()
    assert raw!=download('bin')
    pg.set_input_files('#g7File',{'name':'test.bfg7','mimeType':'application/octet-stream','buffer':image})
    wait("document.querySelector('#g7Source').value.startsWith('.waves 4')")
    done();assert download('bin')==raw
    pg.set_input_files('#g7File',{'name':'bad.bfg7','mimeType':'application/octet-stream','buffer':image[:-1]})
    wait("!document.querySelector('#g7Error').hidden")
    assert '长度' in text('Error')
    for code,why in [('VSHL v2, v3, 84','31'),('NOP\nTRAP','PC 1'),('.budget 15\nJMP 0','预算'),('LI s1,4\nVLD v1,s1\nEND','对齐')]:
        pg.fill('#g7Source',code);click('Run')
        wait("!document.querySelector('#g7Error').hidden")
        assert why in text('Error'),text('Error')
    click('Reset');done()
    assert download('bin')==raw
    for name in ['panels','matmul','stream','digits','fractal']:
        change('Example',name)
        assert download('image')==Path('generated/g7-'+name+'.bfg7').read_bytes()
        binary=download('bin')
        if name in ('panels','matmul','stream'):assert binary==data
        if name=='fractal':assert binary==original
    click('Close');pg.click('#openG7');done()
    pg.keyboard.press('Escape')
    wait("!document.querySelector('#g7Lab').open")
    pg.click('#openSoc');assert pg.is_visible('#socLab')
    pg.keyboard.press('Escape')
    print('PASS six kernels, BFG7 round trip, editor faults, four fractals, RGB data, iteration controls and PNG')
    go('lab=g7&mode=digits&batch=2000&waves=1')
    done();match(b[2]['gpu'][0])
    go('lab=g7&mode=matrix&kernel=stream&waves=2')
    done();match(mat['gpu']['stream'][1])
    click('Edit');done();assert pg.locator('#g7Lab').get_attribute('data-mode')=='code'
    assert '.waves 2' in pg.input_value('#g7Source')
    go('lab=fox2&example=dispatch')
    wait("document.querySelector('#xState').textContent==='已停机'||document.querySelector('#xNote').classList.contains('xBad')")
    assert 'HLT' in pg.inner_text('#xNote') and '256' in pg.inner_text('#xResult'),pg.inner_text('#xNote')
    assert not errors,errors
    print('PASS',4*len(widths),'responsive layouts, deep links, bootable Fox 2 dispatch and zero page errors')
    browser.close()
