import fs from 'node:fs';
import {runYosys} from '@yowasp/yosys';
const top=process.argv[2]||'bf_soc', files={};
for (const n of fs.readdirSync('rtl')) if(/\.(mem|v|vh)$/.test(n)) files[n]=fs.readFileSync('rtl/'+n,'utf8');
if(top==='bf_ride')files['bf_ride.v']=fs.readFileSync('sim/bf_ride.v','utf8');
const ins=Object.keys(files).filter(n=>n.endsWith('.v')).join(' ');
const opt=top==='bf_ride'?'opt; opt_clean -purge; dffunmap':'opt -noff';
// Check both build-time CPU configurations through the complete display
// and audio top level. Only the individual block JSONs feed the simulator.
const profiles={
    'os81':['bf_q8_soc','-set SYSTEM 1 -set ASYNC_DDR 0'],
    'q8':['bf_q8_lab',''],
    'q8-h1':['bf_q8_lab','-set HARTS 1'],
    'q8-h2':['bf_q8_lab','-set HARTS 2'],
    'q8-h3':['bf_q8_lab','-set HARTS 3'],
    'q8-2p':['bf_q8_lab','-set BIG_MASK 3'],
    'q8-1p':['bf_q8_lab','-set BIG_MASK 1'],
    'q8-0p':['bf_q8_lab','-set BIG_MASK 0'],
    'q8-3p':['bf_q8_lab','-set BIG_MASK 7'],
    'm76':['bf_b32_soc','-set M76 1 -set ASYNC_DDR 0'],
    'm76-r32':['bf_b32_soc','-set M76 1 -set ASYNC_DDR 0 -set NPU_LG 5'],
    'm76-uncached':['bf_b32_soc','-set M76 1 -set ASYNC_DDR 0 -set CACHE_LEVEL 0'],
    'm76-linear':['bf_m76_grid','-set HASH 0'],
    'm76-l1':['bf_m76_grid','-set CACHE_LEVEL 1'],
    'm76-direct':['bf_m76_grid','-set CACHE_LEVEL 0'],
    'bitfox_system_b32':['bitfox_system','-set B32 1'],
};
const [moduleName,params]=profiles[top]||[top,''];
const config=params?'chparam '+params+' '+moduleName+'; ':'';
const steps='read_verilog -sv '+ins+'; '+config+'hierarchy -check -top '+moduleName+'; proc; flatten; '+opt+'; memory_collect; opt_clean; check -assert; stat; write_json net.json';
const data=await runYosys(['-p',steps],files);
fs.writeFileSync('generated/'+top+'.json',data['net.json']);
