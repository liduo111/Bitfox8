// Black-box checks. Inspect public results and actual SRAM, never rewrite
// allocator metadata or insert a host operation into the program.
const {F,run,host,start,assert,read}=require('./fox2-helper.cjs');
const Inspect=require('../site/fox2-inspect.js');
const stress=process.argv.includes('--stress');
const cases=[
  ['use io;','找不到标准库'],['use memory; use memory;','重复引入'],
  ['use memory(0);','容量'],['use memory(9);','容量'],['use memory(16384);','容量'],
  ['use math(16);','只有 memory'],['use memory; u32 __fx_foo;','保留前缀'],
  ['use memory; u32 hack(){return __fx_heap[0];}','保留前缀'],
  ['use tasks;','至少一个 task_'],['use tasks; u32 task_a(){return 1;}','任务签名'],
  ['use tasks; '+Array.from({length:9},(_,i)=>'u32 task_x'+i+'(u32 s){return 0;}').join(''),'八个'],
  ['use memory; u32 alloc(u32 n){return n;}','名称冲突'],
  ['use memory(15360); u32 a[512];','16 KiB'],
  ['use memory; u32 f(){return bounded(3,3);}','输入越界'],
  ['use memory; u32 f(){return bounded(3,KEY);}','上界'],
  ['use tensor; u32 f(){return bounded(KEY,0);}','上界'],
  ['use math; u32 f(){return bounded(KEY,16385);}','上界']
];
for(const [src,needle] of cases)assert.throws(()=>F.compile(src+' void main(){}'),e=>e.line&&e.message.includes(needle),src);
const d=host();
const simple='u32 result; void main(){result=17;}';
assert.deepEqual(F.compile(simple).words,F.compile('use math; '+simple).words);
assert(!F.compile(simple).runtime);
const opt=[{},{compact:true},{vector:false},{optimize:false}];
for(const mode of opt){
  const code=`use memory(256);
  u32 ok;
  void main(){
      u32 a=alloc(15);
      u32 b=alloc(32);
      u32 c=alloc(16);
      if(!a || !b || !c || mem_size(a)!=15) trap();
      if(store32(a,1,42) || mem_error()!=MEM_ALIGN) trap();
      if(store8(a,15,42) || mem_error()!=MEM_RANGE) trap();
      if(load32(a,12) || mem_error()!=MEM_RANGE) trap();
      if(fill(a,0xffffffff,2,50) || mem_error()!=MEM_RANGE) trap();
      if(fill(a,1,0xffffffff,50) || mem_error()!=MEM_RANGE) trap();
      if(copy(b,a,16) || mem_error()!=MEM_RANGE) trap();
      if(load8(0,1) || mem_error()!=MEM_STALE) trap();
      if(free(63) || mem_error()!=MEM_STALE) trap();
      if(!fill(a,1,13,0xff) || load32(a,0)!=0xffffff00 || load8(a,14)) trap();
      if(!copy(b,a,15) || load32(b,12)!=0x0000ffff) trap();
      store32(b,0,0x04030201);
      if(!move(b,1,0,4) || load32(b,0)!=0x03020101 || load8(b,4)!=4) trap();
      if(!move(b,0,1,4) || load32(b,0)!=0x04030201) trap();
      if(move(b,20,0,13) || mem_error()!=MEM_RANGE) trap();
      u32 old=a;
      a=resize(a,64);
      if(!a || a==old || load32(a,0)!=0xffffff00 || load8(a,15)) trap();
      if(free(old) || mem_error()!=MEM_STALE) trap();
      if(resize(a,256) || mem_error()!=MEM_FULL || mem_size(a)!=64) trap();
      if(resize(a,5)!=a || resize(a,12)!=a || load8(a,5)) trap();
      if(store8(old,0,1) || !free(a) || free(a)) trap();
      if(alloc(0) || alloc(257) || mem_error()!=MEM_SIZE) trap();
      if(!free(b) || !free(c) || mem_live() || mem_largest()!=256) trap();
      u32 full=alloc(256);
      if(!full || mem_free() || mem_largest() || load32(full,16)) trap();
      free(full);
      ok=17;
  }`;
  const r=run(d,code,mode);
  assert.equal(r.mem('ok')[0],17);
  const info=Inspect.attach(d,r.f).snapshot().heap;
  assert(info.consistent&&info.free===256&&info.peak===256);
  assert.equal(r.f.runtime.base%16,0);
  assert(r.f.runtime.linked.includes('resize')&&!r.f.runtime.linked.includes('dot_i8'));
  const guards=`use math; u32 outbox[4];void main(){u32 p=bounded(KEY,4);`;
  // The proof must be invalidated by ANY write, including dead branches.
  for(const body of ['p=4;outbox[p]=1;','p=0xffffffff;outbox[p]=1;',
    'if(!KEY){p=4;} outbox[p]=42;','outbox[p+4]=1;']){
    const fail=run(d,guards+body+'}',mode,6);
    assert.equal(fail.s.fault,6);
  }
  const guard=run(d,'use math; u32 x; void main(){ x=bounded(KEY-1, 3); }',mode,6);
  assert.equal(guard.s.fault,6);
  const trap=run(d,'use tasks; u32 task_bad(u32 n){return run_tasks(2);}void main(){run_tasks(2);}',mode,6);
  assert.equal(trap.f.listing[trap.s.pc>>>2].file,'lib/tasks.fox2');
  assert.equal(trap.s.fault,6);
}
const limit=run(d,`use memory(1024); u32 total;
void main(){
    u32 handles[32];
    for(i32 i=0;i<32;i++)handles[i]=alloc(1);
    if(alloc(1) || mem_error()!=MEM_HANDLES || mem_free()!=512) trap();
    for(i32 i=0;i<32;i++)free(handles[i]);
    if(mem_largest()!=1024 || mem_live())trap();
    total=mem_free();
}`);
assert.equal(limit.mem('total')[0],1024);
console.log('PASS',cases.length,'import and range diagnostics, 4 build modes, tags, 32 slots, overflow, resize, overlapping move and guard invalidation');

for(const mode of opt){
  // Keep guards for optimized iterations that cannot actually run. A
  // literal outside an array is still diagnosed by the type checker.
  for(const size of [16,32,48,64,112,128,144,15360]){
    const tiny=run(d,'use memory('+size+'); use tensor; void main(){'+
      'u32 a=alloc(1); if(!a || !store8(a,0,3))trap();'+
      (size===16?'if(matmul_i8(a,a,a,1) || mem_error()!=MEM_ALIAS) trap();':
        'u32 b=alloc(4); if(!matmul_i8(b,a,a,1) || load32(b,0)!=9) trap(); free(b);')+
      'free(a); u32 h=alloc(HEAP_BYTES); if(!h || load8(h,0) || load8(h,HEAP_BYTES-1))trap(); free(h);}',mode);
    assert.equal(tiny.mem('__fx_used')[0],0);
  }
  const fill='u32 a[3]; void main(){for(u32 i=0;i<4;i++){a[i]=5;}}';
  assert.equal(run(d,fill,mode,6).s.fault,6);
  const shift=run(d,'u32 result; void main(){u32 a=0; u32 b=1;'+
    'for (u32 k=0;k<4;k++){a |= b << (8*k); b++;}'+
    'u32 i=0; u32 n=10; while(i<n){i++; if(i==1)continue; if(i==7)break; a+=i;}'+
    'while(n<i){trap();} result=a;}',mode);
  assert.equal(shift.mem('result')[0],0x04030201+20);
  const tasks=run(d,'use tasks;u32 total;'+
    Array.from({length:8},(_,i)=>'u32 task_'+i+'(u32 step){if(task_id()!='+i+'||step)trap();total+=task_id();return 0;}').join('')+
    'void main(){if(run_tasks(0)||ticks()||tasks_left()!=8)trap();run_tasks(1);}',mode,1);
  assert.equal(tasks.mem('total')[0],28);
  assert.equal(d.run().rc,2);
}
const resuming=F.compile('use tasks;u32 result;u32 task_wait(u32 step){result++;return step?0:3;}'+
  'void main(){if(run_tasks(2)||ticks()!=2)trap();if(!run_tasks(2)||ticks()!=4||tasks_left())trap();'+
  'if(!run_tasks(100)||ticks()!=4||task_id()!=0xffffffff)trap();}');
start(d,resuming);
const watch=Inspect.attach(d,resuming);
for(const calls of [1,1,1,2]){assert.equal(d.run().rc,1);assert.equal(watch.first('result'),calls)}
assert.equal(d.run().rc,2);
// Build an isolated fixture with the counter initialized just before
// exhaustion. The tagged allocation and all subsequent writes run on B32.
const code=['b32','fox-parse','fox2-check','fox2-regs','fox2-loops','fox2-link','fox2']
  .map(n=>read('site/'+n+'.js')).join('\n');
const fixture=read('site/lib/memory.fox2').replace('u32 __fx_seq;','u32 __fx_seq = 0x03fffffe;');
const last=require('node:vm').runInNewContext(code+'\nFox2.compile(source)',{
  files:{'lib/memory.fox2':fixture},
  source:'use memory(16);void main(){u32 h=alloc(4);if(h!=0xffffffc1||!free(h))trap();'+
    'if(alloc(4)||mem_error()!=MEM_GENERATION||mem_live())trap();}'});
start(d,last);assert.equal(d.run().rc,2);
console.log('PASS 16..15360 byte heaps, guarded expansions, empty and rotated loops, final generation fixture, eight tasks and pause/resume');

// Independent model of the public 16-byte allocation policy. A flat
// occupancy bitmap and JS byte arrays avoid sharing the Fox list logic.
let seed=0x45687101;
const rnd=()=>seed=(Math.imul(seed,1664525)+1013904223)>>>0;
const pick=n=>(rnd()>>>9)%n;
let transitions=0;
for(const mode of (stress?opt:[{}, {optimize:false}])){
  const count=stress?512:96,N=1024;
  const ops=Array.from({length:count},()=>pick(5)|(pick(12)<<4)|(pick(242)<<8)|(pick(256)<<16));
  const source=`use memory(1024);
  u32 script[`+count+`]={`+ops.join(',')+`};
  u32 handles[12];u32 result;
  void main(){
      for(u32 i=0;i<`+count+`;i++){
          u32 cmd=script[i];
          u32 j=(cmd>>4)&15;
          u32 size=(cmd>>8)&255;
          u32 h=handles[j];
          u32 op=cmd&15;
          if(!h){
              result=alloc(size);
              handles[j]=result;
          }else if(!op){
              result=free(h);
              handles[j]=0;
          }else if(op==1){
              result=resize(h,size);
              if(result)handles[j]=result;
          }else if(op==2)result=fill(h,0,size,cmd>>16);
          else if(op==3)result=store8(h,size,cmd>>16);
          else result=load8(h,size);
          show();
      }
  }`;
  const image=F.compile(source,mode),m=host();
  start(m,image);
  const watch=Inspect.attach(m,image),slots=Array(12).fill(null);
  let id=0;
  const bitmap=omit=>{
    const bits=Array(N/16).fill(0);
    for(const b of slots)if(b&&b!==omit)bits.fill(1,b.at/16,Math.ceil((b.at+b.bytes.length)/16));
    return bits;
  };
  const firstFit=(size,self)=>{
    const used=bitmap(self);
    function fits(at){return at+size<=N&&!used.slice(at/16,Math.ceil((at+size)/16)).some(Boolean)}
    if(self&&fits(self.at))return self.at;
    if(self)return firstFit(size,null);
    for(let at=0;at<N;at+=16)if(fits(at))return at;
    return -1;
  };
  for(const cmd of ops){
    const op=cmd&15,j=(cmd>>>4)&15,n=cmd>>>8&255,value=cmd>>>16;
    const now=slots[j];
    let rc=0,error=0;
    if(!now||op===1){
      const at=firstFit(n,now);
      if(!n)error=1;
      else if(at<0)error=2;
      else{
        const bytes=new Uint8Array(n);
        if(now)bytes.set(now.bytes.slice(0,n));
        let tag=1;
        while(slots.some(b=>b&&(b.handle&63)===tag))tag++;
        rc=now&&now.at===at?now.handle:(++id<<6)|tag;
        slots[j]={handle:rc,bytes,at};
      }
    }else if(!op){slots[j]=null;rc=1}
    else if(n+(op===2?0:1)>now.bytes.length)error=5;
    else if(op===2){now.bytes.fill(value,0,n);rc=1}
    else if(op===3){now.bytes[n]=value;rc=1}
    else rc=now.bytes[n];
    assert.equal(m.run().rc,1);
    const h=watch.snapshot().heap;
    assert(h.consistent);
    assert.equal(h.error,error);
    assert.equal(watch.first('result'),rc);
    assert.deepEqual(watch.get('handles'),slots.map(s=>s?.handle||0));
    assert.equal(h.live,slots.filter(Boolean).length);
    assert.equal(h.used,bitmap(null).reduce((x,y)=>x+16*y,0));
    for(const block of h.blocks){
      const b=slots.find(b=>b?.handle===block.handle);
      assert.equal(block.offset,b.at);
      assert.deepEqual(watch.bytes(block),[...b.bytes]);
    }
    transitions++;
  }
  assert.equal(m.run().rc,2);
}
console.log('PASS',transitions,'seeded allocator transitions, independent occupancy, block addresses, tags and all live bytes');

let products=0,dots=0;
const dims=[[1,1,1],[2,3,5],[3,2,7],[1,4,8],[4,3,12],[1,1,32],[3,4,32],[1,8,32],[6,5,31],[4,4,64]];
if(stress)for(let i=0;i<20;i++)dims.push([1+pick(6),1+pick(8),1+pick(43)]);
for(const [m,n,k] of dims){
  const src=`use memory(2048); use tensor;
  i32 c[`+(m*n)+`]; i32 dot;
  void main() {
      u32 a=alloc(`+m*k+`);
      u32 bt=alloc(`+n*k+`);
      u32 output=alloc(`+4*m*n+`);
      u32 seed=random_i8(a,13);
      random_i8(bt,seed);
      dot=dot_i8(a,bt,`+k+`,-100);
      if(!matmul_i8(output,a,bt,`+k+`))trap();
      for(u32 j=0;j<`+m*n+`;j++)c[j]=i32(load32(output,j*4));
      free(output);
      free(bt);
      free(a);
  }`;
  let v=13n;
  const sample=()=>{v=(v*1664525n+1013904223n)&0xffffffffn;return BigInt.asIntN(8,v>>24n)};
  const a=Array.from({length:m*k},sample),b=Array.from({length:n*k},sample);
  const ref=Array.from({length:m*n},(_,j)=>{
    let sum=0n;
    for(let i=0;i<k;i++)sum+=a[Math.floor(j/n)*k+i]*b[(j%n)*k+i];
    return Number(sum);
  });
  for(const options of stress?opt:[{}]){
    const r=run(d,src,options);
    assert.deepEqual(r.mem('c'),ref);
    assert.equal(r.mem('dot')[0],ref[0]-100);
    assert.equal(r.mem('__fx_used')[0],0);
    products+=ref.length;dots++;
  }
}
const invalid=run(d,`use tensor; u32 errors;
void main(){
    u32 a=alloc(32);
    u32 bt=alloc(32);
    u32 c=alloc(8);
    store32(c,0,17);
    if(matmul_i8(c,a,bt,0)||mem_error()!=MEM_SHAPE)trap();
    if(matmul_i8(c,a,bt,3)||mem_error()!=MEM_SHAPE)trap();
    if(matmul_i8(c,a,bt,8)||mem_error()!=MEM_RANGE)trap();
    if(matmul_i8(a,a,bt,32)||mem_error()!=MEM_ALIAS)trap();
    if(dot_i8(a,bt,33,1)||mem_error()!=MEM_RANGE)trap();
    free(a);
    if(matmul_i8(c,a,bt,32)||mem_error()!=MEM_STALE)trap();
    if(load32(c,0)!=17)trap();
    errors=mem_errors();
}`);
assert.equal(invalid.mem('errors')[0],6);
console.log('PASS',products,'signed matrix elements,',dots,'dot products, non-square and odd lengths, shape, bounds, alias and stale errors');
const sat=x=>Math.max(-32768,Math.min(32767,x));
const qmul=(a,b)=>sat(Math.sign(a*b)*Math.floor((Math.abs(a*b)+16384)/32768))|0;
const sample16=()=>[(rnd()<<16>>16),-32768,32767,1,-1,0,16384,-16384][pick(8)];
const q=Array.from({length:stress?200:48},()=>[sample16(),sample16()]);
const fix=run(d,`use math; i16 input[`+q.length*2+`]={`+q.flat().join(',')+`};
i16 output[`+q.length*3+`]; void main(){
    for (i32 i=0;i<`+q.length+`;i++){
        i16 a=input[2*i]; i16 b=input[2*i+1];
        output[3*i]=q15_mul(a,b);output[3*i+1]=q15_add(a,b);output[3*i+2]=q15_sub(a,b);
    }
    if(abs_sat(-2147483648)!=2147483647 || relu8(-1)!=0 || sat8(-300)!=-128)trap();
}`);
assert.deepEqual(fix.mem('output'),q.flatMap(([a,b])=>[qmul(a,b),sat(a+b),sat(a-b)]));
console.log('PASS',q.length*3,'Q15 signed multiply/add/subtract, saturating corner cases and ties');
