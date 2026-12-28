from playwright.sync_api import sync_playwright
from pathlib import Path
import sys
target=sys.argv[1] if len(sys.argv)>1 else 'generated/Bitfox8-V4.1.html'
html=target if target.startswith('https://') else Path(target).resolve().as_uri()
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome',headless=True)
    pg=b.new_page(viewport={'width':1280,'height':800})
    errors=[]
    pg.on('pageerror',lambda e:errors.append(str(e)))
    pg.goto(html)
    def snap(name):
        pg.screenshot(path='generated/'+name+'.png',full_page=True)
    def point(x,y):
        r=pg.locator('#lcd').bounding_box()
        pg.mouse.click(r['x']+x*r['width']/320,r['y']+(24+y)*r['height']/240)
    def press(key,cond):
        pg.keyboard.press(key)
        wait(cond)
    def wait(cond):
        pg.wait_for_function('queue.length===0&&('+cond+')',timeout=3500)
    def click(s):pg.locator(s).click(timeout=3000)
    snap('main')
    assert not errors,errors
    for w,h in [(1366,768),(920,768),(768,1024),(390,844),(320,700)]:
        pg.set_viewport_size({'width':w,'height':h})
        print(w,pg.evaluate('[document.body.scrollWidth,document.body.scrollHeight,$(".area").scrollWidth,$(".area").clientWidth]'))
        snap(str(w))
    pg.set_viewport_size({'width':1280,'height':800})
    press('ArrowLeft','m[1]===5')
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
    click('#probe')
    click('[data-pos="680,242"]')
    assert pg.inner_text('#flags')=='0 / 0 / 1'
    snap('signal')
    pg.keyboard.press('Escape')
    pg.wait_for_function('!$("#scope").open')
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
    point(265,140);wait('m[2]===1')
    assert not errors,errors
    print('PASS browser launcher, settings, 5 games, results, retry, pause, back, preferences, reset, probe, assembly trace')
    b.close()
