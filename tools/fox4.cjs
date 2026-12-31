#!/usr/bin/env node
// Compile and execute Fox 4 against the public loader, M76 and CPU pins.
'use strict';
const fs=require('node:fs'),path=require('node:path'),{parseArgs}=require('node:util');
const F=require('../site/fox4.js'),B=F.isa,H=require('../site/q8-host.js');
const R=require('../site/q8-runs.js'),Plan=require('../site/q8-plan.js');
const root=name=>path.join(__dirname,'..',name);
const site=name=>fs.readFileSync(root('site/'+name),'utf8');
const help=[
  'Fox 4.0 · Q8 · Node.js 22/24',
  '  node tools/fox4.cjs demo matrix|digits|latency|fractal|team|signal [--plan source|clocks|cold]',
  '  node tools/fox4.cjs compile in.fox4 [-o out.bfx2] [--asm out.b32] [--map out.json]',
  '  node tools/fox4.cjs inspect in.bfx2 [--asm decoded.b32]',
  '  node tools/fox4.cjs run in.fox4|in.fox2|in.b32|in.bfx2 [--cores 1..4] [--wide 0..4]',
  '  Use --fixture matrix|digits|latency|fractal|team|signal with run to supply inputs and verify results.',
  '  Use --count 1..2000 for digits or --seed 0..4294967295 for matrix.',
  '  Custom run accepts --held N, --xmem-in data.bin and --xmem-out out.bin [--range offset,bytes].',
  '  Supply little-endian words. Offset must be aligned to 16. Default readback is 256 KiB.',
  '  A fixture exports its result region with --xmem-out. --trace file.json [--from clock] captures up to 4096 cycles.',
  '  Source flags --scalar, --compact, --unroll-matrix, --no-opt. Execution flags --budget 1..50000000, --profile.',
  '  All commands accept --json. --wide sets the physical P count, --cores starts the lowest N harts.'
].join('\n');
function main(argv=process.argv.slice(2)){
  const str={type:'string'},flag={type:'boolean'};
  const {positionals:p,values:v}=parseArgs({args:argv,allowPositionals:true,options:{
    out:{...str,short:'o'},asm:str,map:str,cpu:str,cores:str,wide:str,budget:str,held:str,fixture:str,count:str,seed:str,
    'xmem-in':str,'xmem-out':str,range:str,trace:str,from:str,plan:str,
    scalar:flag,compact:flag,'unroll-matrix':flag,'no-opt':flag,profile:flag,json:flag,help:{...flag,short:'h'}
  }});
  if(!p.length||v.help)return console.log(help);
  const [cmd,file]=p,demo=cmd==='demo',running=demo||cmd==='run';
  const task=demo?file:v.fixture;
  function check(ok,why){if(!ok)throw Error(why)}
  function num(k,fallback,lo,hi){
    const x=Number(v[k]??fallback);
    check(Number.isInteger(x)&&String(v[k]??fallback).trim()&&x>=lo&&x<=hi,'--'+k+' expects '+lo+'..'+hi);
    return x;
  }
  function print(data,text){console.log(v.json?JSON.stringify(data):text)}
  check(p.length===2&&(running||['compile','inspect'].includes(cmd)),help);
  check(!v.cpu||v.cpu==='q8','Select --cpu q8');
  const allowed=['cpu','json',...(running?['cores','wide','budget','held','xmem-in','xmem-out','range','trace','from',
    'count','seed','profile',demo?'plan':'fixture']:cmd==='compile'?['out','asm','map']:['asm'])];
  const ext=demo?'.fox4':path.extname(file).toLowerCase();
  const fox=['.fox2','.fox4'].includes(ext),bin=ext==='.bfx2';
  if(fox&&!demo)allowed.push('scalar','compact','no-opt','unroll-matrix');
  if(v['unroll-matrix'])check(!v.scalar&&!v.compact&&!v['no-opt'],'--unroll-matrix requires vector optimization');
  for(const k of Object.keys(v))check(allowed.includes(k),'Unexpected --'+k+' for '+cmd+' '+ext);
  check(fox||bin||ext==='.b32','Use .fox4, .fox2, .b32 or .bfx2');
  check(cmd!=='compile'||!bin,'Image is already compiled');
  check(cmd!=='inspect'||bin,'Inspect expects a .bfx2 image');
  check(task===undefined||Object.hasOwn(R.programs,task),'Unsupported fixture');
  check(task==='digits'||v.count===undefined,'--count requires digits');
  check(task==='matrix'||v.seed===undefined,'--seed requires matrix');
  check(!task||v['xmem-in']===undefined&&v.held===undefined&&v.range===undefined,'Fixture owns its inputs and readback range');
  check(v.from===undefined||v.trace,'--from requires --trace');
  check(v.range===undefined||v['xmem-out'],'--range requires --xmem-out');
  const out=cmd==='compile'?(v.out??file.slice(0,-ext.length)+'.bfx2'):v['xmem-out'];
  const paths=[demo?undefined:file,v['xmem-in'],out,v.asm,v.map,v.trace].filter(x=>x!==undefined)
    .map(x=>{check(!!x,'Empty path');return path.resolve(x).toLowerCase()});
  check(new Set(paths).size===paths.length,'Use distinct input and output paths');
  const wide=num('wide',4,0,4),cores=num('cores',4,1,4),count=num('count',2000,1,2000),seed=num('seed',13,0,0xffffffff);
  const metric=v.plan??'source';
  let schedule='source';
  if(metric!=='source'){
    check(cores===4&&count===2000&&seed===13&&Object.hasOwn(Plan.methods,task),'Tuning needs the measured four-worker fixture and default inputs');
    const choices=Plan.parse(fs.readFileSync(root('reports/q8-design.csv'),'utf8'));
    schedule=Plan.best(choices,task,wide,metric).schedule;
  }
  const text=demo?Plan.source(site,task,schedule):bin?null:fs.readFileSync(file,'utf8');
  const build=bin?B.unpack(fs.readFileSync(file)):fox?F.compile(text,{
    vector:!v.scalar,unrollMatrix:!!v['unroll-matrix'],compact:!!v.compact,optimize:!v['no-opt']
  }):B.assemble(text);
  const image=B.image(build),{entry,crc,words}=image,packed=B.pack(image);
  const meta={format:'BFX2',target:'Q8',entry,crc,words:words.length,bytes:packed.length};
  const label='Q8 · '+words.length+' words · entry '+B.hex(entry,4)+' · CRC '+B.hex(crc,4);
  if(!running){
    if(v.asm)fs.writeFileSync(v.asm,B.listing(image)+'\n');
    if(v.map){
      const {words:ignored,asm,...info}=build;
      fs.writeFileSync(v.map,JSON.stringify({...info,...meta},null,2)+'\n');
    }
    if(out)fs.writeFileSync(out,packed);
    return print({...meta,out,threads:build.threads,stats:build.stats},(out?out+' · ':'')+label);
  }
  const device=H.attach(fs.readFileSync(root('generated/'+R.profiles[wide]+'.wasm')));
  const options={keys:num('held',0,0,4294967295),limit:num('budget',16000000,1,50000000),
    trace:v.trace?4096:0,from:num('from',1,1,50000000)};
  let stats,frames,buf;
  if(task){
    const f=R.fixture(task,{model:require('../experiments/digits/model.json'),
      test:fs.readFileSync(root('experiments/digits/test.bin')),count,seed});
    const result=R.execute(device,f,image,cores,options);
    stats=result.stats;frames=result.frames;buf=Buffer.from(result.raw.buffer);
  }else{
    const [offset,length,extra]=(v.range??'0,262144').split(',').map(Number);
    check(extra===undefined&&Number.isInteger(offset)&&offset>=0&&!(offset%16)&&Number.isInteger(length)&&
      length>0&&!(length%4)&&offset+length<=262144,'Invalid shared-memory range');
    device.reset();const code=device.load(image);
    let input=0,output=0;
    if(v['xmem-in']){
      const info=fs.statSync(v['xmem-in']);
      check(info.isFile()&&info.size>0&&info.size<=262144&&!(info.size%4),'Expected 4..262144 input bytes in whole words');
      const data=fs.readFileSync(v['xmem-in']),padded=new Uint32Array(Math.ceil(data.length/16)*4);
      new Uint8Array(padded.buffer).set(data);input=device.upload(0,padded);
    }
    const {frames:log,...run}=device.run(cores,options);frames=log;
    if(out){
      const read=device.read(offset,Math.ceil(length/16)*4);
      output=read.ticks;buf=Buffer.from(read.words.buffer,0,length);
    }
    stats={...run,code,input,output,total:code+input+run.launch+run.clocks+run.drain+output};
  }
  if(out)fs.writeFileSync(out,buf);
  if(v.trace)fs.writeFileSync(v.trace,JSON.stringify({wide,cores,frames})+'\n');
  const report={...meta,wide,schedule,verified:!!task,...stats};
  let line=(task?'PASS '+task:'HLT')+' · '+wide+'P+'+(4-wide)+'E · '+cores+' active · '+
    stats.clocks+' execution · '+stats.total+' cold clocks · '+schedule;
  if(v.profile)line+='\n'+stats.rows.map((r,i)=>'H'+i+' · '+r.retired+' retired · '+r.dots+
    ' dots · '+r.memoryWait+' memory wait · '+r.barrierWait+' barrier wait').join('\n');
  print(report,line);
}
if(require.main===module)try{main()}catch(e){console.error(e.message);process.exitCode=1}
module.exports=main;
