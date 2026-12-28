import fs from 'node:fs';
import {runYosys} from '@yowasp/yosys';
const top=process.argv[2]||'bf_soc', files={};
for (const n of fs.readdirSync('rtl')) if(/\.(mem|v|vh)$/.test(n)) files[n]=fs.readFileSync('rtl/'+n,'utf8');
const ins=Object.keys(files).filter(n=>n.endsWith('.v')).join(' ');
const steps='read_verilog -sv '+ins+'; hierarchy -check -top '+top+'; proc; flatten; opt -noff; memory_collect; opt_clean; check -assert; stat; write_json net.json';
const data=await runYosys(['-p',steps],files);
fs.writeFileSync('generated/'+top+'.json',data['net.json']);
