// Generated circuit models export their pin layout alongside the clock.
// step() samples outputs immediately BEFORE the edge and commits the edge.
// The memory view is the public port list, never a back door to the SRAM.
const M76Pins=(()=>{
  function open(source){
    const w=source instanceof WebAssembly.Instance?source.exports:
      new WebAssembly.Instance(new WebAssembly.Module(source)).exports;
    const bytes=new Uint8Array(w.memory.buffer),start=w.layout();
    const fields=JSON.parse(new TextDecoder().decode(bytes.subarray(start,bytes.indexOf(0,start))));
    const all=new Uint32Array(bytes.buffer,w.pins(),Object.values(fields)
      .reduce((n,[off,width])=>Math.max(n,off+Math.ceil(width/32)),0));
    const p={},inputs=[];
    for(const [key,[off,width,out]] of Object.entries(fields)){
      const end=off+Math.ceil(width/32);
      if(!out)inputs.push([off,end]);
      if(width>32)p[key]=all.subarray(off,end);
      else{
        const mask=width===32?0xffffffff:2**width-1;
        Object.defineProperty(p,key,{enumerable:true,get:()=>all[off],
          set:out?undefined:v=>{all[off]=v&mask}});
      }
    }
    function clear(){for(const [from,to] of inputs)all.fill(0,from,to)}
    function reset(n=4){
      clear();p.reset=1;
      for(let i=0;i<n;i++)w.step();
      p.reset=0;
    }
    return {p,step:w.step,clear,reset,fields,all};
  }
  return {open};
})();
if(typeof module!=='undefined')module.exports=M76Pins;
