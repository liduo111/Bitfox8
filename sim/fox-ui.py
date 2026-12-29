"""Drive the offline Fox workbench and its hardware-backed cabinet in Chrome."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright

target=sys.argv[1] if len(sys.argv)>1 else 'generated/Bitfox8-V7.1.html'
url=target if target.startswith('https://') else Path(target).resolve().as_uri()
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True,args=['--mute-audio'])
    pg=browser.new_page(viewport={'width':1280,'height':800})
    pg.set_default_timeout(15000)
    errors=[]
    pg.on('pageerror',lambda e:errors.append(str(e)))
    def go(params):
        pg.goto(url+('&' if '?' in url else '?')+params,timeout=75000)
        assert pg.inner_text('.version')=='V7.1'
        assert not errors,errors
    ev=pg.evaluate
    wait=pg.wait_for_function
    def click(s):pg.locator(s).click()
    def snap(s):pg.screenshot(path='generated/'+s+'.png')
    def message():return pg.inner_text('#fxFeedback')
    def src():return pg.input_value('#fxText')
    def tab(v):click('[data-fx-view='+v+']')
    def choose(v):pg.select_option('#fxExample',v)
    def edit(s):
        pg.fill('#fxText',s)
        pg.locator('#fxText').press('Control+Enter')
    def save(button):
        with pg.expect_download() as result:click(button)
        return result.value.path().read_bytes()
    def read_file(name,data):
        pg.set_input_files('#fxUpload',{'name':name,'mimeType':'application/octet-stream','buffer':data})
    def close():pg.keyboard.press('Escape')
    go('lab=fox')
    wait('$("#foxLab").open&&$("#fxKmh").innerText==="300"')
    click('#fxPlay')
    assert '666' in message()
    assert '214 / 4096' in pg.inner_text('#fxUsage')
    assert ev('m[0]===3&&m[14]===1')
    assert ev('$("#fxScreen").getContext("2d").getImageData(0,0,640,384).data.some((x,i)=>i%4===0&&x>100)')
    n=pg.inner_text('#fxStep');click('#fxFrame')
    assert pg.inner_text('#fxStep')!=n
    snap('fox-editor')
    tab('debug')
    click('#fxSingle')
    assert pg.inner_text('#fxRegisters').split()[1]=='001'
    assert ev('$(".fxRow.active").dataset.pc==="1"')
    click('.fxRow[data-pc="7"]');click('#fxContinue')
    assert ev('$(".fxRow.active").dataset.pc==="7"')
    assert '断点' in pg.inner_text('#fxStop')
    click('#fxContinue')
    assert 'SHOW' in pg.inner_text('#fxStop')
    assert 'distance' in pg.inner_text('#fxWatch')
    assert ev('m[14]===1')
    snap('fox-debug')
    tab('compare');assert '43.8%' in pg.inner_text('#fxGain')
    snap('fox-comparison');click('#fxOld')
    wait('m[0]===6&&cabinet.cpu().mode===0&&bytes[7]===10')
    assert 'ASM' in pg.inner_text('#fwTag')
    click('#openFox');tab('compare');click('#fxNew')
    wait('m[0]===6&&cabinet.cpu().mode===1&&cabinet.cpu().extended===1')
    click('#openFox')
    frozen=ev('m[14]')
    before=ev('[...bytes]')
    print('PASS independent preview, original/compiled ROM selector, live debugger, break and SHOW')
    choose('dot')
    assert '1756' in message() and 'HLT' in pg.inner_text('#fxStop')
    tab('compare');click('#fxLaunch')
    assert pg.is_visible('#fxDebug') and '1756' in message()
    click('#fxRestart')
    click('.fxRow:has-text("MULF")')
    click('#fxContinue')
    assert '断点' in pg.inner_text('#fxStop')
    click('#fxSingle')
    assert ev('$("#fxRegisters").lastChild.lastChild.textContent==="1"')
    snap('fox-dot')
    choose('blank')
    assert '15' in pg.inner_text('#fxWatch')
    edit('void main(){\n  u8 speed=1024;\n}')
    assert '第 2 行' in message() and '窄化' in message()
    click('#fxLaunch')
    assert pg.locator('#foxLab').is_visible()
    edit('u8 i=4;\nvoid main(){u8 a[3];a[i]=5;}')
    assert '越界' in message() and 'PC' in message(),message()
    edit('void main(){while(true){}}')
    assert '65,536' in message(),message()
    edit('u8 sum;\nvoid main(){sum=99;halt();}\n// <img src=x onerror=alert(0)>')
    assert '99' in pg.inner_text('#fxWatch')
    assert pg.locator('#fxPaint img').count()==0
    assert frozen==ev('m[14]') and before==ev('[...bytes]')
    print('PASS dot=1756, multiplication breakpoint, arithmetic, precise compiler errors, bounds, watchdog and escaped text')
    choose('ridge')
    click('#fxOpt')
    assert '318 / 4096' in pg.inner_text('#fxUsage')
    tab('debug')
    assert pg.locator('.fxRow').count()==318
    assert '100' in pg.inner_text('[data-pc="256"]')
    click('#fxOpt')
    click('#fxTune');assert 'BOOST_SPEED = 12' in src()
    assert '尚未编译' in message()
    source=save('#fxSource').decode()
    assert source==src()
    data=save('#fxSave')
    assert data[:4]==b'BFX1' and len(data)==438
    assembly=save('#fxAsm').decode()
    assert 'ADDTO' in assembly and 'SHOW' in assembly
    click('#fxLaunch')
    wait('m[0]===6&&cabinet.cpu().mode===2&&bytes[7]===12&&$("#km").innerText==="360"')
    assert 'AXI' in pg.inner_text('#fwTag')
    assert ev('cabinet.read(20)')==1
    pg.keyboard.press('Space');wait('m[4]===1')
    click('#code')
    pg.select_option('#unit','CPU 执行记录.txt')
    assert ' LD    ' in pg.inner_text('#source') and 'SHOW' in pg.inner_text('#source')
    close()
    click('#bus');click('[data-bus=program]')
    assert '校验提交' in pg.inner_text('#busDetail')
    assert ev('busRows.length===222&&busRows.every(x=>x.id===2&&!x.err)')
    assert ev('busRows.filter(v=>v.a===0x40004008&&v.write).length===214')
    snap('fox-transfer')
    close();click('#openFox')
    bad=bytearray(data);bad[-1]^=1
    read_file('broken.bfx',bytes(bad))
    wait('$("#fxFeedback").innerText.includes("校验失败")')
    assert src()==source
    read_file('turbo.bfx',data)
    wait('$("#fxText").readOnly&&$("#fxKmh").innerText==="360"')
    assert src().strip()==assembly.strip()
    assert save('#fxSave')==data
    click('#fxLaunch')
    wait('m[0]===6&&bytes[7]===12')
    assert ev('cabinet.read(20)')==2
    click('#openFox')
    read_file('again.fox',source.encode())
    wait('$("#fxExample").value==="source"&&$("#fxKmh").innerText==="360"')
    assert not ev('$("#fxText").readOnly')
    assert save('#fxSave')==data
    close();click('#reset')
    wait('m[0]===3&&cabinet.cpu().mode===1&&activeImage===null')
    print('PASS turbo 360 km/h, source, assembly, BFX1 round trip, bad CRC, AXI analyzer, two generations and reset')
    for mode,expected in [('classic',0),('load',2),('turbo',2)]:
        go('game=ridge&cpu='+mode)
        wait('m[0]===6&&bytes[7]==='+('12' if mode=='turbo' else '10'))
        assert ev('cabinet.cpu().mode')==expected
    go('lab=fox&example=dot')
    assert '1756' in message()
    choose('ridge')
    for w,h in [(1366,768),(1024,768),(900,720),(768,1024),(600,850),(390,844),(320,680)]:
        pg.set_viewport_size({'width':w,'height':h})
        for kind in ['compare','debug','preview']:
            tab(kind)
            assert ev('document.documentElement.scrollWidth<=innerWidth'),w
            assert ev('$("#foxLab").scrollWidth<=$("#foxLab").clientWidth'),(kind,w)
        if w==390:
            ev('$("#foxLab").scrollTop=0');snap('fox-mobile')
        close()
        assert ev('document.documentElement.scrollWidth<=innerWidth'),w
        click('#openFox')
    assert not errors,errors
    print('PASS Fox deep links, responsive cabinet and workbench 320..1366 px, zero page errors')
    browser.close()
