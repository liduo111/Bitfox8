'use strict';
const fs=require('node:fs');
const OS=require('../site/foxos.js'),Net=require('../site/motion-net.js');
const Motion=require('../site/motion.js'),Runtime=require('../site/fox-runtime.js');
const model=require('../experiments/motion/model.json');
const text=p=>fs.readFileSync('site/'+p,'utf8');
const resources={model,circuit:fs.readFileSync('generated/os81.wasm'),kernel:text('temporal.g7'),
  source:text('motion.fox4'),task:text('switch.fox4')};
const create=(overrides={})=>Runtime.setup({...resources,...overrides});
const stress=process.argv.includes('--stress'),write=process.argv.includes('--write');
function report(name,lines){
  const s=lines.join('\n')+'\n',p='reports/os81-'+name+'.csv';
  if(write)fs.writeFileSync(p,s);
  else if(fs.readFileSync(p,'utf8').replace(/\r/g,'')!==s)
    throw Error('Recheck the measured changes in '+p);
}
module.exports={create,resources,model,OS,Net,Motion,Runtime,stress,write,report};
