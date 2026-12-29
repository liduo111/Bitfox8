#!/usr/bin/env node
// Offline BFX2 CLI. No package installation beyond Node.js.
const fs=require('node:fs'),path=require('node:path'),{parseArgs}=require('node:util');
const B=require('../site/b32.js'),H=require('../site/b32-host.js');
const usage=[
  'Bitfox B32 · Node 20+',
  '  node tools/b32.cjs assemble in.b32 -o out.bfx2 [--map out.json]',
  '  node tools/b32.cjs disassemble in.bfx2 [-o out.b32]',
  '  node tools/b32.cjs inspect in.b32|in.bfx2 [--json]',
  '  node tools/b32.cjs run in.b32|in.bfx2 [--frames 1] [--budget 262144] [--held 0]',
  '                                       [--stop bytePC] [--peek address] [--trace] [--json]',
  'Runs the shipped RTL CPU model to SHOW, HLT or a breakpoint. Use the B32 workbench to render.'
].join('\n');
function main(){
  const {values:v,positionals:p}=parseArgs({allowPositionals:true,options:{
    out:{type:'string',short:'o'},map:{type:'string'},frames:{type:'string'},budget:{type:'string'},
    held:{type:'string'},stop:{type:'string'},peek:{type:'string'},
    trace:{type:'boolean'},json:{type:'boolean'},help:{type:'boolean',short:'h'}
  }});
  if(v.help||!p.length)return console.log(usage);
  const [cmd,input]=p;
  if(p.length!==2||!['assemble','disassemble','inspect','run'].includes(cmd))throw Error(usage);
  function number(name,def,min,max){
    if(v[name]===undefined)return def;
    const n=Number(v[name]);
    if(!v[name].trim()||!Number.isInteger(n)||n<min||n>max)throw Error('--'+name+' expects '+min+'..'+max);
    return n;
  }
  for(const k of Object.keys(v)){
    if(k==='json'&&cmd==='disassemble'||k==='map'&&cmd!=='assemble'||
       k==='out'&&!['assemble','disassemble'].includes(cmd)||
       ['frames','budget','held','stop','peek','trace'].includes(k)&&cmd!=='run')
      throw Error('Unsupported --'+k+' for '+cmd);
  }
  const ext=path.extname(input).toLowerCase();
  const binary=ext==='.bfx2';
  if(!binary&&ext!=='.b32')throw Error('Expected B32 assembly (.b32) or BFX2 (.bfx2)');
  if(cmd==='assemble'&&(binary||!v.out)||cmd==='disassemble'&&!binary)throw Error(usage);
  const paths=[input,v.out,v.map].filter(Boolean).map(f=>path.resolve(f).toLowerCase());
  if(new Set(paths).size<paths.length)throw Error('Input and output paths must be different');
  const code=binary?null:B.assemble(fs.readFileSync(input,'utf8'));
  const pkg=code?B.image(code):B.unpack(fs.readFileSync(input));
  const meta={words:pkg.words.length,bytes:pkg.words.byteLength,entry:pkg.entry,crc:pkg.crc};
  const desc=meta.words+' / 16384 words · entry '+B.hex(meta.entry,4)+' · CRC '+B.hex(meta.crc,4);
  if(cmd==='assemble'){
    fs.writeFileSync(v.out,B.pack(pkg));
    if(v.map)fs.writeFileSync(v.map,JSON.stringify({...meta,symbols:Object.fromEntries(code.symbols),list:code.list},null,2)+'\n');
  }
  if(cmd==='disassemble'){
    const s=B.listing(pkg)+'\n';
    if(v.out)fs.writeFileSync(v.out,s);else process.stdout.write(s);
    return;
  }
  if(cmd!=='run')return console.log(v.json?JSON.stringify(meta):desc);
  const frames=number('frames',1,1,10000),budget=number('budget',262144,1,4194304);
  const held=number('held',0,0,63),stop=number('stop',-1,0,meta.bytes-4),base=number('peek',0,0,16380);
  if(stop>=0&&stop%4||base%4)throw Error('PC and word peek must be 4-byte aligned');
  const wasm=new WebAssembly.Module(fs.readFileSync(path.join(__dirname,'../generated/bitfox.wasm')));
  const d=H.attach(new WebAssembly.Instance(wasm).exports);
  d.power();const upload=d.load(pkg);d.launch();
  let state,shows=0;
  for(let i=0;i<frames;i++){
    state=d.run({held,edges:i?0:held,stop,budget});
    if(state.rc!==1)break;
    shows++;
  }
  const regs=[...d.regs];
  const words=Array.from({length:Math.min(16,(16384-base)/4)},(_,i)=>d.peek(base+i*4));
  const trace=v.trace?d.trace().map(r=>({...r,text:B.disassemble(r.word,r.pc)})):undefined;
  const clock='AXI upload '+upload.hostCycles+' clocks · '+shows+' SHOW · '+state.reason+' at '+B.hex(state.pc,4);
  const lines=[desc,clock,state.retired+' retired · '+state.cycles+' clocks · '+state.stalls+' stalls · '+state.redirects+' redirects'];
  for(let i=0;i<16;i+=4)lines.push(regs.slice(i,i+4).map((n,j)=>('r'+(i+j)).padEnd(3)+' '+B.hex(n)).join('  '));
  lines.push('SRAM '+B.hex(base,4)+'  '+words.map(n=>B.hex(n)).join(' '));
  if(trace)for(const r of trace)lines.push(r.cycle+'  '+B.hex(r.pc,4)+'  '+r.text);
  console.log(v.json?JSON.stringify({...meta,upload,shows,state,regs,base,words,trace}):lines.join('\n'));
  if(![1,2,4].includes(state.rc))process.exitCode=2;
}
try{main()}catch(err){console.error(err.message);process.exitCode=1}
