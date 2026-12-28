from pathlib import Path
import json
from netlist import compile_core
base=Path(__file__).resolve().parent
out=base.parent/"outputs"
def read(n):return (base/n).read_text(encoding="utf8")
def data(key,d):return f"const {key}="+json.dumps(d,ensure_ascii=False)+";"
parts=[data('RTL',read('bitfox8.v')),data('ROM',[read(n+'.asm') for n in ['road','orbit','bloom']]),data('GUIDE',read('guide.txt')),compile_core(),read('machine.js'),read('video.js'),read('ui.js')]
bundle='\n'.join(parts)
assert '</script' not in bundle
page=read('shell.html').replace('/*STYLE*/',read('style.css')).replace('/*APP*/',bundle)
out.mkdir(exist_ok=True)
(out/'Bitfox8.html').write_text(page,encoding='utf8')
