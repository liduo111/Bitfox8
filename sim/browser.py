"""Offline browser smoke test for the paired display. Run from the project root."""
from pathlib import Path
import sys
from playwright.sync_api import sync_playwright
html=Path(sys.argv[1] if len(sys.argv)>1 else 'generated/Bitfox8-V3.html').resolve().as_uri()
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome',headless=True)
    pg=b.new_page(viewport={'width':1280,'height':800})
    errors=[]
    pg.on('pageerror',lambda exc:errors.append(str(exc)))
    pg.goto(html)
    pg.evaluate('setPlaying(false)')
    def snap(name):
        pg.screenshot(path=f'generated/{name}.png',full_page=True)
    def click(s):pg.locator(s).click(timeout=3000)
    for i in range(3):
        click('[data-cart="'+str(i)+'"]')
        assert pg.evaluate('m[12]')==1
        print('Scene',i,'first frame',pg.evaluate('[m[0],m[18],el("#mae").textContent,el("#diff").textContent]'))
        assert bytes(pg.evaluate('Array.from(new Uint8Array(pix.buffer,pix.byteOffset,pix.byteLength))'))==Path(f'generated/rtl{i}.bin').read_bytes()[:122880]
        pg.evaluate('for(let i=1;i<22;i++)advance()')
        pg.mouse.move(0,0)
        snap(['wide','moon','garden'][i])
        print('Scene',i,'22nd frame',pg.evaluate('[m[0],m[18],el("#mae").textContent,el("#diff").textContent]'))
    click('[data-cart="0"]')
    click('#next')
    assert pg.evaluate('m[12]')==2
    pg.keyboard.press('ArrowLeft')
    assert pg.evaluate('m[12]===3&&!auto')
    click('#auto')
    assert pg.evaluate('auto')
    click('[data-view="2"]')
    pg.locator('#delta').hover()
    snap('heat')
    assert pg.locator('#sample').is_visible()
    click('[data-view="1"]')
    pg.locator('#slider').focus()
    pg.keyboard.press('ArrowRight')
    assert pg.evaluate('slider.value')=='161'
    snap('wipe')
    click('[data-view="0"]')
    click('#bus')
    prev=pg.evaluate('m[0]')
    click('#step')
    assert pg.evaluate('m[0]')==prev+1
    snap('scope')
    click('#stepframe')
    assert pg.evaluate('m[12]')==4
    pg.keyboard.press('Escape')
    click('#files')
    pg.locator('#unit').select_option('bf_ppu.v')
    assert 'module bf_ppu' in pg.locator('#source').inner_text()
    pg.keyboard.press('Escape')
    click('[data-rate="0.5"]')
    click('#play')
    pg.wait_for_function('m[12]>=7',timeout=4000)
    pg.keyboard.press('Space')
    assert not pg.evaluate('playing')
    for w in (1366,1024,840,768,725,390,355):
        pg.set_viewport_size({'width':w,'height':844 if w<720 else 768})
        print(w,pg.evaluate('[document.body.scrollWidth,document.body.scrollHeight,el(".console").scrollWidth,el(".console").clientWidth]'))
        if w in [390,725,1366]:snap(str(w))
    assert not errors,errors
    print('PASS: local offline app, 3 scenes, Icarus first frames, controls, monitor and source viewer')
    b.close()
