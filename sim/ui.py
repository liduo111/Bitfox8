from playwright.sync_api import sync_playwright
from pathlib import Path
import sys
target=sys.argv[1] if len(sys.argv)>1 else 'generated/Bitfox8-V6.9.html'
html=target if target.startswith('https://') else Path(target).resolve().as_uri()
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome',headless=True)
    pg=b.new_page(viewport={'width':1280,'height':800})
    errors=[]
    pg.on('pageerror',lambda e:errors.append(str(e)))
    pg.goto(html,timeout=60000)
    assert pg.inner_text(".version")=="V6.9"
    def snap(name):
        pg.screenshot(path='generated/'+name+'.png',full_page=True)
    def point(x,y):
        r=pg.locator('#lcd').bounding_box()
        pg.mouse.click(r['x']+x*r['width']/320,r['y']+(24+y)*r['height']/240)
    def press(key,cond):
        pg.keyboard.press(key)
        wait(cond)
    def wait(cond):
        try:pg.wait_for_function('queue.length===0&&('+cond+')',timeout=9000)
        except Exception:
            print(cond,pg.evaluate('[...m.slice(0,7),document.activeElement.id,!!document.querySelector("dialog[open]"),queue]'),errors)
            raise
    def click(s):pg.locator(s).click(timeout=9000)
    snap('main')
    assert not errors,errors
    for w,h in [(1366,768),(920,768),(768,1024),(390,844),(320,700)]:
        pg.set_viewport_size({'width':w,'height':h})
        print(w,pg.evaluate('[document.body.scrollWidth,document.body.scrollHeight,$(".area").scrollWidth,$(".area").clientWidth]'))
        assert pg.evaluate('document.documentElement.scrollWidth<=innerWidth'),w
        snap(str(w))
    pg.set_viewport_size({'width':1280,'height':800})
    press('ArrowLeft','m[1]===6')
    press('Enter','m[2]===1')
    snap('setup')
    press('Enter','m[3]===0')
    point(120,90);wait('m[3]===2')
    point(120,123);wait('m[3]===6')
    press('Escape','m[2]===0')
    point(144,90);wait('m[0]===1&&m[5]===0')
    press('Space','m[4]===1')
    before=pg.evaluate('m[14]')
    pg.wait_for_timeout(280)
    assert before==pg.evaluate('m[14]')
    click('[data-key="8"]');wait('m[0]===3&&m[1]===1&&m[3]===6')
    click('#reset');wait('m[3]===1&&m[1]===0')
    press('Enter','m[0]===0')
    pg.wait_for_function('m[14]>=13')
    snap('road')
    press('Space','m[4]===1')
    frame=pg.evaluate('m[14]')
    click('#bus')
    assert 'SHOW' in pg.inner_text('#busDetail')
    snap('bus-game')
    click('[data-bus=shader]')
    assert '提交长度' in pg.inner_text('#busDetail')
    assert pg.evaluate('busRows.length===11 && busRows.every(r=>r.id===2&&!r.err)')
    snap('bus-shader')
    click('[data-bus=dma]')
    assert '8/8' in pg.inner_text('#busStory')
    assert pg.evaluate('busRows.filter(r=>r.id===1).length')==16
    snap('bus-dma')
    click('#busPrev')
    with pg.expect_download() as d:
        click('#busSave')
    assert 'DMA,W,0x10000040' in d.value.path().read_text()
    click('[data-bus=fault]')
    assert 'DECERR' in pg.inner_text('#busDetail')
    for width in [320,390,1280]:
        pg.set_viewport_size({'width':width,'height':800})
        assert pg.evaluate('fabric.scrollWidth<=fabric.clientWidth'),width
    pg.keyboard.press('Escape')
    assert frame==pg.evaluate('m[14]')
    print('PASS V5.5 frame trace, isolated DMA, CSV, error responses and state preservation')
    assert pg.evaluate("paths.value==='56' && speed[0]*10<m[17] && speed[2]===7680 && speed[10]===0")
    assert pg.evaluate('fastOut.every((c,i)=>gpuOut[i]===c)')
    for pair,left,right in [('p5','PPU','V5'),('p6','PPU','V6'),('56','V5','V6')]:
        pg.locator('#compareMode').select_option(pair)
        assert [pg.inner_text(sel) for sel in ['#leftName','#rightName']]==[left,right]
    click('#openMesh')
    assert pg.evaluate('geo.open && pose.id==="fox" && geoStats[15]===106 && geoStats[14]>0')
    pg.evaluate('document.activeElement.blur()')
    snap('mesh')
    click('#orbit')
    pg.wait_for_function('spinning && Number(yaw.value)!==pose.yaw')
    click('#orbit')
    click('#homePose')
    r=pg.locator('#geoView').bounding_box()
    pg.mouse.move(r['x']+70,r['y']+40)
    pg.mouse.down()
    pg.mouse.move(r['x']+130,r['y']+60,steps=3)
    pg.mouse.up()
    pg.wait_for_function('!geoDirty && yaw.value!=pose.yaw && pitch.value!=pose.pitch')
    click('[data-model=chip]')
    assert pg.evaluate('pose.words.length===992 && geoStats[15]>=240')
    snap('silicon')
    click('[data-mat=z]')
    assert pg.evaluate('material.disabled && geoRGB[0]===0')
    snap('depth')
    click('[data-mat=raw]')
    pg.locator('#meshProgram').select_option('pulse')
    assert pg.evaluate('geoStats[6]===7680')
    pg.locator('#meshProgram').select_option('identity')
    click('[data-model=cross]')
    pg.evaluate('window.orig=geoRGB.slice()')
    click('#reverse')
    assert pg.evaluate('orig.every((v,i)=>v===geoRGB[i]) && geoStats[14]>0')
    click('#depthTest')
    pg.evaluate('window.orig=geoRGB.slice()')
    click('#reverse')
    assert pg.evaluate('orig.reduce((n,v,i)=>n+(v!==geoRGB[i]),0)===3277 && !geoStats[14]')
    with pg.expect_download() as photo:
        click('#saveMesh')
    assert photo.value.path().read_bytes()[:8]==bytes.fromhex('89504E470D0A1A0A')
    def obj(text):
        pg.locator('#objFile').set_input_files({'name':'sample.obj','mimeType':'text/plain','buffer':text.encode()})
    obj('v 1 1 1\nf 1 1 3')
    pg.wait_for_function("$('#meshNote').classList.contains('err')")
    assert pg.evaluate("pose.id==='cross'")
    obj('v -1 1 0\nv -1 -1 0\nv 1 -1 0\nv 1 1 0\nf 1 2 -2 -1')
    pg.wait_for_function("pose.id==='local' && geoStats[15]===2")
    with pg.expect_download() as mesh:
        click('#meshData')
    assert [int(line,16) for line in mesh.value.path().read_text().splitlines()]==pg.evaluate('pose.words')
    for w in [320,390,537,681,768,1280]:
        pg.set_viewport_size({'width':w,'height':800})
        assert pg.evaluate('geo.scrollWidth<=geo.clientWidth'),w
    pg.keyboard.press('Escape')
    assert pg.evaluate('(!geo.open && !spinning)') and frame==pg.evaluate('m[14]')
    print('PASS V6 drag, orbit, mesh selection, per-pixel depth, order reversal, dual pass, OBJ input, MEM/PNG export, mobile layout and game isolation')
    click('#openShader')
    assert pg.evaluate('shaderLab.open && compiled.words.length===0')
    click('[data-look=pulse]')
    assert pg.evaluate('compiled.words.length===8 && shadeStats[6]===7680 && speed[10]===0')
    snap('shader-lab')
    click('.sample')
    x=pg.evaluate('px6')
    pg.keyboard.press('ArrowRight')
    assert pg.evaluate('px6')==x+1 and pg.locator('.regRow').count()==10
    click('#rawSwitch')
    assert pg.evaluate('viewRaw')
    pg.locator('#source6').fill('BAD A B')
    click('#compileLook')
    assert pg.locator('#useLook').is_disabled() and '第 1 行' in pg.inner_text('#compileLog')
    pg.locator('#source6').fill('MOV A #00FF00')
    pg.keyboard.press('Control+Enter')
    assert pg.evaluate("compiled.words[0]===0x118007e0 && shadeRGB[0]===0x7e0")
    with pg.expect_download() as asm:
        click('#saveLook')
    exported=asm.value.path().read_text(encoding='utf8')
    assert '118007E0' in exported and pg.evaluate('v=>ShaderISA.compile(v).words',exported)==[0x118007e0]
    click('[data-look=pulse]')
    for w in [320,390,768,1280]:
        pg.set_viewport_size({'width':w,'height':800})
        assert pg.evaluate('shaderLab.scrollWidth<=shaderLab.clientWidth'),w
    assert frame==pg.evaluate('m[14]')
    click('#useLook')
    frame+=1
    wait(f'm[4]===1&&m[14]==={frame}&&speed[6]===7680&&speed[10]>0')
    snap('programmed')
    click('#openShader')
    click('[data-look=identity]')
    click('#useLook')
    frame+=1
    wait(f'm[4]===1&&m[14]==={frame}&&speed[10]===0&&speed[6]===0')
    print('PASS V6 three render paths, pixel probe, error feedback, assembly export and reassembly, AXI submit, next-frame shader and bypass')
    click('#one')
    wait(f'm[4]===1&&m[14]==={frame+1}')
    for mode in ['gpu','ppu','delta','wipe','pair']:
        click(f'button[data-view="{mode}"]')
        assert pg.evaluate("document.body.dataset.view")==mode
        if mode=='wipe':
            pg.locator('#wipe').fill('38')
            assert pg.evaluate("getComputedStyle($('.screen')).getPropertyValue('--cut')")=='38%'
            snap('wipe')
    assert pg.evaluate('m[14]')==frame+1
    click('#inspectGPU')
    assert pg.locator('#packets tr').count()==pg.evaluate('m[18]')
    assert 'PRESENT' in pg.inner_text('#packets')
    snap('inspector')
    page_id=pg.evaluate('m[6]')
    pg.locator('#memSource').select_option(label='PPU')
    assert pg.evaluate(f"$('#g{page_id}').toDataURL()===$('#page{page_id}').toDataURL()")
    pg.locator('#memSource').select_option(label='V5')
    memory5=pg.evaluate(f"$('#g{page_id}').toDataURL()")
    pg.locator('#memSource').select_option(label='V6')
    assert memory5==pg.evaluate(f"$('#g{page_id}').toDataURL()")
    assert pg.evaluate(f"$('#g{page_id}').toDataURL()!==$('#page{page_id}').toDataURL()")
    click('#gpuDialog [data-close]')
    click('#probe')
    pg.locator('#probeMode').select_option(label='V5')
    pg.locator('#probeMode').select_option(label='V6')
    assert pg.evaluate('probeGPU===2')
    click('[data-pos="680,242"]')
    assert pg.inner_text('#flags')=='0 / 0 / 1'
    snap('signal')
    pg.keyboard.press('Escape')
    pg.wait_for_function('!$("#scope").open')
    press('Space','m[4]===0')
    press('ArrowRight','m[5]===0')
    press('Escape','m[0]===3')
    point(272,80);wait('m[0]===2')
    click('#code')
    pg.locator('#unit').select_option('menu.asm')
    assert 'STA BANK' in pg.inner_text('#source')
    pg.locator('#unit').select_option('CPU 执行记录.txt')
    assert 'SHOW' in pg.inner_text('#source')
    pg.keyboard.press('Escape')
    assert not errors,errors
    press('Escape','m[0]===3')
    for name,x,bank in [('sky',55,4),('guard',155,5)]:
        point(x,140);wait(f'm[0]==={bank}')
        snap(name)
        assert pg.evaluate('m[21]>30000')
        click('#art');wait('m[22]===1&&m[21]>0&&m[21]<9000')
        if bank==4:
            snap('shared')
            for w in [320,390,768,1280]:
                pg.set_viewport_size({'width':w,'height':800})
                assert pg.evaluate('document.documentElement.scrollWidth<=innerWidth'),w
        click('#art');wait('m[22]===0')
        press('ArrowRight','m[5]===0')
        press('Space','m[4]===1')
        press('Escape',f'm[0]===3&&m[1]==={bank-1}')
    # Play a deterministic losing flight and retry using real browser input.
    point(55,140);wait('m[0]===4')
    pg.evaluate("""() => {
        step(1,1);
        for(let i=0;i<500&&!m[16];i++)step(0,1);
    }""")
    wait('m[16]===2')
    assert pg.inner_text('#act')=='重玩'
    snap('result')
    press('Enter','m[0]===4&&!m[16]&&!m[4]&&m[5]')
    press('Escape','m[0]===3&&m[1]===3')
    point(265,17);wait('m[2]===1')
    assert not errors,errors
    print('PASS V5/V6 views, single frame, shared art, inspector, GPU probe, launcher, settings, 5 games, results, retry, pause, back, preferences, reset, probe, assembly trace')
    b.close()
