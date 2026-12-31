// A one-thread launch and a one-processor chip have different resource
// costs. Remove the harts at elaboration and replay the *same binaries*
// on each physical size. The shared M76 memory geometry stays fixed.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),{createHash}=require('node:crypto');
const F=require('../site/fox4.js'),B=F.isa,H=require('../site/q8-host.js'),R=require('../site/q8-runs.js');
const runs=require('../reports/q8-bench.json'),model=require('../experiments/digits/model.json');
const test=fs.readFileSync('experiments/digits/test.bin');
const hash=buf=>createHash('sha256').update(buf).digest('hex');
const lines=['physical,model,workload,cores,words,execution,cold,all_retiring,speedup,efficiency'];
for(let n=1;n<=4;n++){
  const key=n===4?'q8':'q8-h'+n;
  const d=H.attach(fs.readFileSync('generated/'+key+'.wasm'));
  d.reset();
  d.load(B.assemble('CSRR r1,WIDTHS\nCSRR r2,HART\nSHLI r2,r2,2\nQSW r1,r2,0\nHLT'));
  for(let bad=n+1;bad<=5;bad++)d.command(4,bad,true);
  for(let active=1;active<=n;active++){
    const r=d.run(active);
    assert.equal(r.rows.length,active);
    assert(d.read(0,4).words.slice(0,active).every(m=>m===(1<<n)-1));
  }
  for(const [name,ref] of Object.entries(runs)){
    const {task}=ref;
    const f=R.fixture(task,{model,test,count:name==='one'?1:2000});
    const src=fs.readFileSync('site/'+R.programs[task]+'.fox4','utf8');
    const packed=B.pack(F.compile(src));
    assert.equal(hash(packed),ref.image);
    const result=R.execute(d,f,B.unpack(packed),n);
    const {stats:s,hidden,raw}=result;
    // Includes all per-hart PC, retirement, hazard, synchronization,
    // memory and utilization counters, and launch and drain costs.
    assert.deepEqual(s,ref.runs[n-1]);
    if(ref.result){
      const values=raw.slice();
      if(hidden.length)for(let i=11;i<values.length;i+=12)values[i]=0;
      assert.equal(hash(Buffer.concat([Buffer.from(values.buffer),Buffer.from(hidden)])),ref.result);
    }
    const speed=ref.runs[0].clocks/s.clocks;
    lines.push([n,key,name,n,ref.words,s.clocks,s.total,s.parallel[n],speed.toFixed(5),(speed/n).toFixed(5)].join(','));
  }
  console.log('PASS',n,'physical P cores, all legal prefixes, rejected absent workers and seven matched programs');
}
const text=lines.join('\n')+'\n';
if(!process.argv.includes('--measure'))assert.equal(text,fs.readFileSync('reports/q8-scale.csv','utf8').replace(/\r/g,''));
fs.writeFileSync('generated/q8-scale.csv',text);
console.log('PASS 28 physical configurations match logical scaling, pin counts, clocks and results');
