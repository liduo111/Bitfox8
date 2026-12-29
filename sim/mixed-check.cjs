// Full-system mixed arithmetic. Small jobs use a BigInt FMA oracle.
// The large fixture also has a separate original-input FP64 error metric.
const fs=require('node:fs'),assert=require('node:assert/strict');
const F=require('../site/fox3.js'),G=require('../site/g7.js');
const H=require('../site/g7-host.js'),Z=require('../site/g7-runs.js');
const M=require('../site/mixed-runs.js'),D=require('../site/fp-runs.js'),half=require('../site/half.js');
const {expand,narrow}=require('./mixed-reference.cjs');
const {generator,encode,fused}=require('./fp-reference.cjs');
const replay=require('./compute-replay.cjs').replay('mixed');
const g=H.attach(new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports);
const stress=process.argv.includes('--stress'),write=process.argv.includes('--write');
const table=['kernel,waves,words,issued,cycles,matrix_beats,tiles,read_overlap,reads,writes,input,output,total,cold,relative_l2,max_abs'];
const source=name=>fs.readFileSync('site/'+name+'.fox3','utf8');
let checked=0,chained=0;
const pick=generator(58352741);
let seed=12345;
function random(){return seed=(Math.imul(seed,1664525)+1013904223)>>>0}
function validate(q,k,at,expected,name,save=true){
  const {record:r,stats:s,raw,input}=q,fp=D.counters(g);
  assert.equal(raw.length,expected.length);
  for(let i=0;i<raw.length;i++)assert.equal(raw[i]>>>0,expected[i]>>>0,name+' word '+i);
  checked+=raw.length;
  const pending=new Map();
  let last=-1,mixed=0,overlap=0,tiles=0,feeds=0,writes=0;
  for(let i=0;i<r.length;i++){
    const e=r.at(i);
    assert.equal(e.mixed,i<=last);
    if(e.mixed){mixed++;if(e.read)overlap++;assert(e.fpFeed)}
    if(e.issue&&e.op>=0x50){
      const tile=e.op>=0x68;
      if(tile){
        assert(i>=last);tiles++;
        if(i===last)chained++;
        last=i+4*(e.word&4095);
      }
      const done=tile?last+4:i+7;
      assert(!pending.has(done));
      pending.set(done,[e.wave,e.word>>>20&15]);
    }
    if(e.fpFeed)feeds++;
    if(e.fpWrite){
      assert(e.write);writes++;
      assert.deepEqual(pending.get(i),[e.writeWave,e.vd]);pending.delete(i);
    }
  }
  if(!r.lost){
    assert.equal(pending.size,0);
    assert.deepEqual([mixed,overlap,tiles,feeds,writes],[fp.mixed,fp.overlap,fp.tiles,fp.beats,fp.writes]);
  }
  if(save)replay.add(k,[],input,at,expected,s,fp);
  if(name)table.push([name,s.waves,k.words.length,s.issued,s.cycles,fp.mixed,fp.tiles,fp.overlap,
    s.reads,s.writes,s.input,s.output,s.total,s.cold,q.relative?.toPrecision(8)||'',q.peak?.toPrecision(8)||''].join(','));
}
function exercise(src,input,expected,name,save){
  const k=F.compile(src).gpu;
  const q=Z.run(g,k,{capture:3},input,input.byteLength,expected.length);
  validate(q,k,input.byteLength,expected,name,save);
  return q;
}
for(const bf of [false,true]){
  const h=bf?'bf16':'f16',mm=bf?'bmm':'hmm';
  for(let i=0;i<65536;i++){
    const x=expand(i,bf);
    assert.equal(half.expand(i,bf),x);
    assert.equal(half.narrow(x,bf),narrow(x,bf));
    const w=random();
    assert.equal(half.narrow(w,bf),narrow(w,bf));
  }
  for(let r=0;r<(stress?64:4);r++){
    const input=new Uint32Array(512),expected=new Uint32Array(768);
    for(let i=0;i<256;i++){
      const [x,y]=pick(256*r+i),lo=narrow(x,bf),hi=narrow(y,bf);
      input[i]=x;input[i+256]=y;
      expected[i]=lo|hi<<16;expected[i+256]=expand(lo,bf);expected[i+512]=expand(hi,bf);
    }
    exercise('kernel void cast() @ 4 { i32 p=wave_id()*256; v32 h=pack_'+h+'(loadf(p),loadf(p+1024));'+
      ' store64(p+2048,h); storef(p+3072,low_'+h+'(h)); storef(p+4096,high_'+h+'(h)); }',
      input,expected,r===0?'convert_'+h:'',r===0||r===5);
  }
  // 16 rows per store, two different groups in both A and B. K is
  // intentionally shorter than the loaded width. Poison every unused cell.
  const widths=stress?Array.from({length:64},(_,i)=>i+1):[1,3,4,5,7,8,9,17,31,32,33,63,64];
  for(const width of widths){
    const waves=width%4+1,pitch=8*Math.ceil(width/4),rows=width%3===0?(pitch%16?14:13):16;
    const at=rows*2*pitch+waves*256;
    const input=new Uint32Array(at/4),in16=new Uint16Array(input.buffer);
    const expected=new Uint32Array(waves*128);
    for(let i=0;i<rows*pitch;i++){
      const edge=width%5===0&&i%17===0;
      in16[i]=i%(pitch/2)>=width?0x7fff:edge?random()>>>16:narrow(encode((random()|0)/2**29),bf);
    }
    const operand=(side,row,k)=>row>=rows?0:expand(in16[(side*rows+row)*pitch/2+k],bf);
    for(let w=0;w<waves;w++)for(let i=0;i<64;i++){
      let a=0,b=encode((w*64+i-61)/191);
      input[rows*pitch/2+64*w+i]=b;
      for(let k=0;k<width;k++){
        a=fused(operand(0,8*(w&1)+(i>>3),k),operand(1,8*((w>>1)&1)+(i&7),k),a);
        b=fused(operand(0,8*(1-(w&1))+(i>>3),k),operand(1,8*(1-((w>>1)&1))+(i&7),k),b);
      }
      expected[w*64+i]=a;expected[(w+waves)*64+i]=b;
    }
    const src='kernel void tile() @ '+waves+' { i32 id=wave_id(); i32 p=id*256;'+
      ' if(!id){ tile_a(0,'+rows+',0,'+pitch+'); tile_b('+rows*pitch+','+rows+',0,'+pitch+'); }'+
      ' f32 seed=loadf('+rows*pitch*2+'+p); barrier(); i32 a=id&1; i32 b=id>>1;'+
      ' f32 x='+mm+'(a,b,'+width+'); f32 y='+mm+'a(seed,1-a,1-b,'+width+');'+
      ' storef('+at+'+p,x);storef('+(at+waves*256)+'+p,y); }';
    exercise(src,input,expected,width===63?'odd_'+h:'',[1,3,5,8,31,32,63,64].includes(width));
  }
  for(const waves of [1,2,3,4]){
    const name=bf?'bfloat':'mixed',k=F.compile(source(name),{waves}).gpu;
    const q=M.run(g,k,bf);
    assert.equal(q.errors,0);
    assert.equal(q.stats.fp.mixed,131072);assert.equal(q.stats.fp.tiles,512);
    assert.equal(q.stats.reads,5120);assert.equal(q.stats.writes,4096);
    if(waves>1)assert(q.stats.fp.mixed/q.stats.cycles>.98);
    if(waves===3)assert(q.stats.fp.overlap>=4000);
    assert(q.relative<(bf ? .0025 : .0003));
    // Check selected full dot products independently, including K=63/64.
    const values=new Uint16Array(q.input.buffer);
    for(let i=0;i<128;i++){
      let acc=0;
      const j=(73*i+3)%128;
      for(let t=0;t<128;t++){
        const base=(t>>>6)*8192+(t&63);
        acc=fused(expand(values[base+i*64],bf),expand(values[16384+base+j*64],bf),acc);
      }
      assert.equal(q.expected[i*128+j],acc);
    }
    validate(q,k,65536,q.expected,name);
  }
}
assert(chained>0);
for(const bad of ['HMM v1,s1,s0,0','BMMA v1,s0,s0,65','VLOH v0,v1','VPKB v0,v1,v0'])assert.throws(()=>G.assemble(bad));
for(const bad of ['v32 x=hmm(0,0,1);','f32 x=bmm(1,0,65);','f32 x=low_f16(1.0);','v32 x=pack_f16(1.0);',
  'f32 x=hmma(load64(0),0,0,32);','f32 x=bmm(0,0,wave_id());'])assert.throws(()=>F.compile('kernel void bad() { '+bad+' }'),SyntaxError,bad);
for(const word of [0x68100000,0x68100041,0x6b100001]){
  g.power();g.program({words:[word,0],waves:1,budget:256});
  assert.equal(g.execute({allowFault:true}).stats.fault,6);
}
for(const budget of [84,97,171,321]){
  g.power();g.program('.budget '+budget+'\nLI s1,8\nLDA s0,s1,s0,128\nLDB s0,s1,s0,128\nHMM v2,s0,s0,64\nEND');
  assert.equal(g.execute({allowFault:true}).stats.fault,8);
  g.program('VID v1\nVITOF v2,v1\nVPKH v3,v2,v2\nEND');
  assert.equal(g.execute().record.data[130+64]>>>0,half.pair(63,63));
  assert.equal(D.counters(g).mixed,0);
}
console.log('PASS mixed RTL ·',checked,'words,',chained,'chained tiles, both storage codecs and watchdog recovery');
replay.save();
const csv=table.join('\n')+'\n';
fs.writeFileSync('generated/mixed.csv',csv);
if(write)fs.writeFileSync('reports/mixed.csv',csv);
else assert.equal(fs.readFileSync('reports/mixed.csv','utf8').replaceAll('\r',''),csv);
console.log(csv.trim());
