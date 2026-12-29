// Compare the same two wire formats on B32 and G7. The full run replays
// both processors. Quick runs reuse only the two longest CPU baselines.
const fs=require('node:fs'),assert=require('node:assert/strict');
const G=require('../site/g7.js'),H=require('../site/g7-host.js'),Z=require('../site/g7-runs.js');
const R=require('../site/fabric-runs.js'),F=require('../site/fox2.js'),B=require('../site/b32.js');
const model=require('../experiments/digits/model.json'),fabric=require('../generated/fabric.json');
const source=name=>fs.readFileSync('site/'+name,'utf8');
const wasm=new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'));
const g=H.attach(new WebAssembly.Instance(wasm).exports),x=g.x;
const write=process.argv.includes('--write'),native=process.argv.includes('--native');
const stress=process.argv.includes('--stress')||write||native;
const baseline=write?null:require('../generated/g7.json');
const files=new Map(),programs={};
const save=(name,data)=>files.set('generated/'+name,Buffer.from(data));
const aux=(name,data)=>fs.writeFileSync('generated/g7-'+name+'.bin',Buffer.from(data.buffer,data.byteOffset,data.byteLength));
for(const name of ['matmul','stream','panels','digits','vector','fractal']){
  const image=G.assemble(source(name+'.g7')),binary=G.pack(image);
  programs[name]=G.unpack(binary);
  assert.deepEqual(programs[name].words,image.words);
  save('g7-'+name+'.bfg7',binary);
}
const dispatch=source('dispatch.fox2'),f=F.compile(dispatch);
const upload=Array.from(dispatch.matchAll(/gpu_emit\((0x[\dA-Fa-f]+)\)/g),m=>Number(m[1]));
assert.deepEqual(upload,[...programs.vector.words]);
assert.ok(dispatch.includes('gpu_begin('+programs.vector.waves+', '+programs.vector.budget+')'));
assert.deepEqual(B.pack(f),B.pack(B.assemble(f.asm)));
save('fox2-dispatch.bfx2',B.pack(f));
g.power();x.d.load(f);x.d.launch();g.w.g7_capture(7);
const boot=x.d.run(),r=g.trace();
assert.equal(boot.rc,2);assert.equal(x.d.peek(0),256);assert.equal(x.d.peek(4),r.length);
assert.equal(x.d.peek(8),1240);assert.equal(g.read(4)&31,0);
const report={version:'7.0.0',dispatch:{bytes:f.words.byteLength,cycles:boot.cycles,gpu:r.length},
              matrix:{size:128,seed:13,cpu:null,gpu:{}},digits:[]};
console.log('PASS Fox dispatch,',boot.cycles,'B32 clocks,',r.length,'G7 clocks, 256 values checked');
const fields='boot,input,run,output,total,cycles,issued,beats,reads,writes,wait,prefetch,overlap'.split(',');
const table=['program,size,waves,'+fields.join(',')];
const ratio=(a,b)=>(a/b).toFixed(2)+'x';
function row(name,size,q,cpu){
  const s=q.stats;
  if(q.record.length)Z.verifyTrace(q);
  assert.equal(s.input,cpu.input);assert.equal(s.output,cpu.output);
  assert.equal(s.total,s.input+s.run+s.output);
  table.push([name,size,s.waves,...fields.map(key=>s[key])].join(','));
  console.log('PASS',name,size,'W'+s.waves,'core',cpu.cycles,'/',s.cycles,ratio(cpu.cycles,s.cycles),
       'transfer included',cpu.total,'/',s.total,ratio(cpu.total,s.total),'cold',cpu.cold,'/',s.cold);
  return s;
}
function cpu({cpu,boot,input,run,output,total},codeBytes,old){
  const stats={codeBytes,boot,cycles:cpu,input,run,output,total,cold:total+boot};
  if(old)for(const key of ['cpu','boot','input','run','output','total'])
    assert.equal(key==='cpu'?cpu:stats[key],old[key],'B32 regression '+key);
  return stats;
}
const mat=report.matrix;
let b32;
if(stress){
  const t=R.tiles(x,source('tiles.fox2'));
  do{b32=t.next()}while(!b32.done);
  mat.cpu=cpu(b32.stats,b32.stats.codeBytes,fabric.tiles[3]);
  aux('b32-matrix',b32.actual);
}else mat.cpu=baseline.matrix.cpu;
for(const name of ['matmul','stream','panels']){
  const series=mat.gpu[name]=[];
  for(let waves=1;waves<=4;waves++){
    const q=Z.matrix(g,programs[name],{waves,seed:mat.seed});
    if(b32)assert.deepEqual(q.raw,b32.actual);
    const s=row(name,128,q,mat.cpu);
    assert.equal(s.beats,8192);assert.equal(s.reads,2048);assert.equal(s.writes,4096);
    if(name==='panels'&&waves===4){
      assert(s.prefetch>1500&&s.overlap>3900&&s.beats/s.cycles>.92);
      aux('matrix-input',q.input);aux('matrix',q.raw);
      const trace=['clock,issued_wave,pc,read,mac_wave,store,write_wave,dest,barrier_release'];
      for(let i=0;i<q.record.length;i++){
        const e=q.record.at(i);
        trace.push([i,e.issue?e.wave:'',e.issue?e.pc:'',+e.read,e.mac?e.mathWave:'',+e.store,
                    e.write?e.writeWave:'',e.write?e.vd:'',+e.bar].join(','));
      }
      fs.writeFileSync('generated/g7-pipeline.csv',trace.join('\n')+'\n');
    }
    series.push(s);
  }
}
const test=fs.readFileSync('experiments/digits/test.bin');
assert.equal(test.length,128000);
for(const n of [1,10,2000]){
  const images=n===2000?Array.from({length:n},(_,i)=>test.subarray(64*i,64*i+64)):model.examples.slice(0,n);
  const b={n,gpu:[]};report.digits.push(b);
  let original;
  if(n<2000||stress){
    original=R.batch(x,source('batch.fox2'),model,images);
    b.cpu=cpu({...original.timing,cpu:original.cpu,boot:original.boot},original.build.words.byteLength,
              n===1?null:n===10?fabric.batch.examples:fabric.batch.synthetic);
    if(n===10)save('g7-examples.bin',new Uint8Array(original.input.buffer));
    if(n===2000){
      aux('b32-scores',original.raw);
      aux('b32-hidden',Uint8Array.from(original.list.flatMap(v=>v.hidden)));
    }
  }else b.cpu=baseline.digits[2].cpu;
  for(let waves=1;waves<=4;waves++){
    const q=Z.digits(g,programs.digits,model,images,{waves});
    const s=row('digits',n,q,b.cpu);
    assert.equal(s.beats,60*Math.ceil(n/8));assert.equal(s.writes,3*n);
    if(original){
      assert.deepEqual(q.input,original.input);
      for(let i=0;i<n;i++){
        const other=original.list[i],now=q.list[i];
        assert.deepEqual([...now.hidden],other.hidden);assert.deepEqual([...now.scores],other.scores);
        assert.equal(now.prediction,other.prediction);assert(other.kernel>0&&now.stamp>0);
      }
    }
    const cm=Array.from({length:10},()=>Array(10).fill(0));
    for(const [i,item] of q.list.entries())cm[n===2000?Math.floor(i/200):i][item.prediction]++;
    if(n===2000)assert.deepEqual(cm,model.confusion);
    b.correct=cm.reduce((v,r,i)=>v+r[i],0);
    assert.equal(b.correct,n===2000?1984:n);
    if(n===2000&&waves===4){
      aux('batch-input',q.input);aux('scores',q.raw);aux('hidden',q.hidden);
      console.log('PASS 48000 activations, 20000 scores and 2000 predictions, 1984 correct');
    }
    b.gpu.push(s);
    if(original&&n===2000&&waves===4){
      // Keep a direct CPU comparison for every classifier generation.
      // Reuse this CPU result only after validating every hidden byte.
      const Fox=require('../site/fox3.js'),NN=require('../site/fox-nn.js');
      const cols=['cycles','input','run','output','total','boot','cold'];
      const rows=[['implementation','images',...cols,'core_ratio','total_ratio','cold_ratio'].join(',')];
      function record(name,t){
        const ratios=['cycles','total','cold'].map(k=>(b.cpu[k]/t[k]).toFixed(4));
        assert.equal(t.total,t.input+t.run+t.output);assert.equal(t.cold,t.total+t.boot);
        rows.push([name,n,...cols.map(k=>t[k]),...ratios].join(','));
      }
      record('B32_DOT8',b.cpu);record('G7_assembly',s);
      for(const [name,kernel] of [
        ['Fox3_V71',Fox.compile(source('digits.fox3')).gpu],
        ['FoxNN_masked',NN.classifier().kernel],
        ['FoxNN_reload',NN.classifier({aligned:true,fused:false}).kernel],
        ['FoxNN_aligned',NN.classifier({aligned:true}).kernel]
      ]){
        const result=Z.digits(g,kernel,model,images,{waves,capture:4});
        assert.deepEqual(result.input,original.input);
        assert.equal(result.stats.input,b.cpu.input);assert.equal(result.stats.output,b.cpu.output);
        assert.equal(result.stats.waves,4);
        for(const [i,d] of result.list.entries()){
          assert.deepEqual([...d.hidden],original.list[i].hidden);
          assert.deepEqual([...d.scores],original.list[i].scores);
          assert.equal(d.prediction,original.list[i].prediction);
        }
        record(name,result.stats);
      }
      const timing=rows.join('\n')+'\n';
      fs.writeFileSync('generated/classifier.csv',timing);
      if(write)fs.writeFileSync('reports/classifier.csv',timing);
      else assert.equal(fs.readFileSync('reports/classifier.csv','utf8').replaceAll('\r',''),timing);
      console.log('PASS six classifier paths, same B32 inputs, 48000 activations, 20000 logits and 2000 classes');
    }
  }
}
const v=Z.vector(g,programs.vector);Z.verifyTrace(v);report.vector=v.stats;
aux('vector-input',v.input);aux('vector',v.raw);
const fractal=Z.fractal(g,programs.fractal,{view:'julia'});
report.fractal={view:fractal.view,width:fractal.width,height:fractal.height,args:fractal.args,...fractal.stats};
aux('pixels',fractal.raw);
const csv=table.join('\n')+'\n';
assert.equal(table.length,25);
fs.writeFileSync('generated/g7-timings.csv',csv);
if(native){
  assert.equal(fs.readFileSync('generated/g7-native.csv','utf8').replaceAll('\r',''),csv);
  console.log('PASS 24 native Verilator rows, 13 counters each including AXI transfer stages');
}
save('g7.json',JSON.stringify(report,null,2)+'\n');
for(const [path,data] of files){
  if(write)fs.writeFileSync(path,data);
  assert.ok(fs.readFileSync(path).equals(data),path+' differs');
}
console.log('PASS G7 benchmarks, six BFG7 kernels, BFX2 dispatch, vector, Julia RGB and iteration counts');
