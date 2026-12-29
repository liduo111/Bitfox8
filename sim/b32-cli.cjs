const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const dir=fs.mkdtempSync('generated/cli32-'),file=name=>path.join(dir,name);
function cli(status,...args){
  const r=spawnSync(process.execPath,['tools/b32.cjs',...args],{encoding:'utf8'});
  assert.equal(r.status,status,args.join(' ')+' '+r.stderr);
  if(!status&&!args.includes('--help'))return JSON.parse(r.stdout||'null');
}
try{
  const flags=['--json'];
  const input='site/ridge.b32',out=file('a.bfx2'),map=file('a.json'),src=file('a.b32'),round=file('r.bfx2');
  cli(0,'--help');
  const info=cli(0,'assemble',input,'-o',out,'--map',map,...flags);
  assert.deepEqual(info,cli(0,'inspect',out,...flags));
  assert.equal(info.words,JSON.parse(fs.readFileSync(map)).list.length);
  cli(0,'disassemble',out,'-o',src);
  cli(0,'assemble',src,'-o',round,...flags);
  assert.deepEqual(fs.readFileSync(round),fs.readFileSync('generated/ridge32.bfx2'));
  const a=cli(0,'run',out,'--frames','476','--peek','552',...flags);
  assert.equal(a.shows,476);assert.equal(a.state.cycles,require('../generated/b32-stats.json').dot.total);
  assert.deepEqual(a.words.slice(0,4).map(x=>x|0),[432,967,-3270,-32934]);
  const samples={stack:3628800,packed:16150,interrupt:141093474,copy:0x11223344};
  for(const [sample,answer] of Object.entries(samples)){
    const z=cli(0,'run','site/'+sample+'.b32','--trace',...flags);
    assert.equal(z.words[0],answer);assert.equal(z.state.rc,2);assert(z.trace.length>0);
    assert.equal(z.regs[13],16384);
  }
  const b=cli(0,'run',out,'--stop','0x0000',...flags);
  assert.equal(b.state.rc,4);assert.equal(b.state.retired,0);
  cli(2,'run',out,'--budget','1');
  cli(1,'assemble',input,'-o',input);
  cli(1,'run',out,'--peek','1');
  cli(1,'run','generated/ridge65.bfx');
  fs.writeFileSync(file('bad.b32'),'trap');
  cli(2,'run',file('bad.b32'));
  fs.writeFileSync(file('bad.bfx2'),fs.readFileSync(out).slice(0,-1));
  cli(1,'run',file('bad.bfx2'));
  console.log('PASS B32 CLI source and BFX2 round-trip, source map, traps, stack, DMA, IRQ, DOT8 and 476 racing updates');
}finally{
  for(const f of fs.readdirSync(dir))fs.unlinkSync(file(f));
  fs.rmdirSync(dir);
}
