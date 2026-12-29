const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const R=require('../site/fabric-runs.js'),ref=require('../generated/g7.json');
const dir=fs.mkdtempSync('generated/g7-cli-');
const tmp=file=>path.join(dir,file);
function run(args,success=true){
  const child=spawnSync(process.execPath,['tools/g7.cjs',...args],{encoding:'utf8'});
  assert.equal(child.status,success?0:1,child.stderr+child.stdout+' '+args);
  return child.stdout;
}
try{
  const image='generated/g7-vector.bfg7',source='site/vector.g7';
  const asm=run(['disasm',image]);fs.writeFileSync(tmp('test.g7'),asm);
  const info=JSON.parse(run(['assemble',tmp('test.g7'),'-o',tmp('test.bfg7')]));
  assert.equal(info.words,12);
  assert.deepEqual(fs.readFileSync(tmp('test.bfg7')),fs.readFileSync(image));
  const routine=run(['fox',source]).trim();
  assert.ok(fs.readFileSync('site/dispatch.fox2','utf8').replaceAll('\r','').includes(routine));
  assert.ok(run(['fox',image,'--waves','2','--budget','321']).includes('gpu_begin(2, 321)'));
  run(['fox',image,'--waves','0'],false);run(['fox',image,'--budget','16777216'],false);
  run(['disasm',image,'--waves','3'],false);
  const input=R.pattern(256,41);
  fs.writeFileSync(tmp('in.bin'),Buffer.from(input.buffer));
  const result=JSON.parse(run(['run',image,'--input',tmp('in.bin'),'--range','1024,1024',
      '-o',tmp('out.bin'),'--trace',tmp('ticks.csv')]));
  assert.equal(result.cycles,ref.vector.cycles);assert.equal(result.total,ref.vector.total);
  assert.equal(result.recorded,result.cycles);assert.equal(result.omitted,0);
  assert.equal(fs.readFileSync(tmp('ticks.csv'),'utf8').trim().split('\n').length,result.cycles+1);
  const output=fs.readFileSync(tmp('out.bin'));
  for(const [i,x] of input.entries())assert.equal(output.readInt32LE(i*4),Math.max(0,(x*3+7)^(i&63)));
  const q=JSON.parse(run(['run','site/digits.g7','--input','generated/g7-examples.bin','--waves','2',
       '--range','131072,480','-o',tmp('scores.bin')]));
  assert.equal(q.total,ref.digits[1].gpu[1].total);
  const scores=fs.readFileSync(tmp('scores.bin'));
  for(let i=0;i<10;i++)assert.equal(scores.readInt32LE(i*48+40),i);
  fs.writeFileSync(tmp('bad.bfg7'),'x');
  for(const args of [['run',source,'--waves','5'],['run',image,'--budget','1'],
    ['run',source,'--range','4,32','-o',tmp('bad.bin')],['run',source,'--range','0,262148','-o',tmp('bad.bin')],
    ['run',source,'--args','0,1,2,3,4,5,6,7,8'],['assemble',source,'-o',tmp('in.bin')],
    ['run',source,'--input',tmp('bad.bfg7')],['run',tmp('bad.bfg7')],['run',source,'--waves','3','--waves','2'],
    ['run',source,'--range','0,16','-o',tmp('bad.bin'),'--trace',tmp('bad.bin')]])run(args,false);
  assert.deepEqual(fs.readFileSync(tmp('in.bin')),Buffer.from(input.buffer));assert(!fs.existsSync(tmp('bad.bin')));
  console.log('PASS BFG7 independent CLI, listings, generated Fox upload, shared inputs, AXI output, traces and invalid files');
}finally{fs.rmSync(dir,{recursive:true,force:true})}
