"""Exercise the shipped offline B32 workbench or a deployed Pages copy."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright

target=sys.argv[1] if len(sys.argv)>1 else 'generated/Bitfox8-V6.9.html'
local=not target.startswith('https://')
url=Path(target).resolve().as_uri() if local else target
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True,args=['--mute-audio'])
    pg=browser.new_page(viewport={'width':1360,'height':900},offline=local)
    pg.set_default_timeout(14000)
    errors=[]
    pg.on('pageerror',lambda e:errors.append(str(e)))
    def go(args=''):
        pg.goto(url+('&' if '?' in url else '?')+'lab=b32'+args,timeout=75000)
    go()
    ev,wait=pg.evaluate,pg.wait_for_function
    def click(s):pg.locator(s).click()
    def show(v):click('[data-b-tab='+v+']')
    def label(s):return pg.text_content('#b'+s)
    def expect(s,v):assert label(s)==v,(s,label(s),v)
    def pick(v):pg.select_option('#bExample',v)
    def halted():wait('$("#bRunState").textContent==="已停机"')
    def regs():return pg.locator('#bRegs b').all_text_contents()
    def words():return ev("Array.from(document.querySelectorAll('#bMemory span'),v=>v.lastChild.textContent)")
    def source():return pg.input_value('#bEditor')
    def upload(name,raw):
        pg.set_input_files('#bUpload',{'name':name,'mimeType':'application/octet-stream','buffer':raw})
    def save(button):
        with pg.expect_download() as result:click('#b'+button)
        return result.value.path().read_bytes()
    def snap(name):
        pg.mouse.move(2,2)
        pg.screenshot(path='generated/b32-'+name+'.png',animations='disabled')
    def edit(src):
        pg.fill('#bEditor',src)
        pg.locator('#bEditor').press('Control+Enter')
    assert pg.inner_text('.version')=='V6.9'
    wait('$("#b32Lab").open&&$("#bCover").hidden')
    assert '541 / 16,384' in label('Occupancy')
    assert ev('getComputedStyle($("#bInk .bSymbol")).display==="inline"')
    click('#bThirty')
    expect('RunState','已暂停')
    expect('FrameNo','更新 31 · 30 次决策')
    expect('Cycles','698')
    expect('Decision','550')
    expect('Gpu','45,827')
    expect('Intent','左转 · 不增压')
    scores=['12,136','1,876','−14,730','−32,812']
    assert pg.locator('.bScores b').all_text_contents()==scores
    assert '32,724' in label('Explain')
    def picture():
        return ev('$("#bScreen").toDataURL()')
    first=picture()
    assert len(first)>2000
    snap('live')
    click('#bFrame')
    expect('FrameNo','更新 32 · 31 次决策')
    assert picture()!=first
    expect('Sound','引擎声 关')
    click('#bSound')
    wait('$("#bSound").getAttribute("aria-pressed")==="true"')
    click('#bPlay')
    pg.keyboard.down('ArrowRight')
    wait('$("#bPad").classList.contains("manual")')
    assert '模型建议' in label('Intent')
    pg.keyboard.up('ArrowRight')
    wait('!$("#bPad").classList.contains("manual")')
    click('#bSound')
    expect('Sound','引擎声 关')
    show('debug')
    click('#bLogits')
    assert pg.input_value('#bAddr')=='0x0228'
    pick('scalar')
    click('#bThirty')
    assert int(label('Decision').replace(',','')) in [1490,1491]
    assert pg.locator('.bScores b').all_text_contents()==scores and picture()==first
    show('compare')
    assert pg.locator('#bBench b').all_text_contents()==['6,908','1,898','1,491','551']
    snap('compare')
    click('#bTryDot')
    expect('RunState','断点')
    expect('PC','0x0018')
    expect('Insn','DOT8 r3, r1, r2')
    assert regs()[3]=='FFFFFF9C'
    assert pg.locator('#bGutter .current.break').get_attribute('data-row')=='8'
    snap('dot')
    click('#bClock')
    expect('Phase','运算等待')
    assert regs()[3]=='FFFFFF9C'
    click('#bStep')
    assert regs()[3]=='00003F16'
    click('#bRadix')
    assert regs()[3]=='16150'
    click('#bPlay')
    halted()
    assert words()[:2]==['16150','16150'] and regs()[3:5]==words()[:2]
    trace=save('TraceSave').decode().splitlines()
    assert trace[0]=='cycle,pc,instruction,destination,value,address' and 12<len(trace)<=65
    assert any(',24,' in line and ',3,0x00003F16,' in line for line in trace)
    print('PASS B32 live race, pad override, 32-bit decision 30, scalar frame, DOT8 breakpoint, multi-cycle step and CSV')
    show('manual')
    assert pg.locator('#bOps>div').count()==67
    pg.fill('#bFilter','dot8')
    assert pg.locator('#bOps>div').count()==1 and 'INT8' in label('Ops')
    for k,result in [('stack',3628800),('interrupt',141093474),('copy',0x11223344),('blank',15)]:
        pick(k)
        halted()
        assert int(words()[0])==result,(k,words())
        assert regs()[13]=='16384' and regs()[0]=='0'
        if k=='interrupt':assert regs()[9]=='1' and int(regs()[8])>0
        if k=='copy':assert regs()[9]=='2' and int(words()[3])==result+3
    pg.fill('#bAddr','3')
    pg.press('#bAddr','Enter')
    assert '对齐' in label('Note') and pg.input_value('#bAddr')=='0x0000'
    pg.fill('#bAddr','0x3ffc')
    pg.press('#bAddr','Enter')
    assert len(words())==1
    click('#bZero')
    click('#bReset')
    click('#bGutter [data-row="2"]')
    click('#bBuild')
    wait('$("#bRunState").textContent==="断点"')
    expect('PC','0x0000')
    assert regs()[1]=='0'
    pg.keyboard.press('F10')
    assert regs()[1]=='10'
    click('#bBreak')
    click('#bPlay')
    halted()
    assert words()[0]=='15'
    edit('MOVI r16, 3\nHLT')
    assert '第 1 行' in label('Note') and pg.locator('#bNote.bError').count()==1
    edit('MOVI r1, 17\nDIV r2, r1, zero\nHLT')
    wait('$("#bRunState").textContent==="异常"')
    assert '除数为零' in label('Note') and regs()[1]=='17' and regs()[2]=='0'
    expect('PC','0x0004')
    edit('again: J again')
    wait('$("#bNote").textContent.includes("预算")')
    expect('RunState','已暂停')
    edit('MOVI r3, -11\nSW r3, zero, 0\nHLT')
    halted()
    assert words()[0]=='-11'
    assembly=save('Source')
    packed=save('Binary')
    assert assembly.decode()==source() and packed[:4]==b'BFX2' and len(packed)==24
    pick('ridge')
    click('#bReset')
    race=save('Binary')
    assert race==Path('generated/ridge32.bfx2').read_bytes()
    upload('small.b32',assembly)
    wait('$("#bNote").textContent.includes("已装入 small.b32")')
    click('#bPlay')
    halted()
    assert words()[0]=='-11'
    upload('demo.bfx2',race)
    wait('$("#bNote").textContent.includes("已装入 demo.bfx2")')
    assert save('Binary')==race
    imported=source()
    upload('wrong.bfx',b'BFX1')
    wait('$("#bNote").textContent.includes("8 位卡带")')
    upload('damaged.bfx2',race[:-1]+bytes([race[-1]^1]))
    wait('$("#bNote").textContent.includes("校验失败")')
    assert source()==imported
    click('#bPlay')
    wait('!$("#bLive").hidden&&$("#bCover").hidden')
    click('#bPlay')
    print('PASS B32 stack, timer and DMA IRQ, editable code, memory, instruction search, trap recovery, budget and BFX2 file round-trip')
    pick('ridge')
    click('#bThirty')
    for width,height in [(1360,900),(1280,720),(1024,768),(811,704),(810,810),(600,850),(390,844),(320,640)]:
        pg.set_viewport_size({'width':width,'height':height})
        for view in ['manual','compare','debug','live']:
            show(view)
            assert ev('document.documentElement.scrollWidth<=innerWidth'),width
            assert ev('$("#b32Lab").scrollWidth<=$("#b32Lab").clientWidth'),(view,width)
            assert ev('all("[data-b-pane]").every(q=>q.scrollWidth<=q.clientWidth)'),(view,width)
        if width==390:
            snap('mobile')
            boost=pg.locator('#bTouch [data-b-key="16"]').bounding_box()
            assert boost and boost['height']>=44
            pg.mouse.move(boost['x']+8,boost['y']+8)
            pg.mouse.down()
            wait('$("#bPad").textContent.includes("手动接管")&&$("#bPad").textContent.includes("↑")')
            pg.mouse.move(5,5)
            pg.mouse.up()
            wait('!$("#bPad").classList.contains("manual")&&!$("#bTouch .down")')
            click('#bThirty')
        click('#bClose')
        assert ev('document.documentElement.scrollWidth<=innerWidth'),width
        click('#openB32')
    show('source')
    assert pg.locator('#bEditor').is_visible()
    pg.set_viewport_size({'width':1280,'height':800})
    pg.locator('#bLive').wait_for(state='visible')
    pg.keyboard.press('Escape')
    wait('!$("#b32Lab").open')
    go('&break=dot')
    expect('RunState','断点')
    expect('PC','0x0018')
    go('&decision=30')
    expect('RunState','已暂停')
    assert picture()==first and pg.locator('.bScores b').all_text_contents()==scores
    click('#bPlay')
    wait('$("#bNote").textContent.includes("完赛 · P1 · HP 3")',timeout=120000)
    expect('FrameNo','更新 476 · 475 次决策')
    assert '332,907' in label('Note')
    expect('Play','重跑')
    pg.keyboard.press('z')
    wait('$("#bRunState").textContent==="运行中"&&$("#bCover").hidden')
    assert '476' not in label('FrameNo')
    # Reproduce a quick guardrail loss and leave via the B shortcut.
    pg.keyboard.down('ArrowLeft')
    wait('$("#bNote").textContent.includes("本场结束")',timeout=30000)
    pg.keyboard.up('ArrowLeft')
    pg.keyboard.press('x')
    wait('!$("#b32Lab").open')
    print('PASS B32 complete browser race, 475 decisions, first place with 3 HP, retry, manual loss and exit')
    go('&example=scalar&tab=compare')
    assert pg.input_value('#bExample')=='scalar' and pg.locator('#bCompare').is_visible()
    # Two independent pointer IDs must survive a slide off the button,
    # cancellation or release without leaving a stuck manual input.
    mobile=browser.new_page(viewport={'width':390,'height':844},offline=local,has_touch=True,is_mobile=True)
    mobile.on('pageerror',lambda e:errors.append(str(e)))
    mobile.goto(url+('&' if '?' in url else '?')+'lab=b32&decision=30',timeout=75000)
    touch=mobile.context.new_cdp_session(mobile)
    def point(mask,number):
        r=mobile.locator(f'#bTouch [data-b-key="{mask}"]').bounding_box()
        assert r
        return {'x':r['x']+18,'y':r['y']+18,'id':number}
    def send(kind,*points):
        touch.send('Input.dispatchTouchEvent',{'type':'touch'+kind,'touchPoints':list(points)})
    left,boost=point(1,1),point(16,2)
    send('Start',left)
    mobile.wait_for_function('$("#bPad").textContent.includes("手动接管")',timeout=8000)
    assert point(16,2)==boost,'The first touch moved the second pedal'
    send('Start',left,boost)
    mobile.wait_for_function('$("#bPad").textContent.includes("←↑")',timeout=8000)
    send('Move',left,dict(boost,x=2,y=2))
    send('End')
    mobile.wait_for_function('!$("#bPad").classList.contains("manual")&&!$("#bTouch .down")',timeout=8000)
    send('Start',left)
    mobile.wait_for_function('$("#bPad").textContent.includes("手动接管")',timeout=8000)
    send('Cancel')
    mobile.wait_for_function('!$("#bPad").classList.contains("manual")&&!$("#bTouch .down")',timeout=8000)
    mobile.close()
    assert not errors,errors
    print('PASS B32 deep links, 2-finger controls, release and cancellation, 320..1360 px, zero page errors')
    browser.close()
