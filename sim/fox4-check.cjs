// Compiler tests exercise the emitted binary on Q8 rather than an AST interpreter.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const F=require('../site/fox4.js'),B=F.isa,F2=require('../site/fox2.js');
const H=require('../site/q8-host.js'),R=require('../site/q8-runs.js');
const src=f=>fs.readFileSync('site/'+f,'utf8');
const open=name=>H.attach(fs.readFileSync('generated/'+name+'.wasm'));
const d=open('q8'),hybrid=open('q8-2p'),stress=process.argv.includes('--stress');
function program(text,options){
  const p=F.compile(text,options);
  assert.equal(p.language,'Fox 4.0');assert.equal(p.target,'Q8');
  assert.deepEqual(p.words,B.assemble(B.listing(B.unpack(B.pack(p)))).words);
  return p;
}
function execute(q,p,n,extra={}){
  q.reset();q.load(p);return q.run(n,extra);
}
const wrap=body=>'use threads; void main(){'+body+'}';
const body='for (u32 i=0; i<10; i++)';
for(const x of [
  'parallel while(1) {}','parallel '+body+' { break; }','parallel '+body+' { i++; }',
  'parallel '+body+' { single {} }','parallel '+body+' { return; }','single { barrier(); }',
  'parallel dynamic(1,4) '+body+' {}','parallel dynamic(4,0) '+body+' {}',
  'parallel for (u32 i=1; i<5; i++){}','static '+body+' { continue; }',
  'static for (u32 i=0; i<KEY; i++) {}','seed_acc(64,0);','dot16(0,0,512);',
  'load_y(KEY,0);','read_acc(thread_id());','pack_q9(5);','atomic_add(1);',
  'u32 a = shared_set(0,0);','u32 thread_id=0;','parallel for(u32 i=0;i<16777216;i++){}'
])assert.throws(()=>F.compile(wrap(x)),SyntaxError,x);
assert.throws(()=>F.compile('void meet(){barrier();} void main(){parallel '+body+'{meet();}}'),SyntaxError);
assert.throws(()=>F.compile('use threads; use threads; void main(){}'),SyntaxError);
for(const bad of [
  'parallel sections {}','parallel sections {section {return;}}',
  'parallel sections {section {single{}}}', 'parallel sections {section {barrier();}}',
  'single {while(1){parallel sections {section {continue;}}}}',
  'while(1){single {continue;}}','parallel sections {'+'section {}'.repeat(65)+'}'
])assert.throws(()=>F.compile(wrap(bad)),SyntaxError);
for(const expr of ['u32 x=meet();','shared_set(0,meet());','if(meet()){}',
  'for(u32 k=0;k<meet();k++){}','u32 x=KEY?0:meet();']){
  assert.throws(()=>F.compile('u32 meet(){barrier();return 1;} void main(){parallel sections {section {'+expr+'}}}'),SyntaxError);
}
assert.throws(()=>F2.compile(wrap('barrier();')),SyntaxError);
assert.throws(()=>F2.compile('void main(){parallel '+body+'{}}'),SyntaxError);
for(const file of ['team','panels','classify','latency','fractal','handoff','signal']){
  const s=program(src(file+'.fox4'));
  assert(s.threads.regions.length&&s.threads.barriers>=2);
  if(file==='panels')assert(s.stats.fusedStores>0);
}
console.log('PASS Fox 4 typed regions, intrinsic diagnostics and BFX2 listing round trips');
for(const length of [1,2,3,4,5,11,32,64]){
  const text=wrap('parallel sections {'+Array.from({length},(_,i)=>
    'section {shared_set('+i*4+',thread_id()+1);}').join('')+'}');
  const plan=program(text);assert.equal(plan.threads.regions[0].tasks,length);
  for(let n=1;n<=4;n++){
    hybrid.reset();hybrid.load(plan);hybrid.upload(0,new Uint32Array(64));
    hybrid.run(n);
    assert(hybrid.read(0,64).words.every((x,i)=>x===(i<length?1+i%n:0)));
  }
}
for(const k of [1,2,4,16,65536,2147483648]){
  const plan=program(wrap('u32 x=shared_get(0);shared_set(4,x/'+k+');shared_set(8,x%'+k+');'));
  for(const x of [0,1,0x80000001,0xffffffff]){
    d.reset();d.load(plan);d.upload(0,Uint32Array.of(x,0,0,0));d.run(1);
    const r=d.read(0,4).words;
    assert.equal(r[1],Math.floor(x/k));assert.equal(r[2],x%k);
  }
}
console.log('PASS 32 sections partitions, nested collective diagnostics and unsigned constant division');
let runs=0;
for(const strategy of ['','block','weighted','dynamic(512,1)','dynamic(512,7)','dynamic(512,4096)']){
  const text=`use threads;
    u32 sum;
    u32 square(u32 x){return x*x;}
    void main(){
      single {shared_set(496,0);}
      parallel ${strategy} for(u32 i=0;i<KEY;i++){
        atomic_add(496,1);
        shared_set(i*4,square(i)+1);
        if(i&1)continue;
        sum+=1;
      }
      atomic_add(500,sum);
      barrier();
      shared_set(520+thread_id()*4,shared_get(496));
    }`;
  const p=program(text);
  for(const q of stress?[d,hybrid]:[hybrid])for(let n=1;n<=4;n++)for(const count of [0,1,2,7,17,117]){
    q.reset();q.load(p);q.upload(0,new Uint32Array(136));
    const r=q.run(n,{keys:count});runs++;
    const arr=q.read(0,136).words;
    for(let i=0;i<120;i++)assert.equal(arr[i],i<count?i*i+1:0);
    assert.equal(arr[124],count);assert.equal(arr[125],Math.ceil(count/2));
    assert(arr.slice(130,130+n).every(x=>x===count));
    assert(r.rows.every(x=>x.barriers===p.threads.barriers));
  }
}
for(const optimize of [true,false]){
  const q=program(wrap('static for(u32 j=0;j<16;j++)shared_set(j*4,j+3);'),{optimize});
  execute(d,q,1);assert.deepEqual(d.read(0,16).words,Uint32Array.from({length:16},(_,i)=>i+3));
}
const late=program(wrap('u32 n=shared_get(0); parallel for(u32 i=0;i<n;i++){shared_set(4,i); n=0;}'));
d.reset();d.load(late);d.upload(0,Uint32Array.of(7,0,0,0));d.run(1);
assert.equal(d.read(0,4).words[1],6);
d.reset();d.load(late);d.upload(0,Uint32Array.of(16777216,0,0,0));assert.equal(d.run(1,{allowError:true}).fault,6);
console.log('PASS',runs,'static and dynamic partitions, empty/tail groups, calls, private state, snapshots');
function matrix(){
  const bytes=require('../site/fabric-runs.js').inputs(13),expected=new Int32Array(1024);
  for(let i=0;i<1024;i++)for(let k=0;k<32;k++)
    expected[i]+=bytes[(i&~31)+k]*bytes[1024+(i&31)*32+k];
  const text=src('matrix.fox2'),old=F2.compile(text);
  assert.deepEqual(old.words,F.compile(text,{autoVector:false}).words);
  const classic=require('../site/b32-host.js').attach(new WebAssembly.Instance(
    new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports);
  classic.power();classic.load(old);classic.launch();const r=classic.run();
  assert.equal(r.rc,2);assert.equal(classic.peek(6144),40161);
  for(let i=0;i<1024;i++)assert.equal(classic.peek(i*4)|0,expected[i]);
  const table=['core,compiler,words,kernel,program','B32,Fox2,'+old.words.length+',40161,'+r.cycles];
  for(const [mode,p] of [['Fox2',old],['Fox4-compact',program(text,{compact:true})],['Fox4-unrolled',program(text,{unrollMatrix:true})],['Fox4',program(text)]]){
    const seen=new Uint8Array(1024);
    let kernel=0;
    const result=execute(d,p,1,{sample(pin){
      if(pin.commit&&pin.insn[0]>>>24===0x47){
        const i=pin.word_addr[0]&65535;
        if(i===1536)kernel=pin.payload[0];
        if(i<1024){seen[i]++;assert.equal(pin.payload[0]|0,expected[i])}
      }
    }});
    assert(seen.every(x=>x===1));assert(kernel);
    table.push(['Q8',mode,p.words.length,kernel,result.clocks].join(','));
  }
  const data=table.join('\n')+'\n';fs.writeFileSync('generated/q8-compiler.csv',data);
  if(!process.argv.includes('--measure'))assert.equal(data,fs.readFileSync('reports/q8-compiler.csv','utf8').replace(/\r/g,''));
  console.log('PASS unchanged matrix.fox2, 1024 values per run, kernel clocks',table.slice(1).map(x=>x.split(',')[3]).join('/'));
}
matrix();
// The repeated kernel handles odd row counts, non-square arrays, padding,
// and multiple accumulator windows. A constant A row cannot drive its loop.
const shapes=[[9,16,16,0],[8,20,32,16],[4,40,16,0],[2,68,16,16],
  [16,8,32,0],[5,32,32,16],[8,16,16,-1],[4,32,32,0]];
for(const [m,n,k,pad] of shapes){
  const stride=pad<0?0:k+pad,cols=n+3,xsize=m*Math.max(stride,k);
  const text=`i32 c[${m*cols}] @ 0;
    i8 a[${xsize}] @ 4096;
    i8 bt[${n*k}] @ 12288;
    void main(){
      for(u32 i=0;i<${xsize};i++)a[i]=i8(i*17-92);
      for(u32 i=0;i<${n*k};i++)bt[i]=i8(i*19+11);
      for(u32 r=0;r<${m};r++){
        for(u32 j=0;j<${n};j++){
          i32 sum=0;
          for(u32 z=0;z<${k};z++)sum+=a[r*${stride}+z]*bt[j*${k}+z];
          c[r*${cols}+j]=sum;
        }
      }
      for(u32 i=0;i<${m*cols};i++)shared_set(i*4,c[i]);
    }`;
  const expected=new Int32Array(m*cols);
  for(let i=0;i<m;i++)for(let j=0;j<n;j++)for(let z=0;z<k;z++)
    expected[i*cols+j]+=(((i*stride+z)*17-92)<<24>>24)*(((j*k+z)*19+11)<<24>>24);
  for(const unrollMatrix of [true,false]){
    const generated=program(text,{unrollMatrix});
    assert.equal(generated.stats.reductions.some(x=>!!x.rowsPerGroup),!unrollMatrix&&stride!==0);
    execute(d,generated,1);
    const out=d.read(0,Math.ceil(expected.length/4)*4).words;
    assert.deepEqual(new Int32Array(out.buffer,0,expected.length),expected);
  }
}
console.log('PASS row-kernel reuse vs full expansion on eight layouts, strides, padding and tails');
for(const length of [3,15,16,17,24,32,48,64,128])for(const offset of [0,1,4,16,8192]){
  const text=`i8 a[128] @ ${offset}; i8 b[128] @ 12288;
  void main(){
    for(u32 i=0;i<128;i++){a[i]=i8(i*13-64);b[i]=i8(i*27+8);}
    i32 sum=-123;
    for(u32 j=0;j<${length};j++)sum+=a[j]*b[j];
    shared_set(0,sum);
  }`;
  const p=program(text);
  let v=-123;
  for(let i=0;i<length;i++)v+=((i*13-64)<<24>>24)*((i*27+8)<<24>>24);
  assert.equal(p.stats.reductions.some(x=>x.lanes===16),!(offset%16||length%16));
  execute(d,p,1);assert.equal(d.read(0,4).words[0]|0,v);
}
const calc='i8 a[16] @ 0;void main(){seed_acc(0,7);i32 x=0;for(u32 i=0;i<16;i++)x+=a[i]*a[i];shared_set(0,read_acc(0)+x);}';
const explicit=program(calc);assert(!explicit.stats.reductions.some(x=>x.lanes===16));
execute(hybrid,explicit,1);assert.equal(hybrid.read(0,4).words[0],7);
const images=[new Uint8Array(64),new Uint8Array(64).fill(63),Uint8Array.from({length:64},(_,i)=>i)];
const model=require('../experiments/digits/model.json');
for(const image of images)for(const task of ['digits','latency'])for(const n of [1,2,3,4]){
  const f=R.fixture(task,{model,images:[image],count:1});
  R.execute(hybrid,f,src(R.programs[task]+'.fox4'),n);
}
console.log('PASS aligned and unaligned reductions, live SIMD slots and 24 single-image paths');
