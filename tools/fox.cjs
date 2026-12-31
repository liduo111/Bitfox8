#!/usr/bin/env node
// Zero-dependency Fox CLI. Compile does not require a Verilog toolchain.
// Run uses the same synthesized CPU and AXI loader as the web workbench.
const fs=require('node:fs'),path=require('node:path'),{parseArgs}=require('node:util');
const {compile}=require('../site/fox.js');
const M=require('../site/machine.js'),P=require('../site/program.js');
const help=[
  'Fox 4.0 · .fox4 or --cpu q8 · independent 1–4 hart execution',
  '  node tools/fox.cjs --cpu q8 --help',
  'Fox 2.0 · .fox2 or --cpu b32 · compile/run .fox2 and inspect/run .bfx2',
  '  node tools/fox.cjs --cpu b32 --help',
  'Fox · Bitfox 8 ISA 6.5 · Node 20+',
  '  node tools/fox.cjs compile in.fox [-o out.bfx] [--asm out.asm] [--map out.json] [--no-opt] [--target 6]',
  '  node tools/fox.cjs run in.fox|in.bfx [--frames 1] [--budget 65536] [--held 0] [--no-opt] [--json]',
  '  node tools/fox.cjs inspect in.bfx [--json]',
  'compile also accepts ISA 6.5 .asm, with an optional --entry word. run stops at SHOW or HLT.',
  'run is a CPU-only harness. Use the web workbench for scanout, audio, controls and breakpoints.'
].join('\n');
function main(){
  const {values:v,positionals:p}=parseArgs({allowPositionals:true,options:{
    out:{short:'o',type:'string'},asm:{type:'string'},map:{type:'string'},frames:{type:'string'},
    budget:{type:'string'},target:{type:'string'},entry:{type:'string'},held:{type:'string'},cpu:{type:'string'},
    profile:{type:'boolean'},compact:{type:'boolean'},scalar:{type:'boolean'},keys:{type:'string'},
    cores:{type:'string'},wide:{type:'string'},fixture:{type:'string'},count:{type:'string'},
    seed:{type:'string'},trace:{type:'string'},from:{type:'string'},plan:{type:'string'},
    'xmem-in':{type:'string'},'xmem-out':{type:'string'},range:{type:'string'},
    'no-opt':{type:'boolean'},json:{type:'boolean'},help:{short:'h',type:'boolean'}
  }});
  if(v.cpu==='q8'||v.cpu===undefined&&/\.fox4$/i.test(p[1]||''))return require('./fox4.cjs')();
  if(v.cpu!==undefined&&!['b32','b8'].includes(v.cpu))throw Error('--cpu expects b8 or b32, or q8 for a quad program');
  if(['cores','wide','fixture','count','seed','trace','from','plan'].some(k=>v[k]!==undefined))
    throw Error('Use --cpu q8 for Q8 controls');
  if(v.cpu==='b32'||v.cpu===undefined&&/\.(?:fox2|bfx2)$/i.test(p[1]||''))return require('./fox2.cjs')();
  if(v.help||!p.length)return console.log(help);
  if(v.profile||v.compact||v.scalar||v.keys!==undefined||['xmem-in','xmem-out','range'].some(k=>v[k]!==undefined))
    throw Error('Use --cpu b32 for this option');
  const [command,file]=p;
  if(!file||p.length!==2||!['compile','run','inspect'].includes(command))throw Error(help);
  function num(k,def,lo,hi){
    const x=Number(v[k]??def);
    if(!Number.isInteger(x)||x<lo||x>hi)throw Error('--'+k+' expects '+lo+'..'+hi);
    return x;
  }
  const ext=path.extname(file).toLowerCase(),optimize=!v['no-opt'];
  const print=(data,summary)=>console.log(v.json?JSON.stringify(data):summary);
  const hex=(n,d=4)=>n.toString(16).padStart(d,'0').toUpperCase();
  let pkg,build;
  if(ext==='.bfx'){
    if(command==='compile'||v.target!==undefined||v.entry!==undefined||!optimize)
      throw Error('Compiled .bfx already defines its target, entry and machine code');
    pkg=P.unpack(fs.readFileSync(file));
  }else{
    if(command==='inspect'||!['.fox','.asm'].includes(ext))throw Error(help);
    const source=fs.readFileSync(file,'utf8');
    if(ext==='.fox'){
      if(v.entry!==undefined)throw Error('Fox always starts at the compiler-generated entry word 0');
      build=compile(source,{optimize});
    }else{
      const {words,list}=M.assemble(source,{wide:true});
      build={words,asm:Array.from(words,M.disassemble).join('\n'),
        listing:list.map((r,i)=>({pc:i,line:r.row,word:words[i],text:r.text}))};
    }
    pkg=P.image(build.words,{target:num('target',6,0,6),entry:num('entry',0,0,4095)});
  }
  const {target,entry,words,crc}=pkg;
  const meta={format:'BFX1',target,entry,crc,words:words.length,bytes:10+2*words.length};
  const identity=words.length+' / 4096 words · target '+target+' · entry $'+hex(entry,3)+' · CRC $'+hex(crc);
  if(command==='compile'){
    const out=v.out||file.slice(0,-ext.length)+'.bfx';
    const outputs=[file,out,v.asm,v.map].filter(Boolean).map(s=>path.resolve(s).toLowerCase());
    if(new Set(outputs).size!==outputs.length)throw Error('Please use a distinct path for each output');
    const {asm,words:_,...map}=build;
    if(v.asm)fs.writeFileSync(v.asm,asm+'\n');
    if(v.map)fs.writeFileSync(v.map,JSON.stringify({...meta,...map},null,2)+'\n');
    fs.writeFileSync(out,P.pack(pkg));
    print({...meta,ram:build.ramBytes,stack:build.depth,optimized:build.optimized,out},out+' · '+identity+
      (build.layout?' · RAM '+build.ramBytes+' B · call depth ≤ '+build.depth:''));
  }else if(command==='inspect'){
    const listing=Array.from(words,(word,pc)=>({pc,word,text:M.disassemble(word)}));
    print({...meta,listing},identity+'\n'+listing.map(r=>hex(r.pc,3)+'  '+hex(r.word)+'  '+r.text).join('\n'));
  }else{
    const frames=num('frames',1,1,100000),held=num('held',0,0,63),budget=num('budget',65536,1,262144);
    const model=fs.readFileSync(path.join(__dirname,'../generated/bitfox.wasm'));
    const chip=new WebAssembly.Instance(new WebAssembly.Module(model)).exports;
    const d=P.attach(chip);chip.power();
    const upload=d.load(pkg);d.launch();
    let shows=0,state;
    const totals={instructions:0,clocks:0,local:0,wait:0};
    for(let f=0;f<frames;f++){
      try{state=d.run({budget,held,edges:f===1?held:0})}
      catch(e){
        const line=build?.listing[d.cpu().pc]?.line;
        throw Error(e.message+(line?' · line '+line:''));
      }
      if(state.rc===3)throw Error('Retirement budget reached at PC $'+hex(state.pc,3));
      if(state.rc!==0)for(const k of Object.keys(totals))totals[k]+=state[k];
      if(state.rc===1)shows++;
      if(state.rc!==1||state.halted||d.ram[14])break;
    }
    const ram=[...d.ram.slice(0,240)];
    const values=(build?.layout||[]).map(({name,scope,addr,size,count})=>{
      const data=Array.from({length:count},(_,i)=>{
        const a=addr+size*i;
        return ram[a]+(size===2?256*ram[a+1]:0);
      });
      return {name,scope,addr,data};
    });
    print({...meta,upload,shows,state,totals,ram,values},
      identity+'\nAXI load '+upload.clocks+' clocks · '+shows+' SHOW · PC $'+hex(state.pc,3)+
      ' · '+totals.instructions+' instructions · '+totals.clocks+' CPU clocks ('+totals.wait+' waiting)\n'+
      (values.length?values.map(x=>'$'+hex(x.addr,2)+' '+(x.scope?x.scope+'.':'')+
        x.name+' = '+x.data.join(', ')).join('\n'):'RAM $00..1F  '+ram.slice(0,32).map(n=>hex(n,2)).join(' ')));
  }
}
try{main()}catch(e){console.error(e.message);process.exitCode=1}
