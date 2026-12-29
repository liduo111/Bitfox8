// Rebuild the moving-data comparisons from public ports. --write updates
// the two program images and reference JSON only after all checks pass.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const X=require('../site/xmem.js'),R=require('../site/fabric-runs.js');
const F=require('../site/fox2.js'),B=require('../site/b32.js');
const model=require('../experiments/digits/model.json');
const source=name=>fs.readFileSync('site/'+name+'.fox2','utf8');
const wasm=new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'));
const x=X.attach(new WebAssembly.Instance(wasm).exports);
const write=process.argv.includes('--write');
const stress=process.argv.includes('--stress')||write;
const stats={version:'6.9.0',copy:[],contention:[],tickets:[],tiles:[],batch:{}};
const output=new Map();
for(const n of [16,64,256,1024,2048]){
  const legacy=R.copy(x,n,false),wide=R.copy(x,n,true);
  assert.deepEqual(legacy.words,wide.words);
  assert.equal(legacy.trace.rows.filter(r=>r.tx?.owner===1).length,n/2);
  assert.equal(wide.completion.cycles,n/16+2);
  assert.equal(wide.counts.ports[1].beats,n/16);assert.equal(wide.counts.ports[2].writes,n/16);
  const a=legacy.timing,b=wide.timing;
  stats.copy.push({bytes:n,legacy:a,wide:b,engine:wide.completion.cycles});
  console.log('PASS',n,'B setup through poll',a.run,'->',b.run,'('+ (a.run/b.run).toFixed(2)+'x)',
              'including input, completion and output',a.total,'->',b.total);
}
for(const pitch of [64,80]){
  const {trace,counts,completions,rows,bytes,waits}=R.pair(x,pitch);
  assert.deepEqual(counts.banks,pitch===64?[512,0,0,0]:[128,128,128,128]);
  assert.ok(counts.ports.every(p=>p.peak<=7));
  stats.contention.push({pitch,rows,bytes,cycles:trace.cycles,waits,counts,completions});
  const records=['cycle,port,op,address,bank,accepted'];
  for(const r of trace.rows)for(const q of r.requests){
    records.push([r.cycle,q.port,X.operations[q.op],q.addr,q.bank,+q.accepted].join(','));
  }
  fs.writeFileSync('generated/pitch-'+pitch+'.csv',records.join('\n')+'\n');
  console.log('PASS dual DMA row pitch',pitch,'cycles',trace.cycles,'lost grants',waits,'bank beats',counts.banks.join('/'));
}
for(const split of [false,true]){
  const {trace,counts,log}=R.tickets(x,32,split);
  stats.tickets.push({split,cycles:trace.cycles,waits:counts.ports.slice(6).map(v=>v.wait)});
  const records=['cycle,port,ticket',...log.map(r=>[r.cycle,r.port,r.ticket].join(','))];
  fs.writeFileSync('generated/tickets-'+(split?2:1)+'.csv',records.join('\n')+'\n');
  console.log('PASS native agents',split?'two counters':'one counter',log.length,'replies',trace.cycles,'clocks');
}
const big=source('tiles'),small=fs.readFileSync('experiments/fabric/quadrants.fox2','utf8');
const file='generated/fabric.json';
const baseline=write?null:JSON.parse(fs.readFileSync(file,'utf8'));
const table=['layout,serial,tile,left,top,clocks,cumulative,read_beats'];
for(const quadrants of [true,false])for(const serial of [true,false]){
  if(!stress&&(quadrants||serial)){stats.tiles.push(baseline.tiles[stats.tiles.length]);continue}
  const test=R.tiles(x,quadrants?small:big,{serial,quadrants});
  let r;
  do{r=test.next()}while(!r.done);
  const {counts,actual,stats:s}=r;
  assert.equal(counts.ports[0].beats,quadrants?16:8);
  assert.equal(counts.ports[1].beats,quadrants?8192:9216);
  assert.equal(counts.ports[2].beats,4096);
  assert.equal(s.local,counts.ports[1].beats+counts.ports[2].beats);
  assert.equal(s.corner,-8124);assert.equal(actual.length,16384);
  for(const t of test.timeline)table.push([quadrants?'32x32x32':'16x32x128',+serial,t.job,t.left,t.top,t.cycles,t.clock,t.reads].join(','));
  stats.tiles.push(s);
  console.log('PASS',quadrants?'32x32x32':'16x32x128',serial?'serial':'prefetch',
     'all 16384 outputs, CPU',s.cpu,'input',s.input,'dispatch',s.run,'readback',s.output,'total',s.total,'boot',s.boot);
  if(!quadrants&&!serial){
    assert.equal(test.build.stats.tiled,2);
    assert.equal(actual[1],-87487);
    fs.writeFileSync('generated/tile-output.bin',Buffer.from(actual.buffer));
    const input=Buffer.alloc(98308);input.set(new Uint8Array(test.input.buffer));
    fs.writeFileSync('generated/tile-input.bin',input);
  }
}
if(stress)fs.writeFileSync('generated/tile-times.csv',table.join('\n')+'\n');
assert(stats.tiles[3].cpu<stats.tiles[2].cpu&&stats.tiles[2].cpu<stats.tiles[0].cpu);
for(const name of ['tiles','batch']){
  const f=F.compile(source(name));
  assert.deepEqual(B.pack(f),B.pack(B.assemble(f.asm)));
  output.set('generated/fox2-'+name+'.bfx2',Buffer.from(B.pack(f)));
}
const batch=source('batch');
const run=R.batch(x,batch,model,model.examples);
assert.deepEqual(run.list.map(a=>a.prediction),[0,1,2,3,4,5,6,7,8,9]);
assert.equal(run.list[7].kernel,3608);
stats.batch.examples={...run.timing,boot:run.boot,cpu:run.cpu,kernel:run.list[7].kernel};
fs.writeFileSync('generated/batch-input.bin',Buffer.from(run.input.buffer));
fs.writeFileSync('generated/batch-output.bin',Buffer.from(run.raw.buffer));
const blank=R.batch(x,batch,model,[model.examples[1],Array(64).fill(0)]);
assert.equal(blank.list[1].prediction,10);assert.equal(blank.list[1].kernel,0);
console.log('PASS batch of 10, model and image input',run.timing.input,'CPU',run.cpu,'output',run.timing.output,'kernel',run.list[7].kernel,'and blank after nonzero input');
if(stress){
  const test=fs.readFileSync('experiments/digits/test.bin');
  const inputs=Array.from({length:2000},(_,i)=>test.subarray(64*i,64*i+64));
  const all=R.batch(x,batch,model,inputs);
  const confusion=Array.from({length:10},()=>Array(10).fill(0));
  let correct=0;
  for(const [i,item] of all.list.entries()){
    const label=Math.floor(i/200);
    confusion[label][item.prediction]++;correct+=+(item.prediction===label);
  }
  assert.deepEqual(confusion,model.confusion);assert.equal(correct,1984);
  stats.batch.synthetic={...all.timing,boot:all.boot,cpu:all.cpu,count:all.list.length,correct};
  console.log('PASS 2000 synthetic inputs through AXI4, 48000 activations, 20000 scores, 1984 correct, CPU',all.cpu,'total',all.timing.total);
}else stats.batch.synthetic=baseline.batch.synthetic;
output.set(file,Buffer.from(JSON.stringify(stats,null,2)+'\n'));
for(const [name,data] of output){
  if(write)fs.writeFileSync(name,data);
  assert.deepEqual(fs.readFileSync(name),data);
}
function cli(args,ok=true){
  const child=spawnSync(process.execPath,['tools/fox.cjs',...args],{encoding:'utf8'});
  assert.equal(child.status,ok?0:1,child.stderr);
  return child.stdout;
}
const inputs=['--xmem-in','generated/batch-input.bin'],out='generated/batch-cli.bin';
for(const name of ['site/batch.fox2','generated/fox2-batch.bfx2']){
  const cliResult=JSON.parse(cli(['run',name,...inputs,'--xmem-out',out,'--range','131072,480','--frames','11','--json']));
  assert.equal(cliResult.state.rc,2);assert.equal(cliResult.xmem.upload,170);assert.equal(cliResult.xmem.download,33);
  assert.deepEqual(fs.readFileSync(out),Buffer.from(run.raw.buffer));
}
for(const args of [['--range','15,3'],['--xmem-out',out,'--range','16,262144'],
  ['--xmem-out',out,'--range','8,4'],['--xmem-out','site/batch.fox2']])
  cli(['run','site/batch.fox2',...inputs,...args],false);
console.log('PASS shared input and output CLI, BFX2 and source agree, invalid ranges and alias rejected');
