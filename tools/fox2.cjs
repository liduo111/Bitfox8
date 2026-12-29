#!/usr/bin/env node
// Fox 2.0 CLI. Also called by tools/fox.cjs with --cpu b32 or a .fox2 file.
const fs=require('node:fs'),path=require('node:path'),{parseArgs}=require('node:util');
const F=require('../site/fox2.js'),B=require('../site/b32.js'),H=require('../site/b32-host.js');
const Prof=require('../site/fox2-profile.js');
const Inspect=require('../site/fox2-inspect.js');
const X=require('../site/xmem.js');
const help=[
  'Fox 2.0 · B32 / BFX2 · Node.js 20+',
  '  node tools/fox.cjs compile in.fox2 [-o out.bfx2] [--asm out.b32] [--map out.json]',
  '  node tools/fox.cjs run in.fox2|in.bfx2 [--frames 1] [--held 0] [--budget 4194304] [--profile]',
  '  --keys file.bin sends one raw 0..63 byte per dispatch, followed by zero. Replaces --held.',
  '  --xmem-in file.bin uploads at offset 0. --xmem-out results.bin [--range offset,bytes] downloads after SHOW or HLT.',
  '  Byte offsets are 16-aligned, lengths are 4-aligned. Little endian. Default readback is all 256 KiB.',
  '  node tools/fox.cjs inspect in.bfx2',
  'Source options: --scalar (no automatic DOT8), --compact (no outer expansion), --no-opt.',
  'Use --json on any command. A .fox file needs --cpu b32 to select Fox 2.'
].join('\n');
function main(argv=process.argv.slice(2)){
  const {values:v,positionals:p}=parseArgs({args:argv,allowPositionals:true,options:{
    out:{type:'string',short:'o'},asm:{type:'string'},map:{type:'string'},cpu:{type:'string'},
    frames:{type:'string'},budget:{type:'string'},held:{type:'string'},keys:{type:'string'},profile:{type:'boolean'},
    'xmem-in':{type:'string'},'xmem-out':{type:'string'},range:{type:'string'},
    scalar:{type:'boolean'},compact:{type:'boolean'},'no-opt':{type:'boolean'},
    json:{type:'boolean'},help:{type:'boolean',short:'h'}
  }});
  if(!p.length||v.help)return console.log(help);
  const [cmd,file]=p;
  if(p.length!==2||!['compile','run','inspect'].includes(cmd))throw Error(help);
  if(v.cpu!==undefined&&v.cpu!=='b32')throw Error('Fox 2 uses --cpu b32');
  const ext=path.extname(file).toLowerCase(),binary=ext==='.bfx2';
  if(!binary&&!['.fox2','.fox'].includes(ext)||binary&&cmd==='compile'||!binary&&cmd==='inspect')throw Error(help);
  for(const k in v){
    if(cmd!=='compile'&&['asm','out','map'].includes(k)||
       cmd!=='run'&&['frames','held','keys','profile','budget','xmem-in','xmem-out','range'].includes(k)||
       binary&&['scalar','compact','no-opt'].includes(k))throw Error('Unsupported --'+k);
  }
  function num(key,fallback,low,high){
    const a=Number(v[key]??fallback);
    if(!Number.isInteger(a)||a<low||a>high)throw Error('--'+key+' expects '+low+'..'+high);
    return a;
  }
  const build=binary?null:F.compile(fs.readFileSync(file,'utf8'),{
    vector:!v.scalar,compact:v.compact,optimize:!v['no-opt']
  });
  const pkg=binary?B.unpack(fs.readFileSync(file)):B.image(build);
  const {entry,crc,words}=pkg;
  const meta={format:'BFX2',target:'B32',entry,crc,words:words.length,codeBytes:words.byteLength,
    bytes:words.byteLength+12};
  const label='BFX2 · '+meta.codeBytes+' code bytes · entry '+B.hex(entry,4)+' · CRC '+B.hex(crc,4);
  function print(json,plain){console.log(v.json?JSON.stringify(json):plain)}
  if(cmd==='inspect'){
    const listing=Array.from(words,(word,i)=>({word,pc:i*4,text:B.disassemble(word,i*4,words.byteLength)}));
    print({...meta,listing},label+'\n'+B.listing(pkg));return;
  }
  if(cmd==='compile'){
    const out=v.out||file.slice(0,-ext.length)+'.bfx2';
    const paths=[file,out,v.asm,v.map].filter(x=>x!==undefined).map(n=>path.resolve(n).toLowerCase());
    if(new Set(paths).size!==paths.length)throw Error('Please use a distinct path for each output');
    const {asm,words:code,entry:pc,...map}=build;
    if(v.asm)fs.writeFileSync(v.asm,asm+'\n');
    if(v.map)fs.writeFileSync(v.map,JSON.stringify({...map,...meta},null,2)+'\n');
    fs.writeFileSync(out,B.pack(pkg));
    print({...meta,out,optimized:map.optimized,vector:map.vector,compact:map.compact,stats:map.stats,
      staticEnd:map.staticEnd,stackBytes:map.stackBytes},
      out+' · '+label+' · '+map.stats.dot8+' DOT8 · '+map.stats.spillSlots+' spill slots');
    return;
  }
  let keys;
  if(v.keys!==undefined){
    if(v.held!==undefined)throw Error('Choose one of --held or --keys');
    const info=fs.statSync(v.keys);
    if(!info.isFile()||!info.size||info.size>9999)throw Error('--keys expects 1..9999 bytes');
    keys=fs.readFileSync(v.keys);
    if(keys.some(k=>k>63))throw Error('--keys expects byte values 0..63');
  }
  const frames=num('frames',keys?keys.length+1:1,1,10000);
  const held=num('held',0,0,63),budget=num('budget',4194304,1,4194304);
  const mod=new WebAssembly.Module(fs.readFileSync(path.join(__dirname,'../generated/bitfox.wasm')));
  const incoming=v['xmem-in'],outgoing=v['xmem-out'],range=(v.range??'0,262144').split(',').map(Number);
  const [offset,length]=range;
  if(v.range!==undefined&&!outgoing)throw Error('--range needs --xmem-out');
  if(range.length!==2||!Number.isInteger(offset)||offset<0||offset%16||!Number.isInteger(length)||
     length<=0||length%4||offset+length>262144)throw Error('Invalid shared-memory range');
  if(outgoing!==undefined){
    const paths=[file,incoming,outgoing,v.keys].filter(x=>x!==undefined).map(n=>path.resolve(n).toLowerCase());
    if(new Set(paths).size!==paths.length)throw Error('Use distinct input and output paths');
  }
  const chip=new WebAssembly.Instance(mod).exports,d=H.attach(chip),wide=X.attach(chip);
  d.power();const upload=d.load(pkg);d.launch();
  const xmem={};
  if(incoming!==undefined){
    const stat=fs.statSync(incoming);
    if(!stat.isFile()||!stat.size||stat.size%4||stat.size>262144)
      throw Error('--xmem-in expects 4..262144 bytes in complete words');
    const input=fs.readFileSync(incoming);
    const words=Uint32Array.from({length:input.length/4},(_,i)=>input.readUInt32LE(4*i));
    xmem.inputBytes=input.length;xmem.upload=wide.upload(X.BASE,words).clocks;
  }
  const profiler=v.profile?Prof.open(d,build||{}):null;
  let state,shows=0;
  for(let i=0;i<frames;i++){
    state=(profiler||d).run({held,edges:keys?keys[i]||0:i?0:held,budget,clocks:4194304});
    if(state.rc!==1)break;
    shows++;
  }
  const runtime=build?.runtime?Inspect.attach(d,build).snapshot():undefined;
  if(outgoing!==undefined&&[1,2].includes(state.rc)){
    if(wide.read(X.CTRL+16)&3)throw Error('Wait for DMA completion before exporting shared memory');
    const dump=wide.download(X.BASE+offset,length/4),out=Buffer.alloc(length);
    dump.words.forEach((word,i)=>out.writeUInt32LE(word,4*i));
    fs.writeFileSync(outgoing,out);
    xmem.offset=offset;xmem.outputBytes=length;xmem.download=dump.clocks;
  }
  const values=(build?.layout||[]).filter(v=>!v.file).map(v=>Prof.read(d,v));
  const loc=build?.listing[state.pc>>>2];
  const report=profiler?.report();
  const summary=[label,shows+' SHOW · '+state.reason+' at '+B.hex(state.pc,4)+
    (loc?' · line '+loc.line+' '+loc.detail:''),state.cycles+' clocks · '+state.retired+' retired · '+state.stalls+' stalls'];
  if(report)summary.push(report.dot8+' DOT8 · '+report.mac+' MAC · stack peak '+report.stackPeak+
    ' bytes · '+report.spills+' spills · '+report.reloads+' reloads');
  if(runtime?.heap){
    const h=runtime.heap;
    summary.push('heap '+h.used+'/'+h.capacity+' B · peak '+h.peak+' B · '+h.live+' live · largest gap '+
      h.largest+' B · '+h.errors+' errors · last '+h.reason+(h.consistent?'':' · partial update'));
  }
  if(runtime?.scheduler){
    const q=runtime.scheduler;
    summary.push(q.ticks+' ticks · '+q.completed+'/'+q.tasks.length+' tasks completed');
  }
  for(const x of values)summary.push(B.hex(x.addr,4)+' '+x.type+' '+x.name+' = '+x.data.slice(0,12).join(', ')+
    (x.data.length>12?' … ['+x.data.length+']':''));
  if(loc?.file)summary.push(loc.file+' line '+loc.fileLine);
  if(xmem.inputBytes)summary.push('AXI4 upload '+xmem.inputBytes+' B · '+xmem.upload+' clocks');
  if(xmem.outputBytes)summary.push('AXI4 readback '+length+' B @ '+offset+' · '+xmem.download+' clocks');
  print({...meta,upload,shows,state,location:loc,regs:[...d.regs],values,profile:report,runtime,
         ...(Object.keys(xmem).length?{xmem}:{})},summary.join('\n'));
  if(![1,2].includes(state.rc))process.exitCode=2;
}
module.exports=main;
if(require.main===module)try{main()}catch(e){console.error(e.message);process.exitCode=1}
