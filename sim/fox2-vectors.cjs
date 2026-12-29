// The independent Icarus bench recreates each AXI upload and compares
// clock counters, registers and SRAM after executing the program itself.
const fs=require('node:fs');
const {B,F,host,start,read,assert}=require('./fox2-helper.cjs');
const hex=(...words)=>words.map(v=>(v>>>0).toString(16)).join(' ');
const rows=[];
const runtime=process.argv.includes('--runtime');
const stops={heap:10,buffers:6,signal:129,digits:65};
const cases=runtime?Object.keys(stops):['ridge','matrix','stack','dot'];
for(const name of cases){
  const f=F.compile(read('site/'+name+'.fox2'));
  if(runtime||['ridge','matrix'].includes(name))assert.deepEqual(Buffer.from(B.pack(f)),fs.readFileSync('generated/fox2-'+name+'.bfx2'));
  const {d,pkg}=start(host(),f);
  const race=name==='ridge',n=runtime?stops[name]+1:race?476:1;
  const inputs=name==='digits'?[32,...require('../experiments/digits/model.json').examples[3]]:[];
  rows.push(hex(runtime?3:race?1:2,pkg.header,n),hex(...pkg.words));
  for(let frame=0;frame<n;frame++){
    const edges=inputs[frame]||0;
    if(runtime)rows.push(hex(edges));
    const s=d.run({edges});assert.equal(s.rc,race||frame+1<n?1:2);
    const ctl=s.valid | s.running<<1 | s.halted<<2 | s.waiting<<3 | s.req<<4 | s.taking<<5 |
              s.fault<<6 | s.irq<<10 | s.cause<<14 | s.frame<<16;
    const v=[s.cycles,s.pc,ctl,s.retired,s.stalls,s.redirects,s.timer,s.vector,s.epc,...d.regs];
    if(s.valid)v.push(s.insn);
    if(s.req){
      v.push(s.address,s.wr,s.lanes,s.ack);
      if(s.wr)v.push(s.wdata);
      else if(s.ack)v.push(s.rdata);
    }
    if(race){
      for(let a=0;a<40;a+=4)v.push(d.peek(a));
      for(let a=528;a<=564;a+=4)v.push(d.peek(a));
      v.push(...d.scene.slice(0,19),d.scene[247]);
    }else for(let a=0;a<16384;a+=4)v.push(d.peek(a));
    rows.push(hex(...v));
  }
  if(name==='dot')assert.equal(d.peek(0),16108);
  if(name==='digits')assert.equal(d.peek(f.layout.find(x=>x.name==='prediction').addr),3);
  if(name==='stack'){assert.equal(d.peek(0),3628800);assert.equal(d.peek(4),10)}
  console.log(name,pkg.words.length,'words,',d.status().cycles,'clocks, CRC',B.hex(pkg.crc,4));
}
fs.writeFileSync('generated/'+(runtime?'runtime':'fox2')+'-cross.txt',hex(cases.length)+'\n'+rows.join('\n')+'\n');
console.log(runtime?'PASS Fox runtime program vectors, 210 SHOWs and 4 halts with full SRAM':
  'PASS Fox 2 program vectors, 476 game updates and full SRAM for each halted program');
