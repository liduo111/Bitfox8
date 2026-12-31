// Complete independent Verilator workloads. Only the boot inputs, public
// pin checkpoints, and expected readbacks cross the simulator boundary.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {create,model,OS,Net,stress}=require('./os81-fixture.cjs');
const root=process.argv[2],rt=create(),jobs=[];
const Relay=require('../site/relay.js'),Pulse=require('../site/pulse.js');
const Duet=require('../site/duet.js');
const text=name=>fs.readFileSync('site/'+name,'utf8');
const u32=a=>Buffer.from(Uint32Array.from(a).buffer);
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength);
const variants=[
  {mode:'stream',count:144},{mode:'pipeline',count:39,snapshot:true,cores:3,waves:3},
  {mode:'serial',count:19,cores:1},{mode:'cpu',count:11},
  {mode:'stream',count:48,npuBudget:2400,expectFailure:0x208},
  {mode:'stream',count:48,gpuBudget:2360,expectFailure:0x108},
  {mode:'tasks',cores:4,quantum:256},
  ...(stress?[
    {mode:'cpu',count:144},{mode:'stream',count:144,batch:32,waves:4,scene:'rain',snapshot:true},
    {mode:'stream',count:85,batch:8,waves:1,scene:'shade',cores:2},
    {mode:'pipeline',count:144,scene:'rain'},{mode:'serial',count:144},
    {mode:'tasks',cores:2,quantum:2048}
  ]:[]),
  {mode:'pulse'}, {mode:'relay',width:3,rounds:5,retry:true},
  ...(stress?[{mode:'relay',width:1,rounds:2,placement:'shared',quantum:128}]:[]),
  {mode:'duet'},
  ...(stress?[{mode:'duet',placement:'serial'},{mode:'duet',placement:'shared',samples:64,quantum:128},
    {mode:'duet',placement:'split',samples:432}]:[])
];
for(const options of variants){
  const {mode,cores=4}=options,task=mode==='tasks',duet=mode==='duet';
  const engine=mode==='relay'?Relay:mode==='pulse'?Pulse:null;
  const source=duet?Duet.link(text('motion.fox4'),text('duet.fox4')):engine&&text(mode+'.fox4');
  const kernel=engine&&text('pulse.fox3');
  const name=mode+'-'+cores+'-'+jobs.length;
  const blocks=[];
  let hash=0x811c9dc5,n=0;
  function add(v){hash=Math.imul(hash^v,16777619)>>>0}
  function sample(p){
    add(p.elapsed);add(p.valid|(p.commit<<4)|(p.reg_we<<8)|(p.halted<<12)|(p.irq_take<<16)|(p.dot_issue<<20));
    add(p.access|(p.accepted<<4)|(p.ready<<8)|(p.l1_hit<<12)|(p.l2_hit<<16)|(p.pending<<20));
    for(let i=0;i<cores;i++){
      add(p.pc[i]);
      if(p.valid>>i&1)add(p.insn[i]);
      if(p.reg_we>>i&1){add(p.reg_dst>>>(4*i)&15);add(p.reg_data[i])}
    }
    add(p.g7_busy|(p.npu_busy<<1)|(p.g7_mac<<2)|(p.npu_quant<<3)|(p.g7_pack<<4)|
        (p.rt_notify<<5)|(p.rt_poison<<6)|(p.rt_hold<<7)|(p.m76_busy<<8)|(p.rt_published<<16));
    add(p.g7_irq|(p.npu_irq<<1)|(p.m76_irq<<2)|(p.npu_events[1]&0x80000000));
    if(p.npu_quant)for(const v of p.npu_hidden)add(v);
    if(p.g7_pack)for(const v of p.g7_bytes)add(v);
    if(p.device_write){add(p.reg_offset);add(p.reg_value)}
    if(!(++n%128))blocks.push(hash);
  }
  const a=duet?Duet.run(rt,{...options,model,source,sample}):
    engine?engine.run(rt,{...options,source,kernel,sample}):
    rt[task?'tasks':'motion']({...options,guard:false,sample});
  const key=task||engine||duet?a.keys||0:Net.modes.indexOf(mode);
  if(n%128)blocks.push(hash);
  assert.equal(n+1,a.clocks.execution);
  const program=engine||duet?OS.compile(source,{quantum:a.quantum}):rt.compile(task?'task':'motion',a.quantum);
  const input=duet?Duet.prepare(model,rt.gpu,options).input:
    engine?engine.prepare(kernel,mode==='pulse'?81:options).input:
    task?new Uint32Array(64):Net.input(model,rt.gpu,a.pixels,
    {...options,waves:a.waves,batch:a.batch}).words;
  const m=Net.map;
  const results=task||engine?[[0,a.raw]]:[[64,a.state]];
  if(duet){
    results.push([m.out,a.raw]);
  }else if(engine){
    for(const offset of mode==='relay'?[81920,131072,180224]:[65536,131072,196608]){
      const size=mode==='relay'&&offset===180224?20480:12288;
      results.push([offset,rt.bus.read(offset,size).words]);
    }
  }else if(!task&&!a.failure){
    results.push([a.snapshot?m.snapshot:m.out,a.raw]);
    if(a.snapshot)results.push([m.out,a.raw]);
    if(key){
      results.push([m.feature,a.layers.feature],[m.packed,a.layers.packed],
        [m.h4,Uint8Array.from(a.layers.h4,(_,i)=>a.layers.h4[(i&~31)+(i%4)*8+((i%32)>>2)])]);
    }
  }
  const h=[0x81345142,cores,key,a.clocks.execution,a.clocks.total,blocks.length,
    input.length,results.length,engine?2:+task,a.failure||0,a.clocks.read];
  const counters=a.stats.rows.flatMap(r=>[r.cycles,r.retired,r.stalls,r.redirects]);
  fs.writeFileSync(path.join(root,name+'.bin'),Buffer.concat([
    u32(h),u32(blocks),u32(counters),bytes(input),
    ...results.flatMap(([offset,data])=>[u32([offset,data.byteLength/4]),bytes(data)]),
    OS.isa.pack(program)]));
  jobs.push(name);
}
fs.writeFileSync(path.join(root,'jobs.txt'),jobs.join('\n')+'\n');
