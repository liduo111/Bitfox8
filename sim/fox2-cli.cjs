// Invoke the installed CLI just like a user, starting outside the source tree.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const {assert,B,read}=require('./fox2-helper.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'fox2-cli-'));
const file=name=>path.join(dir,name);
const site=name=>path.resolve('site',name);
function cli(status,...args){
  const p=spawnSync(process.execPath,[path.resolve('tools/fox.cjs'),...args,'--json'],
    {cwd:dir,encoding:'utf8',maxBuffer:4*1024*1024});
  assert.equal(p.status,status,p.stderr||args.join(' '));
  return status===1?p.stderr:JSON.parse(p.stdout);
}
try{
  const a=cli(0,'compile',site('ridge.fox2'),'-o','game.bfx2','--asm','game.b32','--map','code.json');
  assert.equal(a.format,'BFX2');assert.equal(a.target,'B32');
  assert.equal(a.stats.dot8,48);
  const image=fs.readFileSync(file('game.bfx2'));
  assert.deepEqual(image,fs.readFileSync('generated/fox2-ridge.bfx2'));
  assert.deepEqual(Buffer.from(B.pack(B.assemble(read(file('game.b32'))))),image);
  const map=JSON.parse(read(file('code.json')));
  const src=read(site('ridge.fox2')).split(/\r?\n/);
  const packed=map.listing.filter(row=>row.text.startsWith('DOT8 '));
  assert.equal(packed.length,48);
  assert(packed.every(x=>src[x.line-1].includes('sum +=')));
  assert.equal(cli(0,'inspect','game.bfx2').crc,a.crc);
  const live=cli(0,'run',site('ridge.fox2'),'--frames','31','--profile');
  const raw=cli(0,'run','game.bfx2','--frames','31');
  assert.equal(live.shows,31);assert.equal(raw.state.cycles,live.state.cycles);
  assert.equal(live.profile.dot8,1440);
  assert.deepEqual(live.values.find(x=>x.name==='scores').data,[12136,1876,-14730,-32812]);
  const stats=JSON.parse(read('generated/fox2-stats.json'));
  for(const [mode,args] of [['plain',['--no-opt']],['scalar',['--scalar']],['fast',[]],['compact',['--compact']]]){
    const m=cli(0,'run',site('matrix.fox2'),'--profile',...args);
    const ref=stats.matrix[mode];
    assert.equal(m.state.cycles,ref.cycles);
    assert.equal(m.profile.dot8,ref.dot8);
    assert.equal(m.profile.stackPeak,ref.stackPeak);
    assert.equal(m.values.find(x=>x.name==='elapsed').data[0],ref.kernel);
    assert.deepEqual(m.values[0].data.slice(0,4),[43890,-80103,21791,-11530]);
  }
  fs.copyFileSync(site('stack.fox2'),file('abi.fox'));
  assert.equal(cli(0,'run','abi.fox','--cpu','b32').values[0].data[0],3628800);
  assert.equal(cli(0,'run',site('dot.fox'),'--cpu','b8').values.find(v=>v.name==='result').data[0],1756);
  assert.equal(cli(2,'run','game.bfx2','--budget','1').state.rc,3);
  assert.match(cli(1,'compile',site('dot.fox2'),'-o','test','--map','test'),/distinct/);
  assert.match(cli(1,'run','game.bfx2','--scalar'),/Unsupported/);
  assert.match(cli(1,'run',site('matrix.fox2'),'--held','64'),/63/);
  const heap=cli(0,'run',site('heap.fox2'),'--frames','5').runtime.heap;
  assert.deepEqual([heap.free,heap.largest,heap.reason,heap.consistent],[384,256,'FULL',true]);
  cli(0,'compile',site('signal.fox2'),'-o','tasks.bfx2','--map','tasks.json');
  const tasks=JSON.parse(read(file('tasks.json')));
  assert(tasks.listing.some(r=>r.file==='lib/tasks.fox2'&&r.fileLine>1));
  const signal=cli(0,'run',site('signal.fox2'),'--frames','130','--profile');
  assert.equal(signal.runtime.scheduler.completed,3);
  assert.equal(signal.runtime.heap.live,0);
  assert(!signal.values.some(v=>v.name.startsWith('__fx_')));
  fs.writeFileSync(file('in.bin'),Buffer.from([32,...require('../experiments/digits/model.json').examples[9]]));
  const nine=cli(0,'run',site('digits.fox2'),'--keys','in.bin','--profile');
  assert.equal(nine.shows,65);assert.equal(nine.profile.dot8,444);
  assert.equal(nine.values.find(x=>x.name==='prediction').data[0],9);
  const bare=cli(0,'run',path.resolve('generated/fox2-digits.bfx2'),'--keys','in.bin');
  assert.equal(bare.state.cycles,nine.state.cycles);
  assert.equal(bare.runtime,undefined);
  assert.match(cli(1,'run','tasks.bfx2','--held','1','--keys','in.bin'),/Choose one/);
  fs.writeFileSync(file('invalid.bin'),Buffer.from([64]));
  assert.match(cli(1,'run','tasks.bfx2','--keys','invalid.bin'),/0\.\.63/);
  fs.writeFileSync(file('invalid.bin'),Buffer.alloc(0));
  assert.match(cli(1,'run','tasks.bfx2','--keys','invalid.bin'),/1\.\.9999/);
  console.log('PASS Fox runtime CLI, heap fragmentation, library line map, scheduler, KEY stream and BFX2 round trip');
  fs.writeFileSync(file('trap.fox2'),'u32 x=5;\nvoid main(){u8 a[3];x=a[x];}');
  const trap=cli(2,'run','trap.fox2');
  assert.equal(trap.location.line,2);assert.match(trap.location.detail,/越界/);
  image[image.length-1]^=1;
  fs.writeFileSync(file('bad.bfx2'),image);
  assert.match(cli(1,'inspect','bad.bfx2'),/校验失败/);
  console.log('PASS Fox 2 CLI, B8 selection, 4 optimization settings, CRC, PC map, budget, bounds, trace profiling and image round trip');
}finally{
  fs.rmSync(dir,{recursive:true,force:true});
}
