// The same file creates and checks the benchmark kit. Invoke from the
// matching project root, including when using the copy in the extracted ZIP.
const fs=require('node:fs'),path=require('node:path');
const root=process.cwd(),{F,B,host,start,read,assert}=require(root+'/sim/fox2-helper.cjs');
const P=require(root+'/site/fox2-programs.js'),stats=JSON.parse(read('generated/fox2-stats.json'));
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
      for(let i=0;i<476;i++){
        assert.equal(d.run().rc,1);
        kernel+=d.peek(36);
        observations.push(...d.scene.slice(0,19),d.peek(32));
        for(let j=528;j<568;j+=4)observations.push(d.peek(j));
      }
      assert.equal(d.scene[14],1);
    }else{
      assert.equal(d.run({budget:4194304,clocks:4194304}).rc,2);
      kernel=opt?d.peek(6144):d.regs[12];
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
emit('stats.json',fs.readFileSync('generated/fox2-stats.json'));
emit('summary.csv',summary.join('\n')+'\n');
