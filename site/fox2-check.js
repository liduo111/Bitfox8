// Fox 2 type checking and the static part of the B32 memory layout.
// A type is its signed width in bytes. All expressions use 32-bit registers.
const Fox2Check=(()=>{
  const {fail}=typeof module==='undefined'?FoxParse:require('./fox-parse.js');
  const types={u8:1,i8:-1,u16:2,i16:-2,u32:4,i32:-4};
  const ports=['KEY','EVENT','FRAME','HELD'];
  const arities={show:0,halt:0,trap:0,out:2,cycles:0,retired:0,stalls:0,redirects:0,
    min:2,max:2,clz:1,sin8:1,ror:2,mulhi:2,mac:3,dot8:3};
  const compare=new Set(['==','!=','<','<=','>','>=']);
  const logic=new Set(['&&','||']);
  const typeName=t=>(t<0?'i':'u')+Math.abs(t)*8;
  const align=(n,a)=>Math.ceil(n/a)*a;
  const cast=(v,t)=>t===4?v>>>0:t===-4?v|0:t===1?v&255:t===2?v&65535:t===-1?v<<24>>24:v<<16>>16;
  const common=(a,b)=>a===4||b===4?4:-4;
  function fold(op,x,y,type){
    const a=cast(x,type),b=cast(y,type);
    switch(op){
      case '+':return a+b;
      case '-':return a-b;
      case '*':return Math.imul(a,b);
      case '/':return Math.trunc(a/b);
      case '%':return a%b;
      case '<<':return a<<b;
      case '>>':return type===4?a>>>b:a>>b;
      case '&':return a&b;
      case '^':return a^b;
      case '|':return a|b;
      case '<':return +(a<b);
      case '<=':return +(a<=b);
      case '>':return +(a>b);
      case '>=':return +(a>=b);
      case '==':return +(a===b);
      case '!=':return +(a!==b);
      case '&&':return +(!!a&&!!b);
      case '||':return +(!!a||!!b);
    }
    throw Error('Unknown Fox operator '+op);
  }
  function check(tree,extension){
    const globals=new Map(),functions=new Map(),scopes=[globals],layout=[];
    const used=new Uint8Array(16384);
    let fn,loops=0,staticEnd=0,depth=0;
    const bounded=name=>tree.imports?.length&&name==='bounded';
    const fabric=tree.imports?.some(x=>x.name==='fabric');
    const transfer=name=>fabric&&['dma_load','dma_store','dma_scatter','dma_gather'].includes(name);
    const intrinsic=name=>transfer(name)||bounded(name)||Object.hasOwn(arities,name)||Object.hasOwn(types,name)||
      ports.includes(name)||!!extension?.intrinsic(name);
    function bind(n){
      if(intrinsic(n.name)||functions.has(n.name)||scopes.at(-1).has(n.name))
        fail(n.t,'名称重复或已保留 '+n.name);
      scopes.at(-1).set(n.name,n);
    }
    function resolve(n){
      for(let i=scopes.length-1;i>=0;i--)if(scopes[i].has(n.name))return scopes[i].get(n.name);
      fail(n.t,'找不到变量 '+n.name);
    }
    function constant(n){
      expr(n);
      if(n.num===undefined)fail(n.t,'需要编译期常量');
      return n.num;
    }
    function binary(n){
      const {op,left:a,right:b}=n;
      const shift=op==='<<'||op==='>>';
      n.calcType=common(a.size,shift?0:b.size);
      n.size=logic.has(op)||compare.has(op)?-4:n.calcType;
      if((op==='/'||op==='%')&&b.num===0)fail(b.t,'除数不能为零');
      if(shift&&b.num!==undefined&&(b.num<0||b.num>31))fail(b.t,'移位距离应在 0..31 范围内');
      if(a.num!==undefined&&b.num!==undefined)n.num=cast(fold(op,a.num,b.num,n.calcType),n.size);
      else if((op==='&&'&&a.num===0)||(op==='||'&&a.num))n.num=+!!a.num;
    }
    function call(n){
      if(transfer(n.name)){
        // Resolve only a complete, statically placed application array.
        // Neither a raw local pointer nor a stack object crosses this ABI.
        const [array,offset,tag,width,pitch]=n.args;
        const tiled=n.name==='dma_scatter'||n.name==='dma_gather';
        if(n.args.length!==(tiled?5:3)||array.kind!=='name')
          fail(n.t,n.name+' 需要全局数组、共享区偏移和标签'+(tiled?'，以及行宽和行距':''));
        const v=resolve(array);
        if(!fn||!v.global||!v.elements||v.library||v.constant||v.addr===undefined)
          fail(array.t,'DMA 需要静态全局数组');
        if(v.addr%16)fail(array.t,'DMA 数组地址要按 16 字节对齐');
        const literal=value=>({kind:'num',value,t:array.t});
        const bytes=v.width*v.elements;
        if(tiled){
          const cols=constant(width),step=constant(pitch),id=constant(tag);
          if(cols<16||cols%16||bytes%cols||step<cols||step%16||step>65535)
            fail(width.t,'DMA 行宽要整除数组，行距不能小于行宽，两者须为 16 的倍数且小于 65536');
          if(id<0||id>65535)fail(tag.t,'DMA 标签必须在 0 到 65535 之间');
          n.name=n.name==='dma_gather'?'__fx_gather':'__fx_scatter';
          n.args=[literal(v.addr),offset,literal(bytes/cols*65536+cols),literal(id*65536+step)];
        }else{
          n.name=n.name==='dma_load'?'__fx_pull':'__fx_push';
          n.args=[literal(v.addr),offset,literal(bytes),tag];
        }
      }
      n.args.forEach(expr);
      const {name,args}=n,[a,b]=args;
      function arity(k){if(args.length!==k)fail(n.t,name+' 需要 '+k+' 个参数')}
      if(extension?.intrinsic(name)){
        const [count,size]=extension.intrinsic(name);
        arity(count);n.size=size;n.extended=true;
      }else if(fn?.library==='fabric'&&(name==='__fx_mmio_read'||name==='__fx_mmio_write')){
        n.mmio=true;
        if(name==='__fx_mmio_read'){arity(1);n.size=4}
        else{arity(2);n.size=0}
      }else if(bounded(name)){
        arity(2);
        if(!Number.isInteger(b.num)||b.num<1||b.num>16384)
          fail(b.t,'bounded 的上界必须是 1 到 16384 的常量');
        if(a.num!==undefined&&(a.num<0||a.num>=b.num))fail(a.t,'bounded 输入越界');
        n.limit=b.num;n.size=4;
      }else if(Object.hasOwn(types,name)){
        arity(1);n.size=types[name];
        if(a.num!==undefined)n.num=cast(a.num,n.size);
      }else if(Object.hasOwn(arities,name)){
        arity(arities[name]);
        if(['show','halt','trap','out'].includes(name)){
          n.size=0;
          if(name==='out'&&(!Number.isInteger(a.num)||a.num<0||a.num>255))
            fail(n.t,'out 的槽号必须是 0..255 的常量');
        }else if(name==='min'||name==='max'){
          n.size=common(a.size,b.size);
          if(a.num!==undefined&&b.num!==undefined)n.num=Math[name](cast(a.num,n.size),cast(b.num,n.size));
        }else if(name==='mulhi')n.size=common(a.size,b.size);
        else if(name==='dot8'||name==='mac')n.size=a.size===4?4:-4;
        else if(name==='sin8')n.size=1;
        else n.size=4;
      }else{
        const target=functions.get(name);
        if(!target)fail(n.t,'找不到函数 '+name);
        if(!fn||name==='main')fail(n.t,'这里不能调用 '+name);
        arity(target.params.length);
        n.fn=target;n.size=target.size;fn.calls.push(n);
      }
    }
    function expr(n){
      if(++depth>224)fail(n.t,'表达式嵌套过深');
      if(n.kind==='num'){
        n.size=n.value>0x7fffffff?4:-4;n.num=n.value;
      }else if(n.kind==='name'||n.kind==='index'){
        const v=n.ref=resolve(n);n.size=v.size;
        if(n.kind==='index'){
          if(!v.elements)fail(n.t,n.name+' 不是数组');
          expr(n.index);
          const x=n.index.num;
          if(x!==undefined&&(x<0||x>=v.elements))fail(n.index.t,'数组下标越界 '+v.name);
        }else if(v.elements)fail(n.t,n.name+' 需要数组下标');
        if(v.constant)n.num=v.num;
      }else if(n.kind==='call')call(n);
      else if(n.kind==='unary'){
        expr(n.value);
        n.size=n.op==='!'?-4:common(n.value.size,0);
        const a=n.value.num;
        // Treat -2147483648 as signed INT_MIN. Other unary operators
        // follow the usual register-width promotion rule.
        if(n.op==='-'&&n.value.kind==='num'&&a===2147483648)n.size=-4;
        if(a!==undefined)n.num=cast(n.op==='!'?+!a:n.op==='-'?-a:n.op==='~'?~a:a,n.size);
      }else if(n.kind==='select'){
        expr(n.test);expr(n.yes);expr(n.no);
        n.size=common(n.yes.size,n.no.size);
        const val=(n.test.num?n.yes:n.no).num;
        if(n.test.num!==undefined&&val!==undefined)n.num=cast(val,n.size);
      }else{
        expr(n.left);expr(n.right);binary(n);
      }
      if(!n.size)fail(n.t,'void 不能用作数值');
      depth--;
    }
    function declaration(n,global){
      n.global=global;n.width=Math.abs(n.size);
      if(n.count){
        n.elements=constant(n.count);
        if(n.elements<1||n.elements*n.width>16384)fail(n.t,'无效数组长度');
      }
      if(n.at)n.fixed=constant(n.at);
      if(n.constant){
        if(!n.value||n.elements||Array.isArray(n.value))fail(n.t,'常量需要单个初始值');
        n.num=cast(constant(n.value),n.size);
      }else if(n.value){
        if(Array.isArray(n.value)!==!!n.elements)fail(n.t,'初始化与变量类型不符');
        if(n.elements&&n.value.length>n.elements)fail(n.t,'数组初始值过多');
        for(const x of n.elements?n.value:[n.value])global?constant(x):expr(x);
      }
      bind(n);
      if(!global&&n.elements){
        n.offset=align(fn.localBytes,n.width);
        fn.localBytes=n.offset+n.width*n.elements;
        if(fn.localBytes>16384)fail(n.t,'局部数组超过 16 KiB');
      }
    }
    function place(n){
      const size=n.width,count=n.elements||1,bytes=size*count;
      const alignment=n.alignment||size;
      let addr=n.fixed;
      if(addr===undefined){
        addr=0;
        while(addr+bytes<=16384){
          let j=addr;
          while(j<addr+bytes&&!used[j])j++;
          if(j===addr+bytes)break;
          addr=align(j+1,alignment);
        }
      }
      if(addr<0||addr+bytes>16384)fail(n.t,'全局对象超过 16 KiB 私有 RAM');
      if(addr%alignment)fail(n.t,'地址未按 '+alignment+' 字节对齐');
      if(used.subarray(addr,addr+bytes).some(Boolean))fail(n.t,'RAM 地址重叠 '+n.name);
      used.fill(1,addr,addr+bytes);n.addr=addr;staticEnd=Math.max(staticEnd,addr+bytes);
      layout.push({name:n.name,addr,type:typeName(n.size),size,count,line:n.t.line});
    }
    function scoped(s){
      scopes.push(new Map());const exit=walk(s);scopes.pop();return exit;
    }
    function walk(n){
      switch(n.kind){
        case 'single':scoped(n.body);break;
        case 'sections':for(const task of n.body)scoped(task);break;
        case 'block':{
          scopes.push(new Map());let exit=false;
          for(const x of n.body)exit=walk(x)||exit;
          scopes.pop();return exit;
        }
        case 'var':declaration(n,false);break;
        case 'assign':{
          if(n.left.kind!=='name'&&n.left.kind!=='index')fail(n.t,'此处需要可写变量');
          expr(n.left);expr(n.right);
          const dst=n.left.ref;
          dst.mutated=true;
          if(dst.constant||dst.io)fail(n.t,'不能写入 '+dst.name);
          if(n.op!=='='){
            n.calc={kind:'binary',op:n.op.slice(0,-1),t:n.t,left:n.left,right:n.right};
            binary(n.calc);
          }
          break;
        }
        case 'call':call(n);return n.name==='halt'||n.name==='trap';
        case 'if':{
          expr(n.test);
          const a=scoped(n.yes),b=n.no?scoped(n.no):false;
          return a&&b;
        }
        case 'for':case 'while':
          scopes.push(new Map());
          if(n.queue){constant(n.queue);constant(n.grain)}
          if(n.init)walk(n.init);
          expr(n.test);if(n.step)walk(n.step);
          loops++;scoped(n.body);loops--;
          scopes.pop();break;
        case 'break':case 'continue':
          if(!loops)fail(n.t,n.kind+' 只能在循环内使用');
          break;
        case 'return':
          if(!!n.value!==!!fn.size)fail(n.t,fn.size?'函数需要返回值':'void 函数不能返回值');
          if(n.value)expr(n.value);
          return true;
      }
      return false;
    }
    ports.forEach((name,port)=>globals.set(name,{name,size:1,io:true,port}));
    for(const [id,f] of tree.functions.entries()){
      if(functions.has(f.name)||intrinsic(f.name))fail(f.t,'重复或保留的函数名 '+f.name);
      if(f.params.length>4)fail(f.t,'B32 ABI 最多传入四个整数参数');
      if(id>=256)fail(f.t,'函数数量超过 256');
      f.label='F'+id+'_'+f.name;f.calls=[];f.localBytes=0;functions.set(f.name,f);
    }
    const main=functions.get('main');
    if(!main||main.size||main.params.length)fail(main?.t||tree.eof,'程序需要 void main() 入口');
    for(const v of tree.vars)declaration(v,true);
    for(const fixed of [true,false]){
      for(const v of tree.vars)if(!v.constant&&(v.fixed!==undefined)===fixed)place(v);
    }
    for(fn of tree.functions){
      scopes.push(new Map());
      for(const p of fn.params)bind(p);
      const exits=walk(fn.body);
      if(fn.size&&!exits)fail(fn.t,'函数 '+fn.name+' 可能没有返回值');
      scopes.pop();
    }
    return {main,functions,staticEnd,layout,ramBytes:used.reduce((a,b)=>a+b,0)};
  }
  return {check,types,cast,common,compare,logic,fold,typeName,align};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Fox2Check;
