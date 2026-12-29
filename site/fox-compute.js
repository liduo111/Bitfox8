// Host SDK for a private RTL instance. Only the model writes kernel results.
// Host buffers use byte offsets in XMEM, the same ABI as B32 gpu_arg.
const FoxCompute=(()=>{
  const web=typeof module==='undefined',H=web?G7Host:require('./g7-host.js');
  const X=web?XMem:require('./xmem.js'),G=web?G7:require('./g7.js');
  const check=(ok,text)=>{if(!ok)throw Error(text)};
  const same=(a,b)=>a&&a.budget===b.budget&&a.waves===b.waves&&a.words.length===b.words.length&&
    a.words.every((v,i)=>v===b.words[i]);
  function attach(w){
    const g=H.attach(w),buffers=new Set(),queue=[],history=[];
    let resident,serial=0;
    g.power();
    function alloc(words){
      check(Number.isSafeInteger(words)&&words>=1&&words<=65536,'缓冲区大小应为 1..65536 个字');
      // 256-byte rounding makes the last full-width VLD safe. The client
      // reads only the logical length. A new allocation starts at zero.
      const size=Math.ceil(words/64)*256;
      let offset=0;
      for(const b of [...buffers].sort((a,b)=>a.offset-b.offset)){
        if(b.offset-offset>=size)break;
        offset=b.offset+b.size;
      }
      check(offset+size<=262144,'256 KiB 共享内存不足');
      const buf=Object.freeze({offset,words,size,id:++serial});
      g.x.upload(X.BASE+offset,new Uint32Array(size/4));buffers.add(buf);return buf;
    }
    function valid(buf){
      check(buffers.has(buf),'缓冲区已释放或属于其他上下文');
    }
    function free(buf){
      valid(buf);check(!queue.some(j=>j.refs.includes(buf)),'缓冲区仍被队列占用');buffers.delete(buf);
    }
    function upload(buf,words,offset=0){
      valid(buf);check(!queue.length,'请先等待队列完成');
      check(ArrayBuffer.isView(words)&&words.BYTES_PER_ELEMENT===4&&Number.isInteger(offset)&&offset>=0&&
          words.length&&offset+words.length<=buf.words,'上传越界或类型不匹配');
      return g.x.upload(X.BASE+buf.offset+4*offset,new Uint32Array(words.buffer,words.byteOffset,words.length));
    }
    function download(buf,words=buf.words,offset=0){
      valid(buf);check(!queue.length,'请先等待队列完成');
      check(Number.isInteger(words)&&words>0&&Number.isInteger(offset)&&offset>=0&&
            offset+words<=buf.words,'下载越界');
      return g.x.download(X.BASE+buf.offset+4*offset,words);
    }
    function enqueue(kernel,args=[],options={}){
      check(queue.length<256,'主机队列已满');
      const image=G.unpack(G.pack(kernel)),refs=[];
      const params=kernel.params;
      check(params&&args.length===params.length,'内核参数数量不符');
      const values=args.map((a,i)=>{
        if(params[i].type==='buffer'){
          valid(a);check(a.size>=image.waves*256,'缓冲区不足以覆盖所有驻留组');
          refs.push(a);return a.offset;
        }
        check(Number.isInteger(a)&&a>=-2147483648&&a<4294967296,'内核需要 32 位参数');return a>>>0;
      });
      const id=++serial;
      queue.push({image,values,refs,id,name:kernel.name,capture:options.capture??0});
      return id;
    }
    function wait(id=queue.at(-1)?.id){
      check(queue.some(j=>j.id===id),'无效或已完成的任务');
      const results=[];
      try{
        while(queue.length){
          const j=queue.shift(),cached=!!same(resident,j.image);
          let load=0;
          if(!cached){resident=null;load=g.program(j.image).clocks;resident=j.image}
          const r=g.execute({args:j.values,capture:j.capture});
          g.command(2); // Acknowledge before writing the next argument window.
          const summary={id:j.id,name:j.name,cached,load,cycles:r.stats.cycles,dispatch:r.timing.cycles};
          history.push(summary);if(history.length>256)history.shift();
          results.push({...r,...summary});
          if(j.id===id)break;
        }
      }catch(e){
        queue.length=0;resident=null;
        if(!g.counters().busy)g.command(8);
        throw e;
      }
      return results;
    }
    function run(kernel,args,options){return wait(enqueue(kernel,args,options)).at(-1)}
    return {alloc,free,upload,download,enqueue,wait,run,history,
      get pending(){return queue.length},get bytes(){return [...buffers].reduce((n,b)=>n+b.size,0)}};
  }
  return {attach};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=FoxCompute;
