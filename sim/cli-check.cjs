// Use the CLI as an external consumer would. Keep all derived files local.
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const dir=fs.mkdtempSync(path.resolve('generated','fox-cli-'));
const exe=path.resolve('tools','fox.cjs');
const cli=(...args)=>JSON.parse(execFileSync(process.execPath,[exe,...args,'--json'],{cwd:dir,encoding:'utf8',stdio:'pipe'}));
const file=name=>path.join(dir,name);
try{
  const fox=path.resolve('site/ridge.fox');
  const info=cli('compile',fox,'-o','race.bfx','--asm','race.asm','--map','race.json');
  assert.deepEqual([info.format,info.target,info.entry,info.crc,info.words,info.ram],['BFX1',6,0,0xbd12,214,24]);
  const image=fs.readFileSync(file('race.bfx'));
  assert.deepEqual(image,fs.readFileSync('generated/ridge65.bfx'));
  const table=JSON.parse(fs.readFileSync(file('race.json'),'utf8')),read=cli('inspect','race.bfx');
  assert.equal(read.listing.length,214);
  assert.deepEqual(read.listing,table.listing.map(({pc,word,text})=>({pc,word,text})));
  cli('compile','race.asm','-o','again.bfx');
  assert.deepEqual(fs.readFileSync(file('again.bfx')),image);
  const race=cli('run','race.bfx','--frames','500');
  assert.deepEqual([race.shows,race.totals.clocks,race.ram[14],race.upload.clocks],[476,48829,1,666]);
  assert.equal(cli('run',fox,'--no-opt','--frames','500').totals.clocks,67494);
  const dot=cli('run',path.resolve('site/dot.fox'));
  assert.equal(dot.values.find(v=>v.name==='result').data[0],1756);
  console.log('PASS CLI Fox to BFX1, source map, disassembly, reassembly, race, --no-opt and dot product');
  fs.writeFileSync(file('entry.asm'),'TRAP\nJMP skip\nTRAP\nskip: SET 2,15\nHLT\n');
  cli('compile','entry.asm','--target','2','--entry','1','--asm','resolved.asm');
  cli('compile','resolved.asm','--target','2','--entry','1');
  assert.deepEqual(fs.readFileSync(file('resolved.bfx')),fs.readFileSync(file('entry.bfx')));
  assert.equal(cli('run','entry.bfx').ram[2],15);
  assert.throws(()=>cli('compile','entry.asm','-o','entry.asm'),/distinct path/);
  assert.throws(()=>cli('compile',fox,'--entry','2'),/entry word 0/);
  assert.throws(()=>cli('run','race.bfx','--budget','2'),/budget reached/);
  image[30]^=1;
  fs.writeFileSync(file('broken.bfx'),image);
  assert.throws(()=>cli('inspect','broken.bfx'),/校验失败/);
  console.log('PASS CLI label resolution, custom scene and entry, output path collision, run budget and bad CRC');
}finally{
  for(const entry of fs.readdirSync(dir))fs.unlinkSync(file(entry));
  fs.rmdirSync(dir);
}
