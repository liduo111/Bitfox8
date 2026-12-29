// Rebuild the exported Fox source and compare both file formats.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const F=require('../site/fox3.js'),G=require('../site/g7.js');
const dir=fs.mkdtempSync('generated/test-lab-');
function invoke(args,success=true){
  const q=spawnSync(process.execPath,['tools/foxlab.cjs',...args],{encoding:'utf8'});
  assert.equal(q.status,success?0:1,q.stderr);
  if(success)return JSON.parse(q.stdout);
}
function run(kind,spec,...args){
  const prefix=path.join(dir,kind);
  fs.writeFileSync(prefix+'.job',JSON.stringify(spec));
  const summary=invoke([kind,'--job',prefix+'.job','-o',prefix,...args]);
  const read=s=>fs.readFileSync(prefix+s),info=JSON.parse(read('.json'));
  const k=F.compile(read('.fox3').toString()).gpu;
  assert.deepEqual(G.unpack(read('.bfg7')).words,k.words);
  assert.deepEqual(G.assemble(read('.g7').toString()).words,k.words);
  assert.equal(info.stats.cycles,summary.cycles);
  const bins=read('.windows.csv').toString().trim().split('\n').slice(1);
  assert.equal(bins.reduce((s,row)=>s+Number(row.split(',')[1]),0),summary.cycles);
  assert.equal(read('.raw.bin').length,info.device.count*4);
  assert.equal(read('.values.bin').length,info.values*4);
  assert(read('.input.bin').length<=info.device.offset);
  if(info.b32){
    const compiled=F.compile(read('.host.fox3').toString());
    assert.deepEqual(compiled.gpu.words,k.words);
    assert.deepEqual(read('.bfx2'),Buffer.from(require('../site/b32.js').pack(compiled.cpu)));
    assert.equal(info.b32.launches.length,2);assert(summary.b32[1]<summary.b32[0]);
  }
  return {info,summary};
}
try{
  const x=run('gemm',{options:{m:2,n:2,k:3,type:'i8'},data:{a:[1,2,3,4,5,6],b:[7,8,9,10,11,12]}},'--tune','cold','--b32');
  assert.deepEqual(x.summary.first,[58,64,139,154]);
  assert.equal(x.info.selection.trials.length,8);
  const y=run('dot',{options:{n:3},data:{x:[1,2,3],y:[4,5,6]}},'--waves','2');
  assert.deepEqual(y.summary.first,[32]);
  const z=run('mlp',{options:{inputs:1,outputs:1,samples:1,hidden:1,type:'bf16'},
    data:{x:[-3],w1:[-2],b1:[-1],w2:[4],b2:[2]}},'--split','--b32');
  assert.deepEqual(z.summary.first,[22]);
  const t=run('mlp',{options:{inputs:1,outputs:1,samples:1,hidden:1,type:'i8',shift:0},
    data:{x:[-3],w1:[-2],b1:[-1],w2:[4],b2:[2]}},'--tune','cycles','--split','--b32');
  assert.deepEqual(t.summary.first,[22]);
  const trials=t.info.selection.trials;
  assert.equal(trials.length,4);
  assert(trials.every(r=>r.algorithm==='split'));
  assert.equal(t.summary.cycles,Math.min(...trials.map(r=>r.cycles)));
  for(const bad of [['m'],['dot','--split'],['gemm','--tune','speed'],['axpy','--waves','5'],['mlp','-o']])invoke(bad,false);
  console.log('PASS Fox library CLI, custom tensors, tuning, profile CSV, rebuild, argument errors');
}finally{
  // Only this process writes to the unique scratch directory.
  for(const f of fs.readdirSync(dir))fs.unlinkSync(path.join(dir,f));
  fs.rmdirSync(dir);
}
