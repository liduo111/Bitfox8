"""Bundle the offline demo from a compiled WASM netlist and local source files."""
from pathlib import Path
import base64,json
from os import chdir
chdir(Path(__file__).resolve().parent)
def read(path):
    return Path(path).read_text(encoding='utf-8')
def js(obj):
    return json.dumps(obj,ensure_ascii=False).replace('<',r'\u003c')
files={'使用说明.txt':read('site/guide.txt')}
for path in ['rtl/bitfox_system.v','rtl/bf_soc.v','rtl/bitfox8.v','rtl/bf_ppu.v','rtl/bf_road.v','rtl/bf_orbit.v','rtl/bf_garden.v','rtl/bf_hud.v','site/road.asm','site/orbit.asm','site/bloom.asm','site/video.js','sim/check_soc.sv','sim/check_system.sv']:
    files[Path(path).name]=read(path)
wasm=base64.b64encode(Path('generated/bitfox.wasm').read_bytes()).decode()
bundle='const B64='+js(wasm)+',ASM='+read('generated/asm.json')+',archiveFiles='+js(files)+';\n'
bundle+=read('site/video.js')+'\n'+read('site/app.js')
html=read('site/index.html').replace('/*CSS*/',read('site/style.css')).replace('<!--ICON-->',read('site/fox.svg')).replace('/*BUNDLE*/',bundle)
Path('generated/Bitfox8-V3.html').write_bytes(html.encode())
