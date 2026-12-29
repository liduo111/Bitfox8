#!/usr/bin/env node
// Standalone BFG7 tool. It drives the same registers as the browser.
const fs=require('node:fs'),path=require('node:path');
const G=require('../site/g7.js'),H=require('../site/g7-host.js'),X=require('../site/xmem.js');
const help=[
  'node tools/g7.cjs assemble source.g7 -o image.bfg7',
  'node tools/g7.cjs disasm image.bfg7 [-o source.g7]',
  'node tools/g7.cjs fox source.g7|image.bfg7 [--waves N] [--budget B] [-o upload.fox2]',
  'node tools/g7.cjs run source.g7|image.bfg7 [--waves N] [--budget B] [--args a,b,...]',
  '                       [--input bytes.bin] [--range offset,bytes -o result.bin] [--trace events.csv]',
  'Addresses are shared SRAM offsets in bytes. Files use little endian. Output paths must be new.',
  'The JSON run report separates programming, upload, submit-through-DONE and readback.'
].join('\n');
function check(ok,message){if(!ok)throw Error(message)}
function integer(raw,min=0,max=0xffffffff){
  const v=Number(raw);
  check(/^(0x[0-9a-f]+|\d+)$/i.test(raw)&&Number.isSafeInteger(v)&&v>=min&&v<=max,'invalid integer '+raw);
  return v;
}
function boundedFile(name,max){
  const s=fs.statSync(name);
  check(s.isFile()&&s.size>0&&s.size<=max,'invalid input size '+name);
  return fs.readFileSync(name);
}
function main([cmd,file,...args]){
  if(!cmd||cmd==='--help'||cmd==='-h')return console.log(help);
  check(['assemble','disasm','fox','run'].includes(cmd)&&file,help);
  const cfg={},allowed=['-o'];
  if(cmd==='run'||cmd==='fox')allowed.push('--waves','--budget');
  if(cmd==='run')allowed.push('--args','--input','--range','--trace');
  for(let i=0;i<args.length;i+=2){
    const key=args[i],value=args[i+1];
    check(allowed.includes(key)&&value&&!cfg[key]&&!allowed.includes(value),'invalid option '+key);
    cfg[key]=value;
  }
  const out=cfg['-o'],trace=cfg['--trace'];
  const paths=[out,trace].filter(Boolean).map(f=>path.resolve(f));
  check(new Set(paths).size===paths.length&&!paths.some(f=>fs.existsSync(f)),'output exists or repeated path');
  const save=(p,v)=>fs.writeFileSync(p,v,{flag:'wx'});
  const input=boundedFile(file,262144);
  const binary=cmd==='disasm'||/\.bfg7$/i.test(file)||(input.length>=4&&input.readUInt32LE()===G.MAGIC);
  const image=binary?G.unpack(input):G.assemble(input.toString('utf8'));
  const {words,waves,budget}=image;
  if(cmd==='assemble'){
    check(out&&!binary,help);
    const b=G.pack(image);save(out,b);
    return console.log(JSON.stringify({words:words.length,waves,budget,bytes:b.length}));
  }
  const opts={waves:cfg['--waves']?integer(cfg['--waves'],1,4):waves,
              budget:cfg['--budget']?integer(cfg['--budget'],1,16777215):budget};
  if(cmd!=='run'){
    const data=cmd==='fox'?[
      'void upload() {','    gpu_begin('+opts.waves+', '+opts.budget+');',
      ...Array.from(words,u=>'    gpu_emit('+G.hex(u)+'); // '+G.disassemble(u)),'}'
    ].join('\n'):G.listing(image);
    if(out)save(out,data+'\n');else console.log(data);
    return;
  }
  check(!!cfg['--range']===!!out,'--range and -o are used together');
  const runArgs=cfg['--args']?cfg['--args'].split(',').map(s=>integer(s)):[];check(runArgs.length<=8,'eight arguments maximum');
  let start=0,length=0;
  if(out){
    const range=cfg['--range'].split(',').map(v=>integer(v,0,262144));
    [start,length]=range;
    check(range.length===2&&length>0&&start%16===0&&length%4===0&&start+length<=262144,
          'range needs a 16-byte start and a positive whole-word length inside shared SRAM');
  }
  let buf;
  if(cfg['--input']){
    const b=boundedFile(cfg['--input'],262144);
    check(!(b.length%4),'input length must be a multiple of four bytes');
    buf=new Uint32Array(Uint8Array.from(b).buffer);
  }
  const bytes=fs.readFileSync(path.join(__dirname,'../generated/bitfox.wasm'));
  const g=H.attach(new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports);
  g.power();
  const p=g.program(image,opts),up=buf?g.x.upload(X.BASE,buf).clocks:0;
  const q=g.execute({args:runArgs,capture:trace?1:0}),s=q.stats;
  const down=out?g.x.download(X.BASE+start,length/4):{clocks:0};
  const total=up+q.timing.cycles+down.clocks;
  if(trace){
    const csv=['clock,wave,pc,opcode,eligible,active,read,mac_wave,store,write_wave,vd,barrier'];
    for(let i=0;i<q.record.length;i++){
      const e=q.record.at(i);
      csv.push([e.clock,e.issue?e.wave:'',e.issue?e.pc:'',e.issue?G.codes.get(e.op).name:'',
          e.ready,e.active,+e.read,e.mac?e.mathWave:'',+e.store,e.write?e.writeWave:'',
          e.write?e.vd:'',+e.bar].join(','));
    }
    save(trace,csv.join('\n')+'\n');
  }
  if(out)save(out,Buffer.from(down.words.buffer));
  console.log(JSON.stringify({...s,...opts,boot:p.clocks,input:up,run:q.timing.cycles,output:down.clocks,
                  total,cold:total+p.clocks,recorded:q.record.length,omitted:q.record.lost}));
}
try{main(process.argv.slice(2))}catch(e){console.error(e.message);process.exitCode=1}
