// The same file creates and checks the benchmark kit. Invoke from the
// matching project root, including when using the copy in the extracted ZIP.
const fs=require('node:fs'),path=require('node:path');
const root=process.cwd(),{F,B,host,start,read,assert}=require(root+'/sim/fox2-helper.cjs');
const P=require(root+'/site/fox2-programs.js'),stats=JSON.parse(read('generated/fox2-stats.json'));
const {capture}=require(root+'/sim/fox2-stores.cjs');
const Inspect=require(root+'/site/fox2-inspect.js');
const build=process.argv[2]==='--build',base=build?path.resolve(process.argv[3]):__dirname;
const asset=name=>path.join(base,name);
function emit(file,content){
  const p=asset(file);
  if(build){fs.mkdirSync(path.dirname(p),{recursive:true});fs.writeFileSync(p,content,{flag:'wx'})}
  assert.deepEqual(fs.readFileSync(p),Buffer.from(content),file);
}
const controls={'ridge.b32':read('site/ridge.b32')};
for(const f of ['matrix-dot8.b32','matrix-mac.b32','matrix-tiled.b32','network.inc'])
  controls[f]=read('experiments/fox2/'+f);
const summary=['program,mode,code_bytes,crc,windows,cycles_in_windows,mean_cycles,total_cycles,retired,loads,stores,stalls,stack_peak_bytes,dot8,spills,reloads'];
const decisions=[],ticks={},stores={};
let matrix;
for(const name of ['ridge','matrix']){
  const fox=read('site/'+name+'.fox2'),race=name==='ridge',windows=race?475:1;
  emit(name+'/'+name+'.fox2',fox);
  let first;
  for(const mode of P.modes){
    const opt=P.options[mode],stem=name+'/'+mode;
    const f=opt?F.compile(fox,opt):B.assemble(P.assembly(name,mode,controls));
    const s=stats[name][mode],asm=opt?f.asm:P.assembly(name,mode,controls);
    emit(stem+'.b32',asm.trimEnd()+'\n');
    const bytes=B.pack(f);
    emit(stem+'.bfx2',bytes);
    assert.deepEqual(B.pack(B.assemble(read(asset(stem+'.b32')))),bytes);
    if(opt){
      const {asm,words,...map}=f;
      emit(stem+'.map.json',JSON.stringify({...map,codeBytes:words.byteLength,crc:s.crc},null,2)+'\n');
    }
    const {d,pkg}=start(host(),B.unpack(fs.readFileSync(asset(stem+'.bfx2'))));
    assert.equal(pkg.crc,s.crc);
    let kernel=0;
    const observations=[];
    if(race){
      ticks[mode]=[];
      let prev=0;
      for(let i=0;i<476;i++){
        const state=d.run();
        assert.equal(state.rc,1);
        const measured=d.peek(36),total=state.cycles-prev;
        assert(total>measured);
        if(!i)assert.equal(measured,0);
        kernel+=measured;
        ticks[mode].push([i?measured:'',total]);
        prev=state.cycles;
        const result=i?[d.peek(32),...[552,556,560,564].map(addr=>d.peek(addr)|0)]:['','','','',''];
        if(!first)decisions.push([i+1,i||'',...result]);
        else assert.deepEqual(result,decisions[i].slice(2));
        observations.push(...d.scene.slice(0,19),d.peek(32));
        for(let j=528;j<568;j+=4)observations.push(d.peek(j));
      }
      assert.equal(d.scene[14],1);
    }else{
      const timeline=capture(d);
      stores[mode]=timeline.times;
      kernel=opt?d.peek(6144):d.regs[12];
      assert.equal(timeline.kernel,kernel);
      if(!first)matrix=timeline.values;
      else assert.deepEqual(timeline.values,matrix);
      for(let i=0;i<6144;i+=4)observations.push(d.peek(i)|0);
      if(!first)emit('matrix/C.csv',Array.from({length:32},(_,i)=>observations.slice(i*32,i*32+32).join(',')).join('\n')+'\n');
    }
    if(first)assert.deepEqual(observations,first,name+' / '+mode);else first=observations;
    const state=d.status();
    assert.equal(kernel,s.kernel);assert.equal(state.cycles,s.cycles);assert.equal(state.retired,s.retired);
    summary.push([name,mode,s.codeBytes,B.hex(s.crc,4),windows,s.kernel,(kernel/windows).toFixed(6),
      s.cycles,s.retired,s.loads,s.stores,s.stalls,s.stackPeak,s.dot8,s.spills,s.reloads].join(','));
  }
  console.log('PASS',name,'all seven kits match source, listing, program, results and calibrated counts');
}
// Include the same product in the runtime cartridge. Read the allocator's
// assigned address after SHOW 3, then capture its kernel up to SHOW 4.
const buffers=F.compile(read('site/buffers.fox2'));
assert.deepEqual(Buffer.from(B.pack(buffers)),fs.readFileSync('generated/fox2-buffers.bfx2'));
const {d}=start(host(),buffers),view=Inspect.attach(d,buffers);
for(let i=1;i<=3;i++){
  assert.equal(d.run().rc,1);
  assert.equal(view.first('phase'),i);
}
const out=view.snapshot().heap.blocks.find(b=>b.handle===view.first('c'));
assert.equal(out.size,4096);
const dynamic=capture(d,{addr:out.addr,rc:1});
assert.equal(view.first('phase'),4);
assert.equal(dynamic.kernel,view.first('elapsed'));
assert.equal(dynamic.kernel,JSON.parse(read('generated/fox2-runtime.json')).buffers.elapsed);
assert.deepEqual(dynamic.values,matrix);
stores.buffers=dynamic.times;

function csv(file,header,rows){
  for(const row of rows)assert.equal(row.length,header.length);
  emit(file,[header,...rows].map(r=>r.join(',')).join('\n')+'\n');
}
csv('ridge/updates.csv',
  ['update','decision','action','left','straight','right','boost',...P.modes.flatMap(m=>[m+'_decision',m+'_update'])],
  decisions.map((row,i)=>[...row,...P.modes.flatMap(m=>ticks[m][i])]));
const modes=[...P.modes,'buffers'];
csv('matrix/stores.csv',['row','col','value',...modes.map(m=>m+'_store')],
  matrix.map((n,i)=>[i>>5,i&31,n,...modes.map(m=>stores[m][i])]));
console.log('PASS 475 decisions and 476 update costs per build, 8192 timestamped writes for eight matrix kernels');
require(root+'/experiments/fox2/layout.cjs').measure(emit);
emit('stats.json',fs.readFileSync('generated/fox2-stats.json'));
emit('summary.csv',summary.join('\n')+'\n');
