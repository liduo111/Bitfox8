"""Exercise the bundled compiler, actual worker, source mapping and downloads."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright

target=sys.argv[1] if len(sys.argv)>1 else 'generated/Bitfox8-V7.6.html'
local=not target.startswith('https://')
url=Path(target).resolve().as_uri() if local else target
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True,args=['--mute-audio'])
    p=browser.new_page(viewport={'width':1440,'height':960},offline=local)
    p.set_default_timeout(30000)
    errors=[]
    p.on('pageerror',lambda e:errors.append(str(e)))
    def done(matched=True):
        p.wait_for_function("document.querySelector('#fcLab').dataset.ready==='true'||document.querySelector('#fcState').dataset.kind==='error'",timeout=125000)
        assert not errors,errors
        state=p.inner_text('#fcState')
        assert ('✓' in state if matched else '基准不同' in state),state
    p.goto(url+('&' if '?' in url else '?')+'lab=compute&kernel=panels',timeout=120000)
    done()
    assert '8,799' in p.inner_text('#fcMetrics')
    assert '8,124' in p.inner_text('#fcValue')
    p.screenshot(path='generated/fc-panels.png')
    p.click('#fcAsm button:nth-child(4)')
    assert p.evaluate("document.querySelector('#fcSource').selectionStart")>0
    p.click('[data-fc=lanes]')
    assert p.locator('#fcGrid button').count()==64
    p.click('#fcPrev')
    p.click('#fcGrid button:nth-child(32)')
    assert 'Lane 31' in p.inner_text('#fcLane')
    p.select_option('#fcWaves','2')
    done()
    assert '9,486' in p.inner_text('#fcMetrics')
    p.select_option('#fcWaves','4')
    done()
    p.click('[data-fc=profile]')
    assert '含输入' in p.inner_text('#fcProfile')
    for name in ['classify','dense','mlp','float','polynomial','mixed','bfloat','digits','fractal','dispatch','vector']:
        p.select_option('#fcPreset',name)
        done()
        assert '执行时间线' in p.inner_text('#fcProfile')
        if name=='classify':
            assert '30,142' in p.inner_text('#fcMetrics') and '45,541' in p.inner_text('#fcMetrics')
            assert '1,984 / 2,000' in p.inner_text('#fcNotes') or '1984 / 2,000' in p.inner_text('#fcNotes')
            assert '226,544' in p.inner_text('#fcNotes')
            assert p.locator('#fcLogits span').count()==10
            p.screenshot(path='generated/fc-classify-top.png')
            p.click('#fcWrong')
            assert p.locator('#fcLogits .miss').count()==1
            assert p.locator('#fcLogits .target').count()==1
            assert p.evaluate("getComputedStyle(document.querySelector('#fcLogits .miss'),'::before').height==='30px'")
            p.screenshot(path='generated/fc-classify-error.png')
            p.locator('#fcWindow').press('End')
            assert '30,141' in p.inner_text('#fcScopeNote')
            p.select_option('#fcOrder','blocked')
            p.locator('#fcHotspots button').first.click()
            assert p.evaluate("document.querySelector('#fcSource').selectionStart")>0
            p.select_option('#fcOrder','feeds')
        if name=='dense':
            assert '15,689' in p.inner_text('#fcMetrics')
            p.screenshot(path='generated/fc-dense-base.png')
            p.click('#fcTune')
            done()
            assert '15,574' in p.inner_text('#fcMetrics') and p.input_value('#fcWaves')=='3'
            p.click('#fcCandidates summary')
            assert p.locator('#fcCandidates tr').count()==9
            p.screenshot(path='generated/fc-tune.png')
            p.select_option('#fcPrecision','i8')
            p.fill('#fcM','19')
            p.fill('#fcN','17')
            p.click('#fcOptions button:not(#fcTune)')
            done()
            assert '323' in p.inner_text('#fcState') and 'INT32' in p.inner_text('#fcNotes')
        if name=='mlp':
            assert '3,953' in p.inner_text('#fcMetrics')
            assert p.input_value('#fcH')=='23'
            assert 'pack_bf16' in p.input_value('#fcSource')
            p.screenshot(path='generated/fc-mlp-base.png')
            p.click('#fcHost')
            done()
            assert '6,634' in p.inner_text('#fcCPU') and '4,072' in p.inner_text('#fcCPU')
            with p.expect_download() as ev:p.select_option('#fcExport','bfx2')
            assert ev.value.suggested_filename=='mlp.bfx2'
            p.screenshot(path='generated/fc-mlp-b32.png')
            p.click('#fcTune')
            done()
            assert '实测 4 个方案' in p.inner_text('#fcCandidates summary')
        if name=='float':
            assert '333' in p.inner_text('#fcMetrics') and '345' in p.inner_text('#fcMetrics')
            assert '1.4210855e-14' in p.inner_text('#fcValue')
            assert 'FP32' in p.inner_text('#fcProfile')
        if name=='polynomial':
            assert '256' in p.inner_text('#fcMetrics') and '336' in p.inner_text('#fcMetrics')
        if name in ['mixed','bfloat']:
            assert '132,653' in p.inner_text('#fcMetrics') and '98.81%' in p.inner_text('#fcMetrics')
            assert '2,097,152' in p.inner_text('#fcProfile')
            assert ('0.0260%' if name=='mixed' else '0.2118%') in p.inner_text('#fcNotes')
            pixels=p.evaluate("document.querySelector('#fcPlot').toDataURL()")
            p.click('#fcDiff')
            assert '误差' in p.inner_text('#fcCaption')
            assert pixels!=p.evaluate("document.querySelector('#fcPlot').toDataURL()")
            p.click('#fcPlot')
            cell=int(p.input_value('#fcIndex'))
            row,col=divmod(cell,128)
            assert row in [63,64] and col in [63,64]
            assert f'C[{row}, {col}]' in p.inner_text('#fcValue')
            p.screenshot(path='generated/fc-'+name+'-error.png')
            p.click('#fcDiff')
            assert f'C[{row}, {col}]' in p.inner_text('#fcValue')
        if name=='dispatch':
            assert '512' in p.inner_text('#fcState')
        p.screenshot(path='generated/fc-'+name+'.png')
    for ext in ['fox3','g7','bfg7','bin','json','csv']:
        with p.expect_download() as ev:p.select_option('#fcExport',ext)
        assert ev.value.suggested_filename=='vector.'+ext
    src=p.input_value('#fcSource')
    p.fill('#fcSource',src.replace('x * 3','x * 4'))
    p.press('#fcSource','Control+Enter')
    done(False)
    p.fill('#fcSource','kernel void test() {\\n i32 a = lane_id();\\n}'.replace('\\n','\n'))
    p.click('#fcRun')
    p.wait_for_function("document.querySelector('#fcState').dataset.kind==='error'")
    assert '第 2 行' in p.inner_text('#fcState')
    p.click('#fcReset')
    done()
    p.select_option('#fcPreset','mlp')
    done()
    for w,h in [(1440,800),(1200,680),(980,730),(890,650),(870,630),(768,920),(512,800),(390,840),(320,620)]:
        p.set_viewport_size({'width':w,'height':h})
        for mode in ['asm','lanes','profile']:
            p.click('[data-fc='+mode+']')
            assert p.evaluate("['#fcLab','.fcBody','.fcBar','.fcTools','.fcHead','#fcOptions','#fcProfile','.fcStages','.fcHotspots'].every(s=>Array.from(document.querySelectorAll(s)).every(e=>e.scrollWidth<=e.clientWidth+1))"),(w,h,mode)
        if w==390:
            p.evaluate("document.querySelector('#fcLab').scrollTop=0")
            p.screenshot(path='generated/fc-mobile.png')
    p.click('#fcClose')
    p.click('#openG7')
    p.click('#g7Fox')
    done()
    p.click('#fcClose')
    assert p.is_visible('#g7Lab') and not errors,errors
    print('PASS Fox Compute twelve RTL demos, library controls, full profile, source map, exports, edit, diagnostics and 27 responsive layouts')
    browser.close()
