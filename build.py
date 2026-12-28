from pathlib import Path
import os,json,base64
os.chdir(Path(__file__).resolve().parent)
def read(f):return Path(f).read_text(encoding='utf8')
def pack(x):return json.dumps(x,ensure_ascii=False).replace('<',r'\u003c')
files={'从开机到游戏.txt':read('site/guide.txt'),'CPU 执行记录.txt':''}
for f in ['menu.asm','road.asm','orbit.asm','bloom.asm','sky.asm','guard.asm','dma.asm','pixel.asm']:files[f]=read('site/'+f)
for f in ['bitfox_system','bf_soc','bf_axil','bf_fabric','bf_dma','bitfox8','bf_buttons','bf_scan','bf_tmds','bf_serial','bf_menu','bf_ppu','bf_hud','bf_road','bf_orbit','bf_garden','bf_arcade','bf_list','bf_gpu','bf_raster','bf_gpu6','bf_raster8','bf_geometry6','bf_fragment','bf_shader8','bf_shader_regs','bf_scan8']:
    files[f+'.v']=read('rtl/'+f+'.v')
files['bf_map.vh']=read('rtl/bf_map.vh')
files['shader.js']=read('site/shader.js')
files['draw.cjs']=read('site/draw.cjs')
wasm=base64.b64encode(Path('generated/bitfox.wasm').read_bytes()).decode()
app='const B64='+pack(wasm)+',ASM='+pack(json.loads(read('generated/asm.json')))+',MESHES='+pack(json.loads(read('generated/meshes.json')))+',files='+pack(files)+';\n'+read('site/app.js').replace('/*DUAL*/','\n'.join(read('site/'+s+'.js') for s in ['shader','dual','bus','studio','obj','mesh']))
out=read('site/index.html').replace('/*CSS*/',read('site/style.css')+read('site/dual.css')+read('site/bus.css')+read('site/studio.css')).replace('<!--ICON-->',read('site/fox.svg')).replace('/*APP*/',app)
Path('generated/Bitfox8-V6.html').write_bytes(out.encode())
