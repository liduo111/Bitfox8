// Run the bundled applications, check their public state and collect
// clocks from the hardware trace. No computation is injected into B32.
const {F,B,Prof,host,start,read,assert}=require('./fox2-helper.cjs');
const Inspect=require('../site/fox2-inspect.js');
const fs=require('node:fs');
const write=process.argv.includes('--write');
const stats={},statsFile='generated/fox2-runtime.json';
const sine=read('rtl/sin.mem').trim().split(/\s+/).map(n=>parseInt(n,16));
const sat=x=>Math.max(-32768,Math.min(32767,x));
const mul=(a,b)=>sat(Math.sign(a*b)*Math.floor((Math.abs(a*b)+16384)/32768))|0;
let state=0;
const raw=Array.from({length:64},(_,k)=>sat((sine[k*7&255]-128)*160+(k&1?6500:-6500)));
const filtered=raw.map(x=>state=sat(mul(state,24576)+mul(x,8192)));
const fixed=host();start(fixed,F.compile(read('site/matrix.fox2')));
assert.equal(fixed.run().rc,2);
const oracle=Array.from({length:1024},(_,i)=>fixed.peek(i*4)|0);

function replay(name,source,mode={}){
  const f=F.compile(source,mode),image=B.pack(f);
  assert(!f.runtime.linked.includes('main'));
  if(f.runtime.tasks.length)assert(f.runtime.linked.includes('run_tasks'));
  assert.deepEqual(B.pack(B.assemble(f.asm)),image);
  for(const x of f.listing.filter(x=>x.file)){
    const m=f.runtime.modules.find(m=>m.file===x.file);
    assert(x.fileLine>=1&&x.fileLine<=m.content.split('\n').length);
  }
  const d=host(),{trace,pkg}=start(d,f),view=Inspect.attach(d,f);
  let s,shows=0,firstTag,elapsed;
  const points=[];
  do{
    s=trace.run();
    const {heap:h,scheduler:q}=view.snapshot();
    assert(h.consistent&&h.live===h.allocs-h.frees);
    if(s.rc===2){
      assert.equal(h.live,0);
      assert.equal(h.largest,h.capacity);
      break;
    }
    assert.equal(s.rc,1,name+' '+s.reason);
    shows++;
    assert(shows<=160);
    points.push([s.cycles,h.used,h.live,h.largest,h.errors]);
    if(name==='heap'){
      assert.equal(view.first('phase'),shows);
      if(shows===2)firstTag=h.blocks[1].handle;
      if(shows===5)assert.deepEqual([h.free,h.largest,h.error,h.gaps],[384,256,2,2]);
      if(shows===6)assert.equal(h.largest,384);
      if(shows===7){
        assert.equal(h.blocks[1].offset,192);assert.notEqual(h.blocks[1].handle,firstTag);
        assert.deepEqual(view.bytes(h.blocks[1],320),[...Array(192).fill(17),...Array(128).fill(0)]);
      }
      if(shows===8){
        assert.equal(view.first('stale'),4);assert.equal(h.errors,2);
        assert.equal(view.first('recovered'),0x11111111);
      }
      if(shows===9)assert.equal(h.blocks[1].size,704);
    }
    if(name==='buffers'){
      assert.equal(h.used,[1024,2048,6144,6144,4096,0][shows-1]);
      assert.equal(view.first('phase'),shows);
      if(shows===4||shows===5){
        const addr=h.blocks.find(b=>b.handle===view.first('c')).addr;
        assert.deepEqual(Prof.read(d,{addr,size:4,count:1024,type:'i32'}).data,oracle);
        const [a,b]=trace.profile.cyclesReads;
        elapsed=view.first('elapsed');
        assert.equal(elapsed,b.cycle-a.cycle-1);
      }
      if(shows===6)assert.deepEqual([view.first('first'),view.first('last')],[43890,69118]);
    }
    if(name==='signal'){
      assert.equal(q.ticks,shows);
      assert.equal(h.live,1);
      assert.equal(view.first('produced'),Math.min(64,Math.ceil(shows/2)));
      assert.equal(view.first('consumed'),view.first('produced'));
      const n=Math.min(64,1+2*Math.floor((shows-1)/4));
      assert.equal(view.first('collected'),n);
      assert.deepEqual(view.get('raw',n),raw.slice(0,n));
      assert.deepEqual(view.get('filtered',n),filtered.slice(0,n));
      if(shows===129){
        assert.deepEqual(q.tasks.map(t=>t.steps),[64,127,33]);
        assert.equal(q.completed,3);
        assert.equal(view.first('peak'),Math.max(...filtered.map(Math.abs)));
      }
    }
  }while(s.rc===1);
  const h=view.snapshot().heap;
  assert.equal(shows,{buffers:6,heap:10,signal:129}[name]);
  const {spills,reloads,dot8,stackPeak,loads,stores,functionClocks}=trace.profile;
  assert.equal(Object.values(functionClocks).reduce((a,b)=>a+b,0),s.cycles);
  if(name==='buffers')assert.equal(dot8,8192);
  return {image,stats:{codeBytes:pkg.words.byteLength,crc:pkg.crc,shows,cycles:s.cycles,
    retired:s.retired,stalls:s.stalls,dot8,loads,stores,spills,reloads,stackPeak,
    heapPeak:h.peak,capacity:h.capacity,allocs:h.allocs,frees:h.frees,errors:h.errors,
    linked:f.runtime.linked,staticEnd:f.staticEnd,elapsed,functionClocks,points}};
}
for(const name of ['heap','buffers','signal']){
  const source=read('site/'+name+'.fox2');
  const {image,stats:row}=replay(name,source);
  stats[name]=row;
  const path='generated/fox2-'+name+'.bfx2';
  if(write)fs.writeFileSync(path,image);
  assert.deepEqual(fs.readFileSync(path),Buffer.from(image));
  console.log('PASS',name,'code',row.codeBytes,'total',row.cycles,'SHOW',row.shows,
    'heap peak',row.heapPeak,'stack peak',row.stackPeak,'live on exit',row.allocs-row.frees);
  if(name==='buffers'){
    const compact=replay(name,source,{compact:true}).stats;
    assert(row.elapsed<compact.elapsed&&row.elapsed<45000);
    stats.compact=compact;
    const {alloc,random_i8}=row.functionClocks;
    assert(row.cycles<63000&&row.cycles<compact.cycles);
    console.log('PASS exclusive alloc',alloc,'random_i8',random_i8,'timed kernel',row.elapsed,
      'remaining',row.cycles-row.elapsed-alloc-random_i8,'Clocks sum to',row.cycles);
    console.log('PASS 1024 identical outputs before and after releasing inputs, dynamic matmul',row.elapsed,'compact',compact.elapsed,'packed ops',row.dot8);
  }
}
assert.equal(stats.heap.errors,2);
assert.equal(stats.signal.heapPeak,64);
const output=JSON.stringify(stats,null,2)+'\n';
if(write)fs.writeFileSync(statsFile,output);
assert.equal(read(statsFile),output);
console.log('PASS all runtime counters, tags, Q15 samples and 145 SHOW points');
