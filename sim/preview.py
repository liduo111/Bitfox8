"""Render a contact sheet of paired frames directly from the offline app."""
from pathlib import Path
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome',headless=True)
    pg=b.new_page(viewport={'width':740,'height':760},device_scale_factor=2)
    pg.add_init_script('window.requestAnimationFrame=f=>1')
    pg.goto(Path('generated/Bitfox8-V3.html').resolve().as_uri())
    pg.evaluate('''()=>{
      const sheet=document.createElement('article');
      sheet.id='contact';
      sheet.innerHTML='<div class="lab">●　JavaScript <em>CANVAS / RGB888</em></div><div class="lab hw">●　Verilog PPU <em>V3 / RGB565</em></div>';
      for(let id=0;id<3;id++){
        boot(id);
        if(id===2){
          auto=false;
          for(let i=0;i<2;i++){tap=2;advance();advance()}
        }
        const n=[13,32,26][id];
        while(m[12]<n)advance();
        for(const c of [canvas,rtl]){
          const f=document.createElement('canvas');
          f.width=320;f.height=192;f.getContext('2d').drawImage(c,0,0);
          sheet.appendChild(f);
        }
      }
      el('#machine').hidden=true;document.body.appendChild(sheet);
    }''')
    pg.add_style_tag(content='''
    body{padding:0;margin:0}
    #contact{display:grid;grid-template-columns:320px 320px;padding:15px 16px 16px;gap:10px 12px;
      background:#171f22;font:600 14px "Microsoft YaHei UI",sans-serif}
    #contact canvas{border-radius:4px}
    #contact .lab{color:#ffae79;padding-bottom:3px}
    #contact .hw{color:#85e8bf}
    #contact em{color:#b7c5c7;float:right;font:12px/20px Consolas,monospace}
    ''')
    pg.locator('#contact').screenshot(path='generated/Bitfox8-V3-preview.png')
    b.close()
