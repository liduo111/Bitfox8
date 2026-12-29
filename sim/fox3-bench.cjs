// Matched work on two independent program images. Validation includes every
// lane, every classifier activation/logit and every RGB + iteration word.
const fs=require('node:fs'),assert=require('node:assert/strict');
const F=require('../site/fox3.js'),G=require('../site/g7.js'),R=require('../site/g7-runs.js');
const H=require('../site/g7-host.js'),model=require('../experiments/digits/model.json');
const test=fs.readFileSync('experiments/digits/test.bin');
const g=H.attach(new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports);
const text=p=>fs.readFileSync(p,'utf8').replaceAll('\r','');
const table=['name,case,waves,asm_words,fox_words,scalar,vector,asm_cycles,fox_cycles,asm_total,fox_total,asm_cold,fox_cold,fox_issued,fox_stalls,fox_mac,fox_percent'];
const native=process.argv.includes('--native');
const stress=native||process.argv.includes('--stress');
const controls=native?text('generated/fox3-native.csv').trim().split('\n').slice(1):[];
if(native)assert.equal(controls.length,16);
const write=process.argv.includes('--write');
for(const name of ['vector','panels','digits','fractal']){
  const hand=G.assemble(text('site/'+name+'.g7')),compiled=F.compile(text('site/'+name+'.fox3')).gpu;
  assert.deepEqual(G.unpack(G.pack(compiled)).words,compiled.words);
  assert.equal(compiled.map.length,compiled.words.length);
  assert(compiled.map.every(q=>q.line>0&&q.line<=compiled.source.split('\n').length));
  for(const waves of name==='vector'?[4]:stress?[4,3,2,1]:[4]){
    function compare(task,run){
      const a=run(hand),b=run(compiled),u=a.stats,v=b.stats;
      if(name!=='digits')assert.deepEqual(b.raw,a.raw);
      else assert.deepEqual(b.hidden,a.hidden);
      assert.equal(u.input,v.input);assert.equal(u.output,v.output);
      if(v.cycles<=32768&&b.record.length&&!b.record.missed)R.verifyTrace(b);
      const pct=100*u.cycles/v.cycles;
      console.log(name,task,'W'+waves,u.cycles,'→',v.cycles,pct.toFixed(2)+'%');
      assert(pct>=90,'below 90% of the same hand-written workload');
      if(native&&['digits','panels'].includes(name)){
        const row=[name,name==='panels'?128:task,waves,...'boot input run output total cycles issued beats reads writes wait prefetch overlap'.split(' ').map(k=>v[k])].join(',');
        assert(controls.includes(row),'Verilator mismatch '+row);
      }
      if(waves===4)table.push([name,task,waves,hand.words.length,compiled.words.length,compiled.pressure.s,
        compiled.pressure.v,u.cycles,v.cycles,u.total,v.total,u.cold,v.cold,v.issued,v.stalls,v.beats,pct.toFixed(2)].join(','));
    }
    if(name==='vector')compare('256',p=>R.vector(g,p,{waves}));
    if(name==='panels')compare('128x128',p=>R.matrix(g,p,{waves}));
    if(name==='digits'){
      for(const n of [1,10,2000]){
        const images=n===2000?Array.from({length:n},(_,i)=>test.subarray(i*64,i*64+64)):model.examples.slice(0,n);
        compare(n,p=>R.digits(g,p,model,images,{waves}));
      }
      if(stress)for(const n of [7,8,9,17,31,32,33]){
        const inputs=Array.from({length:n},(_,i)=>i%5?model.examples[i%10]:Array(64).fill(0));
        R.digits(g,compiled,model,inputs,{waves});
      }
    }
    if(name==='fractal'){
      for(const view of ['coast','julia'])compare(view,p=>R.fractal(g,p,{waves,view}));
      if(stress&&waves===4)R.fractal(g,compiled,{waves,width:256,view:'islands',iterations:40});
    }
  }
}
const csv=table.join('\n')+'\n';
fs.writeFileSync('generated/fox3.csv',csv);
if(write)fs.writeFileSync('reports/fox3.csv',csv);
else assert.equal(csv,text('reports/fox3.csv'));
console.log('PASS Fox Compute outputs, matched transfers, cycle budget and source maps');
