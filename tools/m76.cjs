#!/usr/bin/env node
// Replay a web experiment headlessly without a browser or an installed HDL tool.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const E=require('../site/m76-experiment.js');
const root=path.resolve(__dirname,'..');
const read=(name,enc)=>fs.readFileSync(path.join(root,name),enc);
const version='8.1.0';
const choices={
  rows:[16,32],task:['matrix','2000'],route:['flow','ddr','tile','axi'],latency:[1,24,96,128,256,512,768],
  stalls:[0,10,25,40],duplex:[true,false],path:['wide','narrow','tile','axi'],
  bytes:[128,512,2048,8192,32768,131072],paired:[true,false],pitch:Array.from({length:32},(_,i)=>16*(i+1)),
  cache:[true,false],lines:[16,128,512],traffic:[true,false],jobs:[1,2,4,8],peers:[0,128,1024],
  program:['gemm','fields'],kernel:['panels','panels-m76','panels-once']
};
function usage(){
  console.log('Bitfox 8 M76 / '+version+'  •  node tools/m76.cjs <experiment | saved.json> [options] [-o prefix]');
  for(const page of ['joint','copy','stride','cache','ddr','flow','gpu','boot']){
    const all=E.keys(page,{...E.defaults,task:'matrix'});
    console.log('  '+page.padEnd(8)+all.map(k=>'--'+k+' '+E.defaults[k]).join(' '));
  }
  console.log('  boot --program fields --latency 24 --stalls 0');
  console.log('  GPU --kernel applies to --task matrix. External timing applies to --route flow or ddr.');
  for(const [k,v] of Object.entries(choices))console.log('  --'+k.padEnd(9),k==='pitch'?'16..512 by 16':v.join(' | '));
}
function main(args){
  if(!args.length||args.includes('--help'))return usage();
  let page=args.shift(),expected,out;
  const picked={};
  if(page.endsWith('.json')){
    expected=JSON.parse(fs.readFileSync(page,'utf8'));
    assert.equal(expected.version,version,'M76 version');
    page=expected.page;
    for(const [k,v] of Object.entries(expected.settings)){
      if(!Object.hasOwn(choices,k)||!choices[k].includes(v))throw Error('Invalid setting '+k);
      picked[k]=v;
    }
  }
  while(args.length){
    const flag=args.shift(),v=args.shift();
    if(v===undefined||!v.length)throw Error('Missing value for '+flag);
    if(flag==='-o'&&!out){out=v;continue}
    const key=flag.slice(2);
    if(expected||!flag.startsWith('--')||!Object.hasOwn(choices,key)||Object.hasOwn(picked,key))
      throw Error('Unknown, repeated or locked option '+flag);
    const val=choices[key].find(x=>String(x)===v);
    if(val===undefined)throw Error('Invalid '+flag+' (expected '+choices[key].join(', ')+')');
    picked[key]=val;
  }
  const config={...E.defaults,...picked},keys=E.keys(page,config);
  if(!Array.isArray(keys))throw Error('Unknown M76 experiment');
  for(const k of Object.keys(picked))if(!keys.includes(k))throw Error('--'+k+' has no effect in this experiment');
  const variant=E.variant(page,config);
  const a=E.run(page,config,read('generated/'+variant+'.wasm'),
    JSON.parse(read('experiments/digits/model.json')),read('experiments/digits/test.bin'),n=>read('site/'+n,'utf8'));
  const record=E.record(page,config,a,version);
  // Compare exactly what the Worker exported, including every per-bank total.
  if(expected)assert.deepEqual(JSON.parse(JSON.stringify(record)),expected,'Replayed summary differs');
  if(out){
    const json=path.resolve(out+'.json'),csv=path.resolve(out+'.csv');
    for(const name of [json,csv])if(fs.existsSync(name))throw Error('Output exists '+name);
    fs.mkdirSync(path.dirname(json),{recursive:true});
    fs.writeFileSync(json,JSON.stringify(record,null,2)+'\n',{flag:'wx'});
    fs.writeFileSync(csv,E.csv(a),{flag:'wx'});
  }else if(!expected)console.log(JSON.stringify(record,null,2));
  console.error('PASS',page,variant,a.clocks,'clocks,',a.readBytes,'B read,',a.writeBytes,'B written'+
      (expected?', saved summary matches':''));
}
try{main(process.argv.slice(2))}catch(e){console.error('m76:',e.message);process.exitCode=1}
