// Drive the full SoC. Verify FP data, tags, beat movement, exceptions,
// compiler conversions and independent pin replay for every operation.
const assert=require('node:assert/strict'),fs=require('node:fs');
const G=require('../site/g7.js'),H=require('../site/g7-host.js'),Z=require('../site/g7-runs.js');
const F=require('../site/fox3.js'),D=require('../site/fp-runs.js');
const {ref,encode,decode,generator}=require('./fp-reference.cjs');
const replay=require('./compute-replay.cjs').replay('fp32');
const g=H.attach(new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports);
const stress=process.argv.includes('--stress'),write=process.argv.includes('--write');
const table=['kernel,waves,words,issued,cycles,fp_beats,fp_writes,fma_vectors,input,output,total,cold'];
const source=name=>fs.readFileSync('site/'+name+'.fox3','utf8');
const fpOps=[...G.ops.values()].filter(v=>v.opcode>=80&&v.opcode<=90);
const pick=generator(),ops=fpOps.map(o=>o.name);
let checked=0;
function validate(q,k,expected,at,label,save=true){
  const {stats:s,record:r,raw,input}=q,fp=D.counters(g);
  assert.equal(fp.writes*4,fp.beats);
  const results=new Map();
  let feeds=0,writes=0,fmas=0;
  for(let i=0;i<r.length;i++){
    const e=r.at(i);
    if(e.issue&&e.op>=80&&e.op<=90){
      assert(e.fpFeed);if(e.op===83)fmas++;
      results.set(i+7,[e.wave,e.word>>>20&15]);
    }
    if(e.fpFeed)feeds++;
    if(e.fpWrite){
      writes++;assert(e.write);
      assert.deepEqual(results.get(i),[e.writeWave,e.vd]);results.delete(i);
    }
  }
  assert.equal(results.size,0);
  assert.equal(fp.beats,feeds);assert.equal(fp.writes,writes);assert.equal(fp.fmas,fmas);
  assert.equal(raw.length,expected.length);
  for(let i=0;i<expected.length;i++)assert.equal(raw[i]>>>0,expected[i]>>>0,label+' index '+i);
  checked+=raw.length;
  if(save)replay.add(k,[],input,at,expected,s,fp);
  if(label)table.push([label,s.waves,k.words.length,s.issued,s.cycles,fp.beats,fp.writes,fp.fmas,s.input,s.output,s.total,s.cold].join(','));
  return fp;
}
for(const waves of [1,2,3,4]){
  const count=waves*64,stride=count*4,at=3*stride;
  const lines=['.waves '+waves,'WID s1','SHL s1,s1,8','VLD v1,s1',
    'ADDI s1,s1,'+stride,'VLD v2,s1','ADDI s1,s1,'+stride,'VLD v3,s1','ADDI s1,s1,'+stride];
  for(const op of fpOps){
    if(op.name==='VFMA')lines.push('VADD v4,v3,v0');
    lines.push(op.name+' v4,v1'+(op.fields.length===3?',v2':''),'STV v4,s1,s0','ADDI s1,s1,'+stride);
  }
  lines.push('END');
  const k=G.assemble(lines.join('\n'));
  for(let trial=0;trial<(stress?16:3);trial++){
    const input=new Uint32Array(count*3),expected=new Uint32Array(count*ops.length);
    for(let j=0;j<count;j++){
      const [x,y,z]=pick(trial*count+j);
      input[j]=x;input[j+count]=y;input[j+count*2]=z;
      ops.forEach((op,i)=>expected[count*i+j]=ref(op,x,y,z));
    }
    validate(Z.run(g,k,{capture:3},input,at,expected.length),k,expected,at,trial?'':'isa',trial===0||trial===9);
  }
}
function fox(src,input,at,n,expected,name){
  const k=F.compile(src).gpu,q=Z.run(g,k,{capture:3},input,at,n);
  const fp=validate(q,k,expected,at,name);
  return {q,fp};
}
for(const name of ['float','polynomial']){
  const original=source(name),separate=D.split(original);
  const {input,at}=D.fixture(name);
  const vs=[];
  for(const fused of [true,false]){
    const a=(x,y,z)=>fused?ref('VFMA',x,y,z):ref('VFADD',ref('VFMUL',x,y,0),z,0);
    const expected=Array.from(input.subarray(0,256),(x,i)=>{
      if(name==='float')return ref('VFMAX',0,a(x,input[i+256],input[i+512]));
      return [0.041666667,0.16666667,0.5,1,1].reduce((v,c)=>a(x,v,encode(c)),encode(0.008333333));
    });
    vs.push(fox(fused?original:separate,input,at,256,expected,name+(fused?'_fma':'_split')));
  }
  assert(vs[0].q.stats.cycles<vs[1].q.stats.cycles);
  assert(vs[0].fp.fmas>0&&!vs[1].fp.fmas);assert.notDeepEqual(vs[0].q.raw,vs[1].q.raw);
  if(name==='float'){
    assert.equal(decode(vs[0].q.raw[0]),2**-46);assert.equal(vs[1].q.raw[0],0);
  }
}
const a=Uint32Array.from({length:256},(_,i)=>pick(i*7)[0]);
const cast='kernel void cast() { i32 p=wave_id()*256; f32 x=f32(load64(p)); f32 y=x < 0.0 ? x * -0.5 : x + 0.25; store64(1024+p,ftoi(y)); }';
fox(cast,a,1024,256,Array.from(a,x=>{
  const q=ref('VITOF',x);
  return ref('VFTOI',decode(q)<0?ref('VFMUL',q,encode(-.5)):ref('VFADD',q,encode(.25)));
}),'cast');
for(const [s,x] of [['1.000000059604644775390625',0x3f800000],['1.000000059604644775390626',0x3f800001],
   ['1e-45',1],['-0.0',0x80000000],['3.40282346638528859811704183484516925440e+38',0x7f7fffff]]){
  fox('kernel void decimal() @ 1 { storef(256,'+s+'); }',a.slice(0,64),256,64,Array(64).fill(x),'');
}
for(const bad of ['f32 x = 1.0e50;','f32 x=lane_id();','i32 x=1.25;','v32 x=1.25;',
  'f32 x=1.0/2.0;','f32 x=fma(1.0,1.0);','store64(0,0.5);','f32 x=loadf(0); if(x<1.0) trap();'])
  assert.throws(()=>F.compile('kernel void bad() { '+bad+' }'),SyntaxError,bad);
// Independent waves cover the four-stage feedback latency. Saturate issue
// with 180 dependent FMAs per wave. Include loads, stores and drain.
for(const waves of [1,2,4]){
  const src='kernel void peak() @ '+waves+' { i32 p=wave_id()*256; f32 x=loadf(p); f32 y=0.0;\n'+
    'y = fma(x,x,y);\n'.repeat(180)+'storef(1024+p,y); }';
  const input=Uint32Array.from({length:256},(_,i)=>encode((i-87)/149));
  const expected=Array.from(input.slice(0,waves*64),x=>{
    let y=0;for(let j=0;j<180;j++)y=ref('VFMA',x,x,y);return y;
  });
  const {q,fp}=fox(src,input,1024,expected.length,expected,'dependent');
  assert.equal(fp.fmas,180*waves);
  if(waves===4)assert(fp.beats/q.stats.cycles>0.93);
}
for(const bad of [0x50112001,0x59010000,0x59113000]){
  g.power();g.program({words:[bad,0],waves:1,budget:256});
  assert.equal(g.execute({allowFault:true}).stats.fault,3);
}
g.power();
for(let budget=3;budget<10;budget++){
  g.program('.budget '+budget+'\n.waves 4\nVID v1\nVITOF v2,v1\nJMP 1');
  assert.equal(g.execute({allowFault:true}).stats.fault,8);
  g.program('VID v1\nVITOF v2,v1\nEND');
  const r=g.execute().record;
  assert.equal(r.count,2);
  assert.equal(r.data[65+64],encode(63));
}
console.log('PASS FP32 ·',checked,'lane words, 11 opcodes, full-pipeline tags, saturation, signed zero, decimal ties, deadline recovery');
replay.save();
const csv=table.join('\n')+'\n';
fs.writeFileSync('generated/fp32.csv',csv);
if(write)fs.writeFileSync('reports/fp32.csv',csv);
else assert.equal(fs.readFileSync('reports/fp32.csv','utf8').replaceAll('\r',''),csv);
console.log(csv.trim());
