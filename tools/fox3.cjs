#!/usr/bin/env node
// The same compiler, loaders and RTL model as the offline lab.
const fs=require('node:fs'),path=require('node:path');
const F=require('../site/fox3.js'),G=require('../site/g7.js'),B=require('../site/b32.js');
const H=require('../site/g7-host.js'),X=require('../site/xmem.js');
const usage='node tools/fox3.cjs build|asm|run file.fox3 [--kernel Name] [--waves 1..4] [-o prefix]\n'+
  'run: [--host] [--input file.bin] [--args 0,1024] [--read byteOffset,wordCount] [--trace path.csv]';
function main(){
  const [action,file,...rest]=process.argv.slice(2);
  if(action==='--help'){console.log(usage);return}
  if(!file||!['build','asm','run'].includes(action))throw Error(usage);
  const opt=new Map();
  while(rest.length){
    const k=rest.shift();
    if(!['-o','--waves','--kernel','--input','--args','--read','--trace','--host'].includes(k)||opt.has(k))throw Error(usage);
    if(k!=='--host'&&!rest.length)throw Error(usage);
    opt.set(k,k==='--host'?true:rest.shift());
  }
  const prefix=opt.get('-o')||path.basename(file,'.fox3');
  const src=fs.readFileSync(file,'utf8');
  const compiled=F.compile(src,{kernel:opt.get('--kernel'),waves:opt.has('--waves')?+opt.get('--waves'):undefined});
  const {gpu:k,cpu}=compiled;
  if(action==='asm'){console.log(k.asm);return}
  const save=(ext,data)=>fs.writeFileSync(prefix+ext,data);
  if(action==='build'){
    for(const p of compiled.kernels){
      const base=compiled.kernels.length===1?'':'.'+p.name;
      save(base+'.bfg7',G.pack(p));save(base+'.g7',p.asm+'\n');
      save(base+'.map.json',JSON.stringify({name:p.name,params:p.params,map:p.map,pressure:p.pressure},null,2)+'\n');
      console.log('G7',p.name,p.words.length,'words',p.pressure.s,'SGPR',p.pressure.v,'VGPR');
    }
    save('.fox2',compiled.hostSource||'use fabric;\n'+compiled.runtime+'\n');
    if(cpu){save('.bfx2',B.pack(cpu));console.log('B32',cpu.words.length,'words')}
    return;
  }
  const model=new WebAssembly.Module(fs.readFileSync(path.join(__dirname,'../generated/bitfox.wasm')));
  const g=H.attach(new WebAssembly.Instance(model).exports);
  g.power();
  if(opt.has('--input')){
    const data=fs.readFileSync(opt.get('--input'));
    if(!data.length||data.length%4||data.length>262144)throw Error('Input requires 1..65536 complete words');
    g.x.upload(X.BASE,new Uint32Array(Uint8Array.from(data).buffer));
  }
  if(opt.has('--host')){
    if(!cpu||opt.has('--args')||opt.has('--trace'))throw Error('Use --host with a host block, without --args or --trace');
    const d=g.x.d;d.load(cpu);d.launch();
    for(let i=0;i<1024;i++){
      const r=d.run();console.log('B32',r.rc===1?'SHOW':'STOP',r.cycles,'clocks',d.peek(0),d.peek(4));
      if(r.rc===2)break;
      if(r.rc!==1||i===1023)throw Error('B32 failed or exceeded 1024 stops');
    }
  }else{
    const args=opt.has('--args')?opt.get('--args').split(',').map(x=>{
      const n=Number(x);
      if(!x.trim()||!Number.isInteger(n)||n< -2147483648||n>4294967295)throw Error('Invalid argument');
      return n>>>0;
    }):[];
    if(k.params.length!==args.length)throw Error('Expected '+k.params.length+' kernel arguments');
    const p=g.program(k);
    const {stats,record}=g.execute({args,capture:opt.has('--trace')?1:0});
    if(opt.has('--trace')){
      if(record.lost)throw Error('Trace capacity exceeded');
      const rows=['clock,wave,pc,line,word,issue,read,store,mac,barrier'];
      for(let i=0;i<record.length;i++){
        const r=record.at(i);
        rows.push([i,r.wave,r.pc,r.issue?k.map[r.pc].line:'',G.hex(r.word),+r.issue,+r.read,+r.store,+r.mac,+r.bar].join(','));
      }
      fs.writeFileSync(opt.get('--trace'),rows.join('\n')+'\n');
    }
    console.log(JSON.stringify({kernel:k.name,load:p.clocks,...stats}));
  }
  if(opt.has('--read')){
    const parts=opt.get('--read').split(','),[offset,n]=parts.map(Number);
    if(parts.length!==2||!parts.every(t=>/^\d+$/.test(t))||offset%4||n<1||offset+n*4>262144)throw Error('Invalid read range');
    const {words}=g.x.download(X.BASE+offset,n);
    save('.bin',Buffer.from(words.buffer,words.byteOffset,words.byteLength));
  }
}
try{main()}catch(e){console.error(e.message);process.exitCode=1}
