// Only the bundled Fox sources below can enter a B32 program. The same
// source texts are used in Node and the offline workbench. No host calls.
const Fox2Link=(()=>{
  const web=typeof module==='undefined';
  const P=web?FoxParse:require('./fox-parse.js');
  const names=['memory','math','tensor','tasks','fabric','hetero','queues'];
  const systemLib=name=>name==='hetero'||name==='queues';
  const source=file=>web?files[file]:require('node:fs').readFileSync(__dirname+'/'+file,'utf8');
  function link(tree){
    if(!tree.imports.length)return null;
    const want=new Map();
    for(const item of tree.imports){
      const {t,name,capacity}=item;
      if(systemLib(name)&&!tree.system)P.fail(t,name+' 需要 FoxOS 系统配置');
      if(!names.includes(name))P.fail(t,'找不到标准库 '+name);
      if(want.has(name))P.fail(t,'重复引入 '+name);
      if(capacity!==undefined){
        if(name!=='memory')P.fail(t,'只有 memory 接受容量');
        if(!Number.isInteger(capacity)||capacity<16||capacity>15360||capacity%16)
          P.fail(t,'堆容量应为 16 到 15360 字节，且是 16 的倍数');
      }
      want.set(name,item);
    }
    if(want.has('queues')&&!want.has('hetero'))want.set('hetero',{t:want.get('queues').t});
    if(want.has('tensor')){
      for(const name of ['memory','math'])if(!want.has(name))want.set(name,{t:want.get('tensor').t});
    }
    const modules=[],tasks=[],lineStart=tree.eof.line+1;
    // A DMA can address an entire static array. Give implicit arrays
    // a line boundary. Never relocate a user-specified absolute address.
    if(want.has('fabric'))for(const v of tree.vars)if(v.count&&!v.at)v.alignment=16;
    const bytes=want.has('memory')?want.get('memory').capacity??4096:0;
    if(want.has('tasks')){
      for(const f of tree.functions)if(f.name.startsWith('task_')){
        if(f.params.length!==1||f.params[0].size!==4||f.size!==4)
          P.fail(f.t,'任务签名应为 u32 task_name(u32 step)');
        if(tasks.length===8)P.fail(f.t,'最多支持八个协作任务');
        tasks.push(f.name);
      }
      if(!tasks.length)P.fail(want.get('tasks').t,'需要至少一个 task_ 函数');
    }
    let offset=lineStart-1;
    for(const name of names)if(want.has(name)){
      const file='lib/'+name+(systemLib(name)?'.fox4':'.fox2');
      let content=source(file).trimEnd().replace(/\r\n?/g,'\n');
      if(name==='memory')content=content.replace('HEAP_BYTES = 4096','HEAP_BYTES = '+bytes);
      if(name==='tasks'){
        const dispatch=tasks.map((task,i)=>'    if (id == '+i+') return '+task+'(step);').join('\n');
        content=content.replace('TASK_COUNT = 1','TASK_COUNT = '+tasks.length)
                       .replace('    // Calls are inserted here.',dispatch);
      }
      const lib=P.parse(content,{b32:true,lineOffset:offset,threaded:systemLib(name)});
      const item={name,file,first:offset+1,last:lib.eof.line,content};
      modules.push(item);
      if(name==='memory')lib.vars.find(v=>v.name==='__fx_heap').alignment=16;
      for(const collection of ['vars','functions']){
        for(const v of lib[collection]){
          if(tree[collection].some(x=>x.name===v.name))
            P.fail(want.get(name).t,'标准库名称冲突 '+v.name);
          v.library=name;
          tree[collection].push(v);
        }
      }
      offset=item.last+1;
    }
    return {version:1,modules,tasks,bytes,lineStart};
  }
  function annotate(runtime,{listing,layout,definitions}){
    for(const item of [...listing,...layout]){
      const m=runtime.modules.find(x=>x.first<=item.line&&item.line<=x.last);
      if(m){item.file=m.file;item.fileLine=item.line-m.first+1}
    }
    // Library data initialization is emitted inside main. The initializer
    // has a library line, but the containing function belongs to the user.
    runtime.linked=definitions.filter(f=>f.library).map(f=>f.name);
    if(runtime.bytes)runtime.base=layout.find(v=>v.name==='__fx_heap').addr;
  }
  return {link,annotate};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Fox2Link;
