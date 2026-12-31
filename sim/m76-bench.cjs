// Reproduce all tables from public ports. A --write run requires the
// independent native B32 output. Default mode checks existing references.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const H=require('../site/m76-host.js'),M=require('../site/m76-runs.js');
const P=require('../site/m76-programs.js'),R=require('../site/n75-runs.js');
const F=require('../site/fabric-runs.js'),A=require('../site/xmem.js');
const K=require('../site/fox3.js'),B=require('../site/b32.js'),C=require('../site/fox2.js');
const model=require('../experiments/digits/model.json'),test=fs.readFileSync('experiments/digits/test.bin');
const v75=require('../generated/n75.json'),fabric=require('../generated/fabric.json');
const write=process.argv.includes('--write'),native=write||process.argv.includes('--native');
const read=file=>fs.readFileSync(file,'utf8').replace(/\r\n/g,'\n');
const source=n=>read('site/'+n);
const attach=name=>H.attach(fs.readFileSync('generated/'+name+'.wasm'));
const old=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports;
const legacy=A.attach(old),x=attach('m76'),r32=attach('m76-r32'),raw=attach('m76-uncached');
const files=new Map();
const put=(path,content)=>files.set(path,Buffer.from(content));
const round=n=>+n.toFixed(6);
const report={version:'7.6.0'};
function table(key,rows,fields=Object.keys(rows[0])){
  report[key]=rows;
  const lines=rows.map(r=>fields.map(k=>r[k]??'').join(','));
  put('reports/m76-'+key+'.csv',[fields.join(','),...lines,''].join('\n'));
}
function link(){
  const rows=[];
  for(const bytes of [128,512,2048,8192,32768,131072]){
    const wide=M.full(x,bytes),axi=M.full(x,bytes,false);
    assert.equal(wide.clocks,bytes/128+1);assert.equal(wide.counts.saturated,bytes/128);
    assert(axi.rate<=32);
    const narrow=M.copy(x,bytes,false),copy=M.copy(x,bytes,true);
    const a=H.CTRL+256,src=F.pattern(bytes/4);
    legacy.power();legacy.upload(H.X,src);legacy.upload(H.X+131072,new Uint32Array(src.length));
    [H.X,H.X+131072,bytes,1,0,0,0].forEach((v,i)=>legacy.write(a+4*i,v));
    const z=legacy.measure(()=>{legacy.write(a+28,65538);legacy.wait(0)},true);
    const e=legacy.completion(0);
    assert.deepEqual(legacy.download(H.X+131072,src.length).words,src);
    assert.equal(e.error,0);assert.equal(e.bytes,bytes);
    assert.equal(copy.engine,bytes/128+3);
    rows.push({bytes,legacy_engine:e.cycles,legacy_window:z.cycles,narrow_engine:narrow.engine,
      narrow_window:narrow.clocks,wide_engine:copy.engine,wide_window:copy.clocks,
      copy_payload_per_engine_clock:round(copy.rate),engine_speedup:round(e.cycles/copy.engine),
      axi128_window:axi.clocks,axi128_aggregate:round(axi.rate),tile_window:wide.clocks,
      tile_aggregate:round(wide.rate),tile_full_clocks:wide.counts.saturated});
  }
  table('transfer',rows);
  console.log('PASS duplex and payload',JSON.stringify(rows.at(-1)));
}
function stride(){
  const rows=[];
  for(let pitch=16;pitch<=512;pitch+=16){
    const prev=F.pair(legacy,pitch),cur=M.pair(x,pitch),pair=M.pair(x,pitch,128,true);
    assert.equal(pair.lost,0);assert(pair.clocks<=cur.clocks);
    const ref=fabric.contention.find(a=>a.pitch===pitch);
    if(ref){
      assert.equal(prev.trace.cycles,ref.cycles);assert.equal(prev.waits,ref.waits);
    }
    const time=prev.trace.cycles;
    rows.push({pitch,rows:cur.rows,payload:cur.bytes,legacy_window:time,legacy_waits:prev.waits,
      m76_window:cur.clocks,m76_waits:cur.lost,paired_window:pair.clocks,paired_waits:pair.lost,
      separate_speedup:round(time/cur.clocks),speedup:round(time/pair.clocks),
      ...Object.fromEntries(cur.counts.reads.map((r,i)=>['bank'+i,r+cur.counts.writes[i]]))});
  }
  table('stride',rows);
  console.log('PASS pitches',rows.length,'faster',rows.filter(q=>q.speedup>1).length,
              'slower',rows.filter(q=>q.speedup<1).length);
}
function locality(){
  const rows=[];
  for(const [device,level] of [[raw,0],[x,2]]){
    assert.equal(device.power().levels,level);
    for(const traffic of [false,true])for(const lines of [16,128,512]){
      const a=M.peers(device,lines,1024,traffic),tile=a.counts.total[14];
      rows.push({levels:level,traffic:+traffic,lines,requests:a.requests,first_done:Math.min(...a.finished),
        last_done:a.scalar,window:a.clocks,l1:a.l1,l2:a.l2,sram_reads:a.counts.total[0]-tile,
        tile_lines:tile,tile_B_per_clock:round(tile*16/a.clocks)});
    }
  }
  table('cache',rows);
  assert(rows[6].last_done<rows[0].last_done);assert(rows[10].tile_lines>rows[4].tile_lines);
  console.log('PASS shared and private reuse, bypass controls and concurrent stream');
}
function external(){
  const rows=[];
  for(const duplex of [false,true])for(const latency of [1,24,96,256,512,768]){
    const q=M.ddr(x,65536,{latency,duplex}),t=q.axi;
    assert.equal(t.ar,16);assert.equal(t.aw,16);assert.equal(t.b,16);
    assert(t.readPeak<=8&&t.writePeak<=8&&q.rate<=(duplex?128:64));
    if(!duplex)assert.equal(t.overlap,0);
    rows.push({latency,duplex:+duplex,bytes_each:q.bytes,window:q.clocks,
               aggregate:round(q.rate),read_peak:t.readPeak,write_peak:t.writePeak,
               concurrent_beats:t.overlap,in_clocks:q.engines[0].cycles,out_clocks:q.engines[1].cycles});
  }
  table('ddr',rows);
  console.log('PASS AXI512 system-clock target, shared / duplex, 1..768 cycles');
}
function workloads(){
  const ah=require('../site/n75-host.js').attach(old);
  const gh=require('../site/g7-host.js').attach(old);
  const rows=[];
  const controls=read(native?'generated/native-m76-r16/cpu.csv':'reports/m76-cpu.csv');
  put('reports/m76-cpu.csv',controls);
  const cpu=controls.trim().split('\n').slice(1);
  assert.equal(cpu.length,2);
  for(const [index,task] of ['matrix','2000'].entries()){
    const prev=v75.jobs[task],f=R.fixture(task,model,test);
    const {d}=f;
    const add=(engine,route,cycles,stage,window,input,run,output,metrics={})=>{
      assert(cycles>0&&window>=cycles);
      if(input!==null)assert.equal(input+run+output,window);
      rows.push({task,engine,route,macs:d.macs,core:cycles,stage,input,run,output,window,
        cold:stage+window,mac_per_core_clock:round(d.macs/cycles),
        mac_per_window_clock:round(d.macs/window),...metrics});
    };
    const before=(engine,route,s)=>{
      add(engine,route,s.cycles,s.boot,s.total,s.input,s.run,s.output);
    };
    before('B32','legacy-axi',prev.cpu);
    const [program,...numbers]=cpu[index].split(',');
    const [bytes,boot,input,cycles,run,output,window,commits,dots,words]=numbers.map(Number);
    assert.equal(program,index?'batch':'tiles');
    assert.equal(C.compile(source(program+'.fox2')).words.byteLength,bytes);
    assert.equal(words,d.words);assert.equal(dots*4,d.macs);
    assert(commits>0&&cycles<=prev.cpu.cycles);
    add('B32','tile',cycles,boot,window,input,run,output);
    for(const [kind,q] of [['gpu',R.gpu(gh,f,source)],['npu',R.npu(ah,f)],
        ['stream',R.npu(ah,f,{stream:true,traffic:true})]]){
      for(const k of ['cycles','input','run','output','total','cold'])assert.equal(q.stats[k],prev[kind][k]);
      before(kind==='gpu'?'G7':'N75-R16',kind==='stream'?'legacy-pipeline':'legacy-axi',q.stats);
    }
    for(const variant of ['axi','tile',...(index?[]:['m76','once'])]){
      const tuned=variant==='m76'||variant==='once';
      const q=P.gpu(x,f,variant==='axi'?'axi':'tile',
                    tuned?K.compile(source('panels-'+variant+'.fox3')).gpu:undefined);
      assert.equal(q.schedule.wait,0);
      add('G7',tuned?'tile-'+variant:variant,q.cycles,q.stage,q.clocks,q.input,q.run,q.output,
          {overlap:q.schedule.overlap,waits:q.schedule.wait});
    }
    for(const [dev,lines] of [[x,16],[r32,32]]){
      let baseline;
      for(const route of ['axi','tile','ddr','flow','duplex','slow']){
        const options=route==='duplex'?{duplex:true}:route==='slow'?{latency:128,stalls:25}:{};
        const q=M.neural(dev,f,['duplex','slow'].includes(route)?'flow':route,options);
        const n=q.n;
        assert.equal(q.rows,lines);
        if(route==='axi'){
          baseline=n.cycles;
          if(lines===16){
            assert.equal(n.cycles,prev.npu.cycles);assert.equal(q.clocks,prev.npu.total);
          }
        }
        if(!q.flow)assert.equal(n.cycles,baseline);
        const metrics={waits:n.waits,issues:n.issues,duplex_clocks:q.parallel,
          service:q.flow?.cycles,overlap:q.flow?.overlap,blocked:q.flow?.blocked,
          first:q.flow?.first,load_peak:q.dram?.readPeak,store_peak:q.dram?.writePeak,
          bytes:q.bytes};
        add('N75-R'+lines,route,n.cycles,q.stage,q.clocks,q.input,q.run,q.output,metrics);
      }
    }
    console.log('PASS',task,'outputs, hidden activations, ordering, legacy and M76 timing');
  }
  const fields=[...new Set(rows.flatMap(q=>Object.keys(q)))];
  table('workloads',rows,fields);
}
function traffic(){
  const rows=[];
  for(const [dev,lines] of [[x,16],[r32,32]]){
    const a=P.concurrent(dev);
    assert(a.workers>500&&a.verified===262144);
    const job=P.pipeline(dev,8,{peers:1024});
    assert.equal(job.total,3080);
    assert.equal(job.bytes,786432);
    rows.push({rows:lines,joint_window:a.clocks,joint_busy:a.workers,verified:a.verified,
      joint_full:a.counts.saturated,joint_read_B:a.readBytes,joint_write_B:a.writeBytes,
      joint_multicast:a.counts.total[3],jobs:job.jobs,external_job_B:job.bytes,
      firmware_bytes:job.codeBytes,boot:job.boot,window:job.clocks,core:job.cpu.cycles,
      stream_clocks:job.durations.reduce((a,b)=>a+b),npu_clocks:job.active,
      cpu_commit_while_npu_busy:job.overlap,tickets:job.total});
  }
  table('concurrent',rows);
  for(const name of ['m76','fields'])put('generated/fox2-'+name+'.bfx2',B.pack(C.compile(source(name+'.fox2'))));
  console.log('PASS mixed clients and autonomous firmware, R16 and R32');
}
link();stride();locality();external();workloads();traffic();
put('generated/m76-results.json',JSON.stringify(report,null,2)+'\n');
for(const [name,data] of files){
  if(write)fs.writeFileSync(name,data);
  else assert(data.equals(fs.readFileSync(name)),name+' does not match the RTL replay');
}
console.log('PASS M76',write?'wrote':'verified',files.size,'references');
