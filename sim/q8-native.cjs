// Prepare the independent full-SoC Verilator replay. Compact signatures
// locate timing disagreements. Final result words are compared directly.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const R=require('../site/q8-runs.js'),F=require('../site/fox4.js');
const model=require('../experiments/digits/model.json'),test=fs.readFileSync('experiments/digits/test.bin');
const circuit=fs.readFileSync('generated/q8.wasm');
const base=process.argv[2],stress=process.argv.includes('--stress');
const image=task=>F.compile(fs.readFileSync('site/'+(R.programs[task]||task)+'.fox4','utf8'));
const words=a=>Buffer.from(Uint32Array.from(a).buffer);
const packet=(name,...parts)=>fs.writeFileSync(path.join(base,name+'.bin'),Buffer.concat(parts));
const jobs=[];
for(const [task,count,cores] of [
  ['team',0,4],['latency',1,4],['digits',10,3],['matrix',0,4],
  ...(stress?[['matrix',0,1],['digits',2000,4],['digits',2000,1],['fractal',0,4],['signal',0,4]]:[])
]){
  const f=R.fixture(task,{count,model,test}),program=image(task);
  const name=[task,count,cores].join('-'),blocks=[];
  let hash=0x811c9dc5,samples=0;
  function add(v){hash=Math.imul(hash^v,16777619)>>>0}
  function observe(p){
    add(p.elapsed);add(p.valid|(p.commit<<4)|(p.reg_we<<8)|(p.halted<<12)|(p.barrier<<16)|(p.dot_issue<<20));
    add(p.access|(p.accepted<<4)|(p.ready<<8)|(p.l1_hit<<12)|(p.l2_hit<<16));
    add(p.reading|(p.writing<<8)|(p.locked<<16)|(p.merged<<24));
    for(let i=0;i<cores;i++){
      add(p.pc[i]);
      if(p.valid>>i&1)add(p.insn[i]);
      if(p.reg_we>>i&1){add(p.reg_dst>>>(4*i)&15);add(p.reg_data[i])}
      if(p.access>>i&1){
        add(p.word_addr[i>>1]>>>(16*(i&1))&65535);
        if((p.action>>>(2*i))&3)add(p.payload[i]);
      }
    }
    if(!(++samples%256))blocks.push(hash);
  }
  const {raw,stats:s}=R.execute(circuit,f,program,cores,{observe});
  assert.equal(samples,s.clocks-1);
  if(samples%256)blocks.push(hash);
  const header=[cores,f.input.length,f.offset,raw.length,s.clocks,blocks.length,
    ...s.rows.flatMap(q=>[q.cycles,q.retired,q.stalls,q.redirects])];
  packet(name,words(header),words(blocks),words(f.input),words(raw),F.isa.pack(program));
  jobs.push(name);
  console.log('Portable',name,s.clocks,blocks.length,'checkpoints');
}
fs.writeFileSync(path.join(base,'jobs.txt'),jobs.join('\n')+'\n');
const matrix=R.fixture('matrix');
packet('handoff',words(matrix.input),words(matrix.expected),F.isa.pack(image('handoff')));
