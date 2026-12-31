'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const OS=require('../site/foxos.js'),G=require('../site/g7.js');
fs.mkdirSync('generated',{recursive:true});
const tmp=fs.mkdtempSync(path.resolve('generated/foxos-cli-'));
const file=x=>path.join(tmp,x);
function cli(ok,...args){
  const r=spawnSync(process.execPath,['tools/foxos.cjs',...args],{encoding:'utf8'});
  if(r.error)throw r.error;
  assert.equal(r.status,ok?0:1,args.join(' ')+'\n'+r.stderr);
  if(!ok)assert.match(r.stderr,/FoxOS/);
  return r.stdout;
}
function run(...args){return JSON.parse(cli(true,...args,'--json'))}
try{
  for(const [demo,...args] of [['motion','--count','13','--scene','rain','--snapshot'],
    ['duet','--samples','128','--placement','shared'],['relay','--retry','--rounds','1','--width','2'],['pulse','--cores','3'],['tasks','--quantum','128']]){
    const dir=file(demo),s=run('demo',demo,...args,'--dir',dir);
    const a=run('replay',dir);
    assert.equal(s.clocks.execution,a.clocks.execution);
    assert.equal(a.clocks.total,s.clocks.total);
    assert(a.verified);
    if(demo!=='tasks')G.unpack(fs.readFileSync(path.join(dir,'kernel.bfg7')));
    if(demo==='motion'){
      const out=path.join(dir,'output.bin'),data=fs.readFileSync(out);
      data[0]^=1;fs.writeFileSync(out,data);
      assert.match(cli(false,'replay',dir),/^$/);
    }
  }
  cli(true,'compile','site/switch.fox4','-o',file('task.bfx2'),'--asm',file('task.b32'));
  const bytes=fs.readFileSync(file('task.bfx2'));
  const decoded=OS.restore(bytes,{quantum:512});
  assert.deepEqual(OS.isa.assemble(fs.readFileSync(file('task.b32'),'utf8')).words,decoded.words);
  const src=run('run','site/switch.fox4','--xmem-out',file('source.bin'));
  const image=run('run',file('task.bfx2'),'--xmem-out',file('binary.bin'));
  assert.equal(src.clocks.total,image.clocks.total);
  assert.deepEqual(fs.readFileSync(file('source.bin')),fs.readFileSync(file('binary.bin')));
  cli(false,'run',file('task.bfx2'),'--quantum','1024');
  bytes[17]^=1;fs.writeFileSync(file('bad.bfx2'),bytes);
  cli(false,'run',file('bad.bfx2'));
  fs.writeFileSync(file('black.bin'),new Uint8Array(1024));
  assert.equal(run('demo','motion','--pixels',file('black.bin'),'--resident').accuracy,null);
  assert.equal(run('demo','motion','--fault','gpu','--count','9').failure,0x108);
  cli(false,'demo','motion','--pixels',file('black.bin'),'--order','reversed');
  cli(false,'demo','pulse','--count','4');
  cli(false,'run','site/switch.fox4','--range','15,128');
  cli(false,'compile','site/switch.fox4','-o','site/switch.fox4');
  cli(false,'run','site/switch.fox4','--limit','250');
  cli(false,'demo','duet','--samples','17');
  cli(false,'demo','duet','--cores','2');
  console.log('PASS FoxOS CLI, source, BFX2, five boot packages, raw video, watchdog and rejected inputs');
}finally{
  if(path.dirname(tmp)===path.resolve('generated')&&path.basename(tmp).startsWith('foxos-cli-'))
    fs.rmSync(tmp,{recursive:true,force:true});
}
