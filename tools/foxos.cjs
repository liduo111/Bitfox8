#!/usr/bin/env node
// FoxOS and FoxRT. Node 22+ with no runtime dependencies.
'use strict';
const fs=require('node:fs'),path=require('node:path'),{parseArgs}=require('node:util');
const OS=require('../site/foxos.js'),Runtime=require('../site/fox-runtime.js');
const Relay=require('../site/relay.js'),Pulse=require('../site/pulse.js'),Bundle=require('../site/fox-bundle.js');
const Duet=require('../site/duet.js');
const read=name=>fs.readFileSync(path.join(__dirname,'..',name));
const text=name=>read('site/'+name).toString();
const help=`FoxOS · FoxRT · Bitfox 8 V8.1
  node tools/foxos.cjs demo motion|tasks|pulse|relay|duet [--cores 1..4] [--quantum N]
  node tools/foxos.cjs compile source.fox4 [-o program.bfx2] [--asm linked.b32]
  node tools/foxos.cjs run source.fox4|program.bfx2 [--keys N] [--xmem-in data.bin]
  node tools/foxos.cjs replay package-directory
  --range offset,bytes selects a 16-byte aligned range for run. All integers are little endian.
  --xmem-out path saves the returned words. --trace trace.json records actual pin events.
  --dir new-directory exports a cold source run or demo as a bootable package.
  --port dual|tile|line selects the external transport. --json prints the report.
  --limit N sets a host simulation limit. --quantum 64..524287 sets the kernel time slice.
Duet
  --placement serial|shared|split|stripe   Video and a 5-tap filter. Four CPUs required.
  --samples 16..432 step 16   --seed 0..4095   The default distributes 320 samples over H1..H3.
Relay
  --placement auto|shared|split|grouped   Split and grouped dedicate H0 and require four CPUs.
  --rounds 1..16   --width 1..3   --seed N   --retry tests one NPU timeout before recovery.
Motion
  --mode cpu|serial|pipeline|stream   --count 1..144   --waves 1..4   --batch 8..144 step 8
  --scene clear|street|rain|shade    --order normal|reversed|repeat-first
  --seed 0..4095   --first index    --pixels raw.bin (4 x 16 x 16 bytes per clip, each 0..127)
  --snapshot adds a final DMA copy. --resident measures a second launch on the same device.
  --fault gpu|npu exercises the watchdog and checks that no output is published.`;
function check(ok,why){if(!ok)throw Error(why)}
function aligned(file){
  const buf=fs.readFileSync(file);
  check(buf.length%16===0&&buf.length<=262144,'XRAM file size');
  return new Uint32Array(Uint8Array.from(buf).buffer);
}
function main(){
  const options={output:{type:'string',short:'o'},help:{type:'boolean',short:'h'}};
  for(const name of ['cores','quantum','limit','count','waves','batch','seed','first','mode','scene','port',
    'order','trace','asm','xmem-in','xmem-out','pixels','dir','keys','range','fault','rounds','width','placement','samples'])options[name]={type:'string'};
  for(const name of ['json','snapshot','resident','retry'])options[name]={type:'boolean'};
  const {positionals,values:v}=parseArgs({options,allowPositionals:true});
  const [cmd,arg]=positionals;
  if(!cmd||v.help||cmd==='help'){console.log(help);return}
  check(['demo','compile','run','replay'].includes(cmd)&&arg&&positionals.length===2,help);
  const isDemo=cmd==='demo',motion=isDemo&&arg==='motion',pulse=isDemo&&arg==='pulse',relay=isDemo&&arg==='relay',duet=isDemo&&arg==='duet';
  if(isDemo)check(motion||pulse||relay||duet||arg==='tasks',help);
  const num=(key,f,hi=0xffffffff,lo=0)=>{
    const x=v[key]===undefined?f:Number(v[key]);
    check(Number.isSafeInteger(x)&&x>=lo&&x<=hi&&v[key]!=='','invalid --'+key);
    return x;
  };
  const allowed=cmd==='compile'?['output','asm','quantum']:['xmem-out','json','trace','limit'];
  if(cmd==='run')allowed.push('xmem-in','keys','range');
  if(isDemo||cmd==='run')allowed.push('cores','port','quantum','dir');
  if(motion)allowed.push('count','waves','batch','first','scene','mode','order','snapshot','resident','pixels','fault');
  if(motion||pulse||relay||duet)allowed.push('seed');
  if(duet)allowed.push('placement','samples');
  if(relay)allowed.push('rounds','width','retry','placement');
  for(const k of Object.keys(v))check(allowed.includes(k),'unsupported option for '+cmd+' '+arg+' --'+k);
  const outputs=[v.output,v.asm,v.trace,v['xmem-out']].filter(Boolean).map(x=>path.resolve(x));
  const inputs=[cmd==='compile'||cmd==='run'?arg:null,v['xmem-in'],v.pixels].filter(Boolean).map(x=>path.resolve(x));
  check(new Set(outputs).size===outputs.length&&outputs.every(x=>!inputs.includes(x)),'use distinct output paths');
  const quantum=num('quantum',motion||duet?2048:512,524287,64);
  if(cmd==='compile'){
    const out=v.output||arg.replace(/\.fox4$/i,'')+'.bfx2';
    check(path.resolve(out)!==path.resolve(arg)&&(!v.asm||path.resolve(out)!==path.resolve(v.asm)),'use distinct outputs');
    const p=OS.compile(fs.readFileSync(arg,'utf8'),{quantum});
    if(v.asm)fs.writeFileSync(v.asm,p.asm);
    fs.writeFileSync(out,OS.isa.pack(p));
    console.log('FoxOS',p.words.length,'words,',p.stackBytes,'stack bytes, quantum',quantum,'→',out);
    return;
  }
  const res={model:JSON.parse(read('experiments/motion/model.json')),circuit:read('generated/os81.wasm'),
    source:text('motion.fox4'),kernel:text('temporal.g7'),task:text('switch.fox4'),
    relay:text('relay.fox4'),pulse:text('pulse.fox4'),filter:text('pulse.fox3')};
  const rt=Runtime.setup(res);
  const common={cores:num('cores',4,4,1),quantum,limit:num('limit',3000000,50000000,1),port:v.port||'dual'};
  const opts={...common};
  if(v.dir)check(!fs.existsSync(v.dir)&&!v.fault&&!v.resident,'use a new directory for a successful cold run');
  let result;
  if(motion){
    Object.assign(opts,{mode:v.mode||'stream',count:num('count',144,144,1),batch:num('batch',16,144,8),
      waves:num('waves',2,4,1),seed:num('seed',813,4095),first:num('first',0,1048575),
      scene:v.scene||'street',order:v.order||'normal',snapshot:!!v.snapshot});
    if(v.pixels){
      check(!['count','first','scene','seed','order'].some(k=>k in v),'raw pixels determine clip count and order');
      opts.pixels=new Uint8Array(fs.readFileSync(v.pixels));
    }
    if(v.fault){
      check(['gpu','npu'].includes(v.fault)&&opts.mode!=='cpu'&&!v.resident,'choose one active device for fault injection');
      opts[v.fault+'Budget']=1;opts.expectFailure=v.fault==='npu'?0x208:0x108;
    }
    if(v.resident)rt.motion({...opts,record:false});
    result=rt.motion({...opts,resident:!!v.resident});
  }else if(duet){
    res.duet=Duet.link(res.source,text('duet.fox4'));
    result=Duet.run(rt,{...opts,source:res.duet,model:res.model,seed:num('seed',813,4095),
      placement:v.placement||'stripe',samples:num('samples',320,432,16)});
  }else if(relay){
    result=Relay.run(rt,{...opts,source:res.relay,kernel:res.filter,seed:num('seed',81),
      placement:v.placement||'auto',rounds:num('rounds',5,16,1),width:num('width',3,3,1),retry:!!v.retry});
  }else if(pulse){
    result=Pulse.run(rt,{...opts,source:res.pulse,kernel:res.filter,seed:num('seed',81)});
  }else if(isDemo)result=rt.tasks(opts);
  else if(cmd==='run'){
    if(arg.toLowerCase().endsWith('.bfx2')){
      check(!v.dir,'use the original Fox source for package export');
      opts.binary=fs.readFileSync(arg);
    }else opts.source=fs.readFileSync(arg,'utf8');
    if(v['xmem-in'])opts.input=aligned(v['xmem-in']);
    if(v.range){
      const range=v.range.split(',').map(Number);
      check(range.length===2&&range.every(x=>Number.isInteger(x)&&!(x%16))&&range[1]>0,'aligned offset,bytes');
      opts.readback=[range[0],range[1]/4];
    }
    opts.keys=num('keys',0);result=rt.application(opts);
  }else{
    const file=name=>path.join(arg,name);
    const boot=JSON.parse(fs.readFileSync(file('boot.json'),'utf8'));
    check(boot.format==='FoxRT-1'&&boot.system===1&&boot.asyncDDR===0&&boot.profile==='bf_q8_soc','profile');
    result=rt.application({binary:fs.readFileSync(file('program.bfx2')),input:aligned(file('input.bin')),
      cores:boot.cores,quantum:boot.quantum,keys:boot.keys,port:boot.port,limit:common.limit,
      readback:[boot.start,boot.words],publication:boot.publication});
    check(result.clocks.execution===boot.execution&&result.clocks.total===boot.total,'transaction clocks changed');
    if(boot.publication)Runtime.match(result.state,aligned(file('mailbox.bin')),'publication mailbox');
    Runtime.match(result.raw,aligned(file('output.bin')),'archive result');
    result.mode='replay';result.verified=true;
  }
  if(v.dir){
    const files=Bundle.pack(rt,res,result,opts);
    fs.mkdirSync(v.dir);
    for(const [name,data] of Object.entries(files))fs.writeFileSync(path.join(v.dir,name),data);
  }
  if(v['xmem-out'])fs.writeFileSync(v['xmem-out'],result.raw);
  if(v.trace)fs.writeFileSync(v.trace,Bundle.json(result.trace));
  if(v.json){process.stdout.write(Bundle.json(Bundle.summary(result)));return}
  const c=result.trace.counts,t=result.clocks;
  console.log('FoxOS',result.mode,result.cores+'P',result.words,'words, execution',t.execution,
    result.resident?'resident':'cold',t.total,'clocks');
  if(result.mode==='duet')console.log(result.placement,'video',result.videoEnd,'sensor',result.sensorEnd,
    'samples',result.samples,'jobs',result.jobs.join('/'));
  if(result.commands)console.log(result.commands.length,'requests,',result.peak,'concurrent,',result.retry?1:0,'retried');
  if(result.failure)console.log('Watchdog 0x'+result.failure.toString(16)+', output withheld');
  if(result.accuracy)console.log('Joint',result.accuracy.joint+'/'+result.count);
  if(result.sum!==undefined)console.log('Sensor sum',result.sum);
  if(c.gpu||c.npu)console.log('G7',c.gpu,'N75',c.npu,'both',c.both,'dual MAC',c.dualMAC,'DMA',c.dma);
  if(result.verified)console.log('PASS verified');
  if(v.dir)console.log('Saved',v.dir);
}
try{main()}catch(e){console.error('FoxOS · '+e.message);process.exitCode=1}
