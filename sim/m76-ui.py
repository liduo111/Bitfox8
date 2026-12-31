"""Exercise M76's public controls, per-cycle downloads and layout offline or on Pages."""
import csv
import io
import json
from pathlib import Path
import sys
import subprocess
import tempfile

from playwright.sync_api import sync_playwright

target = sys.argv[1] if len(sys.argv)>1 else 'generated/Bitfox8-V8.0.html'
offline = not target.startswith('https://')
url = Path(target).resolve().as_uri() if offline else target
url += '&' if '?' in url else '?'
ref = json.loads(Path('generated/m76-results.json').read_bytes())
with sync_playwright() as pw:
    browser = pw.chromium.launch(channel='chrome', headless=True, args=['--mute-audio'])
    page = browser.new_page(viewport={'width':1470,'height':1050}, offline=offline)
    page.set_default_timeout(35000)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    runs = []
    def ready(clock=None):
        page.wait_for_function("""document.querySelector('#m76Lab').open &&
            (!document.querySelector('#m76Csv').disabled ||
            document.querySelector('#m76State').className==='error')""",timeout=90000)
        status = page.inner_text('#m76State')
        assert not errors and '通过' in status,(status,errors)
        n = int(page.get_attribute('#m76Seek','max'))+1
        assert clock is None or n==clock,(clock,n)
        assert f'{n:,}' in status
        assert len(page.locator('#m76Stats>div').all())==4
        assert page.locator('#m76Banks span').count()==16
        assert 'NaN' not in page.inner_text('#m76Lab')
        runs.append(n)
        return n

    def fits():
        result = page.evaluate("""() => {
            const d=document.querySelector('#m76Lab'), problems=[];
            for(const a of d.querySelectorAll('.m76shell,button,.m76player,#m76Stats>div,#m76Options,.m76probe,.m76bottom,section,.m76nav')){
              if(a.clientWidth&&a.scrollWidth>a.clientWidth+2)problems.push([a.id||a.className,a.clientWidth,a.scrollWidth]);
            }
            if(d.scrollWidth>d.clientWidth+2||d.clientWidth>innerWidth)problems.push([d.clientWidth,d.scrollWidth]);
            return problems;
        }""")
        assert not result, (page.viewport_size,result)

    def tab(name,clocks=None):
        page.click('[data-mpage="'+name+'"]')
        if name!='bench':ready(clocks)
        fits()

    def choose(key,value,clocks=None):
        page.select_option('#m76-'+key,str(value))
        ready(clocks)

    def export(selector):
        with page.expect_download() as data:page.click(selector)
        return data.value.path().read_bytes()

    page.goto(url+'lab=memory&tab=joint',timeout=120000)
    ready(ref['concurrent'][0]['joint_window'])
    fits()
    assert page.inner_text('.version')=='V8.0'
    if offline:
        page.evaluate("document.activeElement.blur()")
        page.screenshot(path='generated/m76-lab.png')
    a=json.loads(export('#m76Json'))
    assert a['page']=='joint' and a['model']=='m76'
    assert a['settings']=={'rows':16} and a['summary']['verified']==262144
    trace=export('#m76Csv')
    with tempfile.TemporaryDirectory() as wd:
        base=Path(wd)
        saved=base/'saved.json'
        saved.write_bytes(json.dumps(a).encode())
        subprocess.run(['node','tools/m76.cjs',saved,'-o',base/'replay'],check=True)
        assert (base/'replay.csv').read_bytes()==trace
    rows=list(csv.DictReader(io.StringIO(trace.decode())))
    s=a['summary']
    assert len(rows)==s['clocks'] and all(int(r['clock'])==i for i,r in enumerate(rows))
    assert sum(int(r['activity'],16)&255==255 for r in rows)==s['workers']==607
    assert sum(int(r['bank_r'])==int(r['bank_w'])==255 for r in rows)==s['counts']['saturated']==152
    for suffix,key in [('r','readBytes'),('w','writeBytes')]:
        assert sum(int(r['bank_'+suffix]).bit_count()*16 for r in rows)==s[key]
    page.select_option('#m76Zoom','0')
    page.click('#m76Peak')
    assert page.locator('#m76Banks .mr,#m76Banks .mw').count()==16
    pos=int(page.input_value('#m76Seek'))
    page.click('#m76Next')
    assert int(page.input_value('#m76Seek'))==pos+1
    page.click('#m76Prev')
    assert int(page.input_value('#m76Seek'))==pos
    page.click('#m76Play')
    page.wait_for_function("p=>+document.querySelector('#m76Seek').value>p",arg=pos)
    page.click('#m76Play')
    page.select_option('#m76Zoom','1')
    page.click('#m76Trace')
    idx=int(page.input_value('#m76Seek'))
    assert 3300<idx<5300
    for cls,k in [('.mr','bank_r'),('.mw','bank_w')]:
        assert page.locator('#m76Banks '+cls).count()==int(rows[idx][k]).bit_count()
    page.click('#m76Source')
    page.select_option('#m76File','bf_m76_bank.v')
    assert export('#m76Save')==Path('rtl/bf_m76_bank.v').read_bytes().replace(b'\r\n',b'\n')
    page.click('#m76Source')
    choose('rows',32,ref['concurrent'][1]['joint_window'])
    print('PASS R16 and R32, full trace vs hardware counters, snapshots, playback, source download',flush=True)
    h=ref['transfer'][-1]
    tab('copy',h['wide_window'])
    for key in ('narrow','tile','axi'):
        choose('path',key,h[('axi128' if key=='axi' else key)+'_window'])
    choose('bytes',128,ref['transfer'][0]['axi128_window'])
    choose('path','tile',2)
    page.select_option('#m76Zoom','16')
    page.click('#m76Next')
    page.click('#m76Prev')
    assert page.input_value('#m76Seek')=='0'
    tab('stride',138)
    choose('pitch',16,138)
    choose('paired','false',141)
    choose('pitch',512,ref['stride'][-1]['m76_window'])
    tab('cache')
    for key,v in [('lines','16'),('cache','false'),('traffic','false'),('lines','512'),('cache','true')]:
        choose(key,v)
        a=json.loads(export('#m76Json'))
        cfg,s=a['settings'],a['summary']
        test=next(b for b in ref['cache'] if b['lines']==cfg['lines'] and
                  b['levels']==2*cfg['cache'] and b['traffic']==int(cfg['traffic']))
        assert [s['l1'],s['l2'],s['scalar']]==[test[k] for k in ('l1','l2','last_done')]
    tab('ddr')
    choose('latency',768)
    choose('stalls',40)
    choose('duplex','true')
    choose('latency',24)
    choose('stalls',0)
    print('PASS narrow / wide DMA and full duplex, dual submit, cache bypass and DDR latency',flush=True)
    tab('flow',2673)
    choose('duplex','false',3669)
    choose('rows',16,3972)
    choose('task','matrix',2364)
    choose('route','ddr',3774)
    choose('route','axi',8356)
    choose('route','tile',2917)
    page.evaluate("""() => {
      const r=document.querySelector('#m76Run');r.click();r.click();
    }""")
    assert '已停止' in page.inner_text('#m76State')
    page.click('#m76Run')
    ready(2917)
    tab('gpu',9556)
    choose('kernel','panels-once',9649)
    choose('kernel','panels',9589)
    choose('task','2000',31803)
    tab('boot',28173)
    choose('jobs',1)
    choose('peers',0)
    page.click('#m76Source')
    assert page.input_value('#m76File')=='m76.fox2'
    page.click('#m76Source')
    choose('program','fields',3044)
    assert page.is_visible('#m76Picture') and '683' in page.inner_text('#m76Stats')
    assert page.evaluate("""()=>{
      const rgb=id=>document.getElementById(id).getContext('2d').getImageData(0,0,159,96).data;
      const a=rgb('m76Input'),b=rgb('m76Output'),stride=159*4;
      let diff=0;
      for(let y=0;y<96;y++)for(let x=0;x<stride;x++){
        if(b[stride*y+x]!==a[stride*((y>>1)+48*(y&1))+x])return false;
        diff+=a[stride*y+x]!==b[stride*y+x];
      }
      return diff>20000;
    }"""
    )
    page.locator('#m76Input').click(position={'x':6,'y':1})
    assert page.input_value('#m76Line')=='0' and '0x00000F80' in page.inner_text('#m76From')
    page.focus('#m76Line')
    page.keyboard.press('End')
    assert '行 95' in page.inner_text('#m76To') and '行 95' in page.inner_text('#m76From')
    page.click('#m76Source')
    assert page.input_value('#m76File')=='fields.fox2'
    page.click('#m76Source')
    choose('latency',768)
    choose('stalls',40)
    choose('latency',24)
    choose('stalls',0,3044)
    print('PASS B32 interleaving, 15,264 pixel matches, row addresses and external stalls',flush=True)
    print('PASS N75 flow and sequential paths, Fox 3 kernel selection, Fox 2 firmware and cancellation',flush=True)
    tab('bench')
    assert page.locator('#m76Tables table').count()==4
    assert '42,742' in page.inner_text('.m76scale') and 'R16 领先' in page.inner_text('.m76scale')
    page.select_option('#m76Bandwidth','1')
    assert '40,339' in page.inner_text('.m76scale')
    page.select_option('#m76Metric','density')
    assert 'NaN' not in page.inner_text('.m76scale')
    assert '1392' in page.inner_text('#m76Bench section:first-child')
    for key in ['transfer','cache','stride','workloads','cpu','ddr','concurrent','async','area','sweep']:
        p=Path('reports/m76-'+key+'.csv')
        if not p.exists():raise ValueError('missing reference '+str(p))
        assert export('#m76Tables button:text-is("'+key+'")')==p.read_bytes().replace(b'\r\n',b'\n')
    print('PASS all report downloads',flush=True)
    layouts=0
    for name in ['joint','copy','stride','cache','ddr','flow','gpu','boot','bench']:
        tab(name)
        for w in (320,375,414,590,768,900,901,1050,1150,1366,1920):
            page.set_viewport_size({'width':w,'height':820})
            fits()
            layouts+=1
    page.keyboard.press('Escape')
    page.wait_for_selector('#m76Lab',state='hidden')
    page.goto(url+'lab=memory&tab=flow&rows=32&task=matrix&route=flow',timeout=120000)
    ready(1626)
    page.click('#m76Close')
    page.wait_for_selector('#m76Lab',state='hidden')
    page.click('#openM76')
    ready(1626)
    page.click('#m76Close')
    page.goto(url+'lab=memory&tab=invalid&rows=3',timeout=120000)
    ready(9306)
    assert not errors,errors
    browser.close()
    print('PASS',layouts,'layouts,',len(runs),'checked runs, deep links and zero page errors')
