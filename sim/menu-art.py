"""Regenerate the two texture pages and the switch tiles with local Chrome."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import base64
with sync_playwright() as p:
    b=p.chromium.launch(channel='chrome',headless=True)
    page=b.new_page()
    data=page.evaluate(Path('sim/menu-art.js').read_text(encoding='utf8'),{
        'covers':[base64.b64encode(Path(f'site/cover{i}.565').read_bytes()).decode() for i in range(6)],
        'fox':Path('site/fox.svg').read_text(encoding='utf8')})
    b.close()
for name,k,n,d in [('menu','atlas',127104,2),('colors','palette',256,4)]:
    assert len(data[k])==n
    Path(f'rtl/{name}.mem').write_bytes(''.join(f'{v:0{d}x}\n' for v in data[k]).encode())
