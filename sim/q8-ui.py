"""Exercise real offline (or deployed) Q8 execution, traces and both launchers."""
import argparse
import json
import hashlib
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
GEN=ROOT/'generated'
REF=json.loads((ROOT/'reports/q8-bench.json').read_bytes())
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--url',help='optional public site root, ending in /')
parser.add_argument('--release',default='8.1.0')
opts=parser.parse_args()
lab=(opts.url+'q8.html' if opts.url else (GEN/'Bitfox8-V8.1-quad.html').as_uri())+'?v='+opts.release+'&'
home=(opts.url if opts.url else (GEN/'Bitfox8-V8.1.html').as_uri())+'?v='+opts.release+'&'
errors=[]


def ready(ui,kind='done'):
    ui.locator('#state[data-type="'+kind+'"], #state[data-type="fail"]').wait_for(state='attached')
    actual=ui.locator('#state').get_attribute('data-type')
    assert actual==kind,(actual,ui.locator('#notice').text_content())


def btn(where,key):
    where.locator(key).click()


def get(key):
    with page.expect_download() as event:
        btn(page,key)
    return Path(event.value.path()).read_bytes()


def check_run(ui,name,cores,expected=None):
    ready(ui)
    text=ui.locator('#summary .pair b').first.inner_text().replace(',','')
    clock=expected if expected is not None else REF[name]['runs'][cores-1]['clocks']
    assert int(text)==clock,(name,cores,text,clock)
    assert ui.locator('#cores .core:not(.off)').count()==cores
    assert ui.locator('#team [aria-pressed=true]').inner_text()==str(cores)
    assert 'NaN' not in ui.locator('#live').inner_text()


def select(task):
    btn(page,'[data-task="'+task+'"]')
    ready(page)


def geometry():
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    assert page.evaluate("""()=>[...document.querySelectorAll("button:enabled")].every(
       b=>b.offsetWidth===0||b.clientWidth+2>=b.scrollWidth)""")


def canvas():
    # A checked result alone would miss a collapsed canvas, missing rows
    # or a renderer that paints only one owner.
    page.wait_for_function("""()=>document.querySelector('#screen').clientWidth>100""")
    return page.locator('#screen').evaluate("""c=>{
      const ctx=c.getContext('2d'),pix=ctx.getImageData(0,0,c.width,c.height).data;
      const counts=[0,0,0,0],hues=[0,0,0,0];
      for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
        const p=4*(y*c.width+x),r=pix[p],g=pix[p+1],b=pix[p+2];
        if(pix[p+3]&&Math.max(r,g,b)>70){
          counts[(y>=c.height/2?2:0)+(x>=c.width/2?1:0)]++;
          if(g>r&&g>b)hues[0]++;
          else if(b>r&&b>g)hues[2]++;
          else if(r>b&&g>r*.75)hues[3]++;
          else if(r>g*1.2)hues[1]++;
        }
      }
      return {counts,hues,total:c.width*c.height}
    }""")


with sync_playwright() as pw:
    browser=pw.chromium.launch(channel='chrome',headless=True,args=['--mute-audio'])
    page=browser.new_page(offline=not opts.url,viewport={'width':1320,'height':950},accept_downloads=True)
    page.on('pageerror',lambda e:errors.append(str(e)))
    page.set_default_timeout(75000)
    page.goto(lab+'task=matrix')
    check_run(page,'matrix',4)
    geometry()
    state=canvas()
    assert min(state['counts'])>state['total']*.035 and min(state['hues'])>1250,state
    record=json.loads(get('#save'))
    assert record['stats']==REF['matrix']['runs'][3]
    assert record['owners'].count(4)==4096 and len(record['ticks'])==16384
    assert all(0<t<=39235 for t in record['ticks'])
    btn(page,'#compare')
    ready(page)
    assert json.loads(get('#save'))['control']==REF['matrix']['runs'][0]
    btn(page,'[data-mode=values]')
    btn(page,'#play')
    page.wait_for_function('Number(document.querySelector("#cursor").value)<39235')
    btn(page,'#play')
    page.locator('#cursor').press('End')
    btn(page,'[data-view=trace]')
    btn(page,'#dot')
    assert 'VFIRST' in page.locator('#decode').inner_text() or 'VDOT' in page.locator('#decode').inner_text()
    page.locator('#from').fill('39000')
    btn(page,'#capture')
    ready(page)
    trace=json.loads(get('#dump'))['frames']
    assert trace[0]['t']==39000 and trace[-1]['t']==39234
    assert any(f['bar']==15 for f in trace)
    btn(page,'[data-view=code]')
    assert 'VST' in page.locator('#listing').inner_text()
    assert hashlib.sha256(get('#binary')).hexdigest()==REF['matrix']['image']
    assert get('#saveFox')==(ROOT/'site/panels.fox4').read_bytes()
    print('PASS matrix rendering, full readback, single-core control, PC trace, source and BFX2',flush=True)
    btn(page,'[data-view=live]')
    page.locator('#wide').select_option('2')
    check_run(page,'matrix',4,138362)
    page.locator('#plan').select_option('clocks')
    check_run(page,'matrix',4,62288)
    assert json.loads(get('#save'))['desc']=='stripe:7-2'
    btn(page,'#compare')
    ready(page)
    other=json.loads(get('#save'))
    assert other['control']['cores']==1 and other['controlOrigin']=='live'
    page.locator('#wide').select_option('4')
    check_run(page,'matrix',4,38983)
    page.locator('#plan').select_option('cold')
    check_run(page,'matrix',4)
    btn(page,'#team button:nth-child(3)')
    check_run(page,'matrix',3)
    btn(page,'#team button:nth-child(4)')
    check_run(page,'matrix',4)
    select('digits')
    check_run(page,'digits',4)
    btn(page,'#probe button')
    assert 'BXF9  /  0' not in page.locator('#probe').text_content()
    neural=json.loads(get('#save'))
    assert neural['stats']['correct']==1984 and len(neural['hidden'])==48000
    page.locator('#param').select_option('1')
    check_run(page,'one',4)
    select('latency')
    check_run(page,'latency',4)
    layer=json.loads(get('#save'))
    assert len(set(layer['hiddenOwners']))==4
    assert len(layer['hiddenTicks'])==6 and max(layer['hiddenTicks'])<min(layer['ticks'][:10])
    for _ in range(10):
        page.locator('#screen').press('ArrowRight')
    assert '激活值 0' in page.locator('#probe').inner_text()
    for step in [-1,0]:
        page.eval_on_selector('#cursor',"""(el,n)=>{
          el.value=n;el.dispatchEvent(new Event('input'))
        }""",layer['hiddenTicks'][0]+step)
        text=' '.join(page.locator('#probe .kv').all_text_contents())
        assert ('H'+str(layer['hiddenOwners'][0]-1) in text)==(step==0),text
        if step==0:
            assert str(layer['hiddenTicks'][0]) in text
    print('PASS hidden layer appears on each packed store before the first score',flush=True)
    select('signal')
    check_run(page,'signal',4)
    btn(page,'[data-view=trace]')
    btn(page,'#hot')
    assert len(set(page.locator('#decode td:nth-child(2)').all_text_contents()))>1
    btn(page,'[data-view=live]')
    select('team')
    check_run(page,'team',4)
    for n in [0,1,3,4]:
        page.locator('#wide').select_option(str(n))
        ready(page)
        data=json.loads(get('#save'))
        assert data['raw'][0]==10416 and data['wide']==n
    for n in [1,2,3]:
        page.locator('#wide').select_option('h'+str(n))
        check_run(page,'team',n)
        assert page.locator('#team button:disabled').count()==4-n
        current=json.loads(get('#save'))
        assert current['physical']==current['cores']==n
        assert page.locator('#chipLabel').inner_text().startswith(str(n))
    page.locator('#wide').select_option('4')
    check_run(page,'team',4)
    print('PASS physical 1P, 2P, 3P and 4P models, worker limits and exports',flush=True)
    print('PASS five real core mixes, tuned programs, 2000 predictions, single image and sections',flush=True)
    select('custom')
    assert json.loads(get('#save'))['raw'][0]==5050
    btn(page,'[data-view=code]')
    assert page.locator('#source').is_editable()
    page.locator('#source').fill('void main(){ parallel for(u32 i=0;i<8;i++) break; }')
    btn(page,'#compile')
    ready(page,'fail')
    assert page.locator('#binary').is_disabled()
    btn(page,'#run')
    ready(page,'fail')
    assert page.locator('#source').is_visible()
    page.locator('#source').fill('void main(){shared_set(4*thread_id(),thread_id()+42);}')
    btn(page,'#run')
    ready(page)
    assert json.loads(get('#save'))['raw'][:4]==[42,43,44,45]
    btn(page,'[data-view=code]')
    page.locator('#source').fill('void main(){while(1){}}')
    btn(page,'#run')
    btn(page,'#run')
    assert page.locator('#state').get_attribute('data-type')=='idle'
    select('fractal')
    check_run(page,'fractal',4)
    assert len(set(json.loads(get('#save'))['raw']))>35
    btn(page,'#locale')
    assert page.locator('html').get_attribute('lang')=='en'
    for width in [1350,1000,850,620,440,390,360,320]:
        page.set_viewport_size({'width':width,'height':860})
        geometry()
    btn(page,'[data-view=results]')
    assert page.locator('#scale tbody tr').count()==7
    assert page.locator('#layouts tbody tr').count()==8
    assert page.locator('#compiler tbody tr').count()==5
    assert '4,403' in page.locator('#compiler').inner_text()
    page.locator('#maxDSP').fill('40')
    assert '2P' in page.locator('#fit').inner_text()
    assert '77,947' in page.locator('#fit').inner_text()
    page.locator('#maxBRAM').fill('24')
    assert '1P' in page.locator('#fit').inner_text()
    page.locator('#maxLC').fill('5')
    assert not page.locator('#fit button').count()
    btn(page,'#limitsOff')
    assert '38,983' in page.locator('#fit').inner_text()
    page.locator('#maxDSP').fill('56')
    assert '62,288' in page.locator('#fit').inner_text()
    btn(page,'#fit button')
    check_run(page,'matrix',4,62288)
    btn(page,'[data-view=results]')
    btn(page,'#limitsOff')
    btn(page,'[data-metric=cold]')
    assert '48,136' in page.locator('#scale').inner_text()
    for key in ['bench','area','search','scale']:
        name='design' if key=='search' else key
        assert get('#'+key+'Csv')==(ROOT/('reports/q8-'+name+'.csv')).read_bytes()
    page.locator('#trial').select_option('digits')
    btn(page,'#layouts tbody tr:first-child button')
    check_run(page,'digits',4)
    print('PASS editing, diagnostics, stop/restart, Q12, localization, small screens and all tables',flush=True)

    page.goto(home+'lab=quad&task=signal&cores=2&lang=en')
    labframe=page.frame_locator('#q8View')
    check_run(labframe,'signal',2)
    assert labframe.locator('html').get_attribute('lang')=='en'
    btn(labframe,'#exit')
    # postMessage and the dialog's close event arrive in separate tasks.
    page.locator('#q8Lab').wait_for(state='hidden')
    page.wait_for_function("document.activeElement.id==='openQ8'")
    for height in [540,768,915]:
        for w in [1920,1480,1440,1310,1110,950,893,845,720,610,412,390,352,320]:
            page.set_viewport_size({'width':w,'height':height})
            assert page.evaluate("""()=>{
              const head=document.querySelector('header'),b=document.querySelector('#openQ8').getBoundingClientRect();
              const name=document.querySelector('header h1').getBoundingClientRect();
              return head.scrollWidth<=head.clientWidth+1&&name.right<=b.left+1&&b.width>10;
            }"""),(w,height)
    btn(page,'#openQ8')
    check_run(labframe,'signal',2)
    btn(labframe,'#exit')
    btn(page,'#openM76')
    assert page.locator('#m76Lab').is_visible()
    assert not errors,errors
    browser.close()
    print('PASS console link, query settings, focus return, old lab and header widths',flush=True)
