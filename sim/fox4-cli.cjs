'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'q8-cli-'));
const output=name=>path.join(temp,name);
const B=require('../site/b32.js').quad,table=require('../reports/q8-bench.json');
function command(args,bad=false,tool='fox4'){
  const r=spawnSync(process.execPath,['tools/'+tool+'.cjs',...args,'--json'],{encoding:'utf8'});
  if(bad){assert.equal(r.status,1,args.join(' '));assert(r.stderr.trim());return}
  assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout);
}
try{
  const src='site/team.fox4',out=output('threads.bfx2'),map=output('meta.json');
  const listing=output('threads.b32'),dump=output('out.bin'),wave=output('wave.json');
  const c=command(['compile',src,'-o',out,'--map',map,'--asm',listing]);
  const meta=JSON.parse(fs.readFileSync(map,'utf8')),words=B.unpack(fs.readFileSync(out)).words;
  assert.equal(c.target,'Q8');assert.equal(c.words,words.length);
  assert.equal(c.words,meta.listing.length);assert(meta.threads.barriers>0);
  assert.deepEqual(B.assemble(fs.readFileSync(listing,'utf8')).words,words);
  assert.equal(command(['inspect',out]).crc,c.crc);
  for(const file of [src,out,listing]){
    const got=command(['run',file,'--fixture','team','--xmem-out',dump,'--trace',wave,'--from','101','--profile']);
    assert.equal(got.clocks,table.team.runs[3].clocks);
    const data=fs.readFileSync(dump);
    assert.equal(data.readUInt32LE(0),10416);assert.equal(data.readUInt32LE(4),31);
    const {frames}=JSON.parse(fs.readFileSync(wave));assert.equal(frames[0].t,101);
    assert(frames.some(p=>p.commit===15));assert(frames.some(p=>p.pending));
  }
  if(fs.existsSync('tools/fox.cjs')){
    assert.equal(command(['run',src,'--cores','1'],false,'fox').clocks,table.team.runs[0].clocks);
    assert.equal(command(['run',out,'--cpu','q8','--cores','2'],false,'fox').clocks,table.team.runs[1].clocks);
  }
  const custom=output('custom.fox4'),input=output('in.bin');
  fs.writeFileSync(custom,'void main(){shared_set(32+thread_id()*4,shared_get(0)+thread_id()+KEY);}');
  fs.writeFileSync(input,Buffer.from([7,0,0,0]));
  const raw=command(['run',custom,'--xmem-in',input,'--held','8','--range','32,12','--cores','3','--wide','1','--xmem-out',dump]);
  assert(!raw.verified);assert.equal(raw.input,1);
  const data=fs.readFileSync(dump);assert.equal(data.length,12);
  for(let j=0;j<3;j++)assert.equal(data.readUInt32LE(j*4),15+j);
  const folded=command(['compile','site/matrix.fox2','-o',output('folded.bfx2')]);
  const unrolled=command(['compile','site/matrix.fox2','--unroll-matrix','-o',output('full.bfx2')]);
  assert.equal(folded.words,361);assert.equal(unrolled.words,4255);
  command(['compile','site/matrix.fox2','--unroll-matrix','--compact','-o',output('bad.bfx2')],true);
  const matrix=command(['demo','matrix','--wide','2','--plan','clocks']);
  assert.equal(matrix.schedule,'stripe:7-2');assert.equal(matrix.clocks,62288);
  const best=command(['demo','matrix','--plan','cold']);
  assert.equal(best.total,table.matrix.runs[3].total);
  const fit=command(['demo','matrix','--max-dsp','40']);
  assert.equal(fit.physical,2);assert.equal(fit.cluster.dsp48,40);assert.equal(fit.clocks,77947);
  const mixed=command(['demo','matrix','--max-dsp','56']);
  assert.equal(mixed.wide,2);assert.equal(mixed.physical,4);assert.equal(mixed.clocks,62288);
  const single=command(['demo','team','--physical','1']);
  assert.equal(single.clocks,table.team.runs[0].clocks);
  const one=command(['demo','digits','--cores','3','--count','1']);
  assert.equal(one.clocks,table.one.runs[2].clocks);
  const damaged=fs.readFileSync(out);damaged[12]^=4;fs.writeFileSync(out,damaged);
  for(const args of [
    ['run',out],['compile',src,'-o',src],['run',src,'--trace',src],
    ['run',src,'--cores','0'],['run',src,'--wide','5'],['run',src,'--budget','5'],
    ['run',src,'--range','0,8'],['run',src,'--xmem-in',input,'--xmem-out',input],
    ['demo','matrix','--plan','cold','--cores','2'],['demo','digits','--seed','1'],
    ['demo','team','--physical','2','--cores','3'],['demo','team','--physical','1','--wide','0'],
    ['demo','matrix','--max-bram','23'],['demo','matrix','--max-lc','0'],
    ['demo','matrix','--max-dsp','40','--cores','2'],['demo','matrix','--max-dsp','-1'],
    ['demo','team','--plan','clocks'],['demo','toString'],['inspect',src]
  ])command(args,true);
  console.log('PASS Fox 4 CLI source, BFX2, assembly, map, I/O, profiles, plans, trace and failure paths');
}finally{fs.rmSync(temp,{recursive:true,force:true})}
