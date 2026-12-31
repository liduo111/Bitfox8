from pathlib import Path
from scripts.n75_report import combined
from scripts.q8_page import build as quad_page
from scripts.os81_page import build as system_page
import os,json,base64
os.chdir(Path(__file__).resolve().parent)
def read(f):return Path(f).read_text(encoding='utf8')
def pack(x):return json.dumps(x,ensure_ascii=False).replace('<',r'\u003c')
files={'从开机到游戏.txt':read('site/guide.txt'),'CPU 执行记录.txt':''}
for f in ['menu.asm','road.asm','orbit.asm','bloom.asm','sky.asm','guard.asm','ridge.asm','dma.asm','pixel.asm']:files[f]=read('site/'+f)
for f in ['bitfox_system','bf_soc','bf_program','bf_axil','bf_fabric','bf_dma','bitfox8','bf_buttons','bf_scan','bf_tmds','bf_serial','bf_menu','bf_ppu','bf_hud','bf_road','bf_orbit','bf_garden','bf_arcade','bf_list','bf_gpu','bf_raster','bf_gpu6','bf_raster8','bf_geometry6','bf_course6','bf_dash6','bf_motor6','bf_fragment','bf_shader8','bf_shader_regs','bf_scan8']:
    files[f+'.v']=read('rtl/'+f+'.v')
files['course.cjs']=read('sim/course.cjs')
files['bf_map.vh']=read('rtl/bf_map.vh')
for path in sorted(Path('rtl').glob('bf_q8*')):files[path.name]=read(path)
files['q8_isa.vh']=read('rtl/q8_isa.vh')
for path in sorted(Path('site').glob('*.fox4')):files[path.name]=read(path)
for name in ['fox4','q8-host','q8-plan','q8-runs']:files[name+'.js']=read('site/'+name+'.js')
for f in ['ridge65.vh','ridge65.mem']:files[f]=read('rtl/'+f)
for f in ['ridge.fox','dot.fox','machine.js','program.js','fox-parse.js','fox-check.js','fox.js']:files[f]=read('site/'+f)
for name in ['bitfox32.v','b32_math.v','b32_isa.vh','bf_b32_soc.v','b32_program.v','b32_sram.v','bf_line_ram.v','bf_banks.v','bf_xmem.v','bf_rt81.v','bf_axi128.v','bf_xdma.v','bf_fifo4.v']:
    files[name]=read('rtl/'+name)
for name in ['ridge.b32','packed.b32','stack.b32','copy.b32','interrupt.b32','b32.js','b32-host.js']:
    files[name]=read('site/'+name)
files['ridge65.asm']=read('generated/ridge65.asm')
fox2=['fox2-check','fox2-regs','fox2-loops','fox2-link','fox2','fox2-profile','fox2-programs','fox2-inspect','fox2-editor','fox2-views','fox2-runtime-ui','fox2-lab']
for name in ['memory','math','tensor','tasks','fabric']:files['lib/'+name+'.fox2']=read('site/lib/'+name+'.fox2')
for name in ['ridge','matrix','stack','dot','heap','buffers','signal','digits','tiles','batch','dispatch']:files[name+'.fox2']=read('site/'+name+'.fox2')
for name in ['network.inc','matrix-mac.b32','matrix-dot8.b32','matrix-tiled.b32']:
    files[name]=read('experiments/fox2/'+name)
for name in fox2[:8]:files[name+'.js']=read('site/'+name+'.js')
files['model.json']=pack(json.loads(read('experiments/digits/model.json')))
files['fabric.json']=read('generated/fabric.json')
for name in ['xmem.js','fabric-runs.js','g7.js','g7-host.js','g7-runs.js','g7-worker.js']:files[name]=read('site/'+name)
for name in ['panels','stream','matmul','digits','fractal','vector']:files[name+'.g7']=read('site/'+name+'.g7')
for path in sorted(Path('rtl').glob('bf_g7*.v')):files[path.name]=read(path)
files['g7_isa.vh']=read('rtl/g7_isa.vh')
fc=['fox3-ir','fox3','fox-compute','fp-runs','half','mixed-runs','fox-profile','fox-blas','fox-nn','fox-gallery','fox-offload']
for path in sorted(Path('site').glob('*.fox3')):files[path.name]=read(path)
for name in fc+['fox3-worker']:files[name+'.js']=read('site/'+name+'.js')
files['g7.json']=read('generated/g7.json')
files['n75.json']=read('generated/n75.json')
files['n75-waves.json']=read('reports/n75-waves.json')
files['n75-batch.html']=read('docs/n75-batch.html')
files['n75-area.json']=pack(combined(Path('reports')))
files['n75.fox2']=read('site/n75.fox2')
for path in sorted(Path('rtl').glob('bf_n75*.v')):files[path.name]=read(path)
for name in ['n75','n75-host','n75-runs','n75-tensors','n75-vision','n75-worker']:files[name+'.js']=read('site/'+name+'.js')
files['m76-results.json']=read('generated/m76-results.json')
for path in sorted(Path('reports').glob('m76-*.csv')):files[path.name]=read(path)
files['m76.fox2']=read('site/m76.fox2')
files['fields.fox2']=read('site/fields.fox2')
for path in sorted(Path('rtl').glob('bf_m76*.v*')):files[path.name]=read(path)
for name in ['pins','host','runs','ddr','programs','fields','experiment','worker']:
    key='m76-'+name+'.js'
    files[key]=read('site/'+key)
models={k:base64.b64encode(Path('generated/'+k+'.wasm').read_bytes()).decode()
        for k in ['m76','m76-r32','m76-uncached']}
digits=base64.b64encode(Path('experiments/digits/test.bin').read_bytes()).decode()
files['digit-examples.json']=pack(json.loads(read('experiments/digits/model.json'))['examples'])
buffers=json.loads(read('generated/fox2-runtime.json'))['buffers']
files['buffer-stats.json']=pack({k:buffers[k] for k in ('crc','elapsed','cycles','codeBytes','loads','retired','stalls')})
files['shader.js']=read('site/shader.js')
files['driver.js']=read('site/driver.js')
files['train.py']=read('experiments/driver/train.py')
files['draw.cjs']=read('site/draw.cjs')
wasm=base64.b64encode(Path('generated/bitfox.wasm').read_bytes()).decode()
app='const SYSTEM_PAGE='+pack(system_page())+',Q8_PAGE='+pack(quad_page())+',M76_BINS='+pack(models)+',DIGIT_TEST='+pack(digits)+',B64='+pack(wasm)+',ASM='+pack(json.loads(read('generated/asm.json')))+',MESHES='+pack(json.loads(read('generated/meshes.json')))+',INT8_MODEL='+read('experiments/driver/driver.json').strip()+',B32_STATS='+read('generated/b32-stats.json').strip()+',FOX_STATS='+read('generated/fox-stats.json').strip()+',FOX2_STATS='+read('generated/fox2-stats.json').strip()+',files='+pack(files)+';\n'+read('site/app.js').replace('/*DUAL*/','\n'.join(read('site/'+s+'.js') for s in ['machine','program','fox-parse','fox-check','fox','controller','shader','driver','ridge','dual','bus','studio','obj','mesh','bench','b32','b32-host','b32-lab']+fox2+['xmem','fabric-runs','soc-lab','g7','g7-host','g7-runs','g7-lab']+fc+['fox-scope','fox3-lab','n75-lab','m76-experiment','m76-lab','q8-embed','os81-embed']))
out=read('site/index.html').replace('/*CSS*/',read('site/style.css')+read('site/dual.css')+read('site/bus.css')+read('site/studio.css')+read('site/ridge.css')+read('site/bench.css')+read('site/b32-lab.css')+read('site/fox2-lab.css')+read('site/fox2-runtime.css')+read('site/soc-lab.css')+read('site/g7-lab.css')+read('site/fox3-lab.css')+read('site/n75-lab.css')+read('site/m76-lab.css')+read('site/q8-embed.css')).replace('<!--G7-->',read('site/g7-lab.html')+read('site/fox3-lab.html')+read('site/n75-lab.html')+read('site/m76-lab.html')).replace('<!--SOC-->',read('site/soc-lab.html')).replace('<!--FOX2-->',read('site/fox2-lab.html').replace('<!--RUNTIME-->',read('site/fox2-runtime.html'))).replace('<!--B32-->',read('site/b32-lab.html')).replace('<!--FOX-->',read('site/bench.html')).replace('<!--ICON-->',read('site/fox.svg')).replace('/*APP*/',app)
Path('generated/Bitfox8-V8.1.html').write_bytes(out.encode())
