import fs from 'node:fs';
import {runYosys} from '@yowasp/yosys';
const top=process.argv[2]||'bf_soc', files={};
for (const n of fs.readdirSync('rtl')) if(/\.(mem|v|vh)$/.test(n)) files[n]=fs.readFileSync('rtl/'+n,'utf8');
if(top==='bf_ride')files['bf_ride.v']=fs.readFileSync('sim/bf_ride.v','utf8');
const ins=Object.keys(files).filter(n=>n.endsWith('.v')).join(' ');
const opt=top==='bf_ride'?'opt; opt_clean -purge; dffunmap':'opt -noff';
// Check both build-time CPU configurations through the complete display
// and audio top level. Only the individual block JSONs feed the simulator.
const system32=top==='bitfox_system_b32';
const config=system32?'chparam -set B32 1 bitfox_system; ':'';
const moduleName=system32?'bitfox_system':top;
const steps='read_verilog -sv '+ins+'; '+config+'hierarchy -check -top '+moduleName+'; proc; flatten; '+opt+'; memory_collect; opt_clean; check -assert; stat; write_json net.json';
const data=await runYosys(['-p',steps],files);
fs.writeFileSync('generated/'+top+'.json',data['net.json']);
