// FoxOS static linker. Both the kernel and application are compiled into
// one reproducible BFX2. All absolute references are resolved in one pass.
const FoxOS=(()=>{
  const web=typeof module==='undefined',isa=(web?B32:require('./b32.js')).system;
  const compiler=web?Fox4:require('./fox4.js');
  function resource(name){
    if(web)return files[name];
    return require('node:fs').readFileSync(__dirname+'/'+name,'utf8');
  }
  const services=['yield','sleep','wait','spawn','exit','post'];
  function compile(source,{quantum=1024,optimize=true}={}){
    if(!Number.isInteger(quantum)||quantum<64||quantum>524287)throw RangeError('FoxOS quantum 64..524287');
    const task=compiler.compile(source,{system:true,optimize});
    if(task.staticEnd>8192)throw Error('FoxOS · globals must end at or before 8192');
    if(task.stackBytes===null||task.stackBytes>1536)throw Error('FoxOS · require a bounded stack of at most 1536 bytes');
    const kernel=resource('foxos.b32');
    const lines=task.asm.trimEnd().split('\n');
    if(!/^\s*\.entry\s+\w+\s*$/.test(lines.shift()))throw Error('FoxOS · missing task entry');
    // Exit removes this slot, never stopping the processor under live peers.
    // Replacement is one word so the source map remains byte-exact.
    const body=lines.map(x=>x.trim()==='HLT'?'    SVC 4':x);
    const asm=['.equ SYS_QUANTUM,'+quantum,kernel.trimEnd(),'OS_USER:',...body,'    TRAP'].join('\n');
    const linked=isa.assemble(asm),base=linked.symbols.get('OS_USER');
    if(task.entry!==0||base+task.words.byteLength+4!==linked.words.byteLength)
      throw Error('FoxOS · task layout changed');
    const listing=linked.list.map(({word,pc,row})=>{
      const index=(pc-base)/4,meta=task.listing[index];
      const text=isa.disassemble(word,pc,linked.words.byteLength);
      if(!meta)return {pc,word,text,line:row-1,fn:pc<base?'kernel':'guard',kind:'kernel'};
      return {...meta,pc,word,text};
    });
    // Labels are fixed by the trusted kernel, never looked up from user input.
    const symbols=Object.fromEntries([...linked.symbols].filter(([n])=>n.startsWith('K_')||n==='OS_USER'));
    return {language:'Fox 4.1',target:'FoxOS',words:linked.words,entry:linked.entry,quantum,base,
      symbols,source,kernel,asm,listing,runtime:task.runtime,staticEnd:task.staticEnd,stackBytes:task.stackBytes,
      functions:task.functions.map(f=>({...f,pc:f.pc+base})),stats:task.stats};
  }
  // A BFX2 archive contains no debug symbols. Recover the fixed ABI
  // only after checking every kernel word, including the time quantum.
  function restore(image,{quantum=1024}={}){
    const result=isa.unpack(image),abi=compile('use os; void main() {}',{quantum});
    const n=abi.base/4;
    if(result.entry!==abi.entry||result.words.length<=n||
       abi.words.subarray(0,n).some((v,i)=>v!==result.words[i]))
      throw Error('FoxOS · kernel or quantum mismatch');
    return {...result,base:abi.base,symbols:abi.symbols,quantum,target:'FoxOS'};
  }
  return {compile,restore,services,isa};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=FoxOS;
