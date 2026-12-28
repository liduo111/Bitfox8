import {runYosys} from '@yowasp/yosys';
import fs from 'node:fs';
const src=fs.readFileSync('bitfox8.v','utf8');
const steps='read_verilog bitfox8.v; hierarchy -check -top bitfox8; synth -noabc; dffunmap; clean; check -assert; stat; write_json cpu.json';
const data=await runYosys(['-p',steps],{'bitfox8.v':src});
fs.writeFileSync('cpu.json',data['cpu.json']);

