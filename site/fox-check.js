// Resolve names and types, assign static RAM, and reject cycles in the
// call graph. The parser and compiler are shared by Node and the browser.
const FoxCheck=(()=>{
  const {fail}=typeof module==='undefined'?FoxParse:require('./fox-parse.js');
  const {io}=typeof module==='undefined'?BFMachine:require('./machine.js');
  const intrinsic=new Set(['show','halt','sin8','u8','u16','min','max','mul16','asr8']);
  const compare=new Set(['<','<=','>','>=','==','!=']);
  const logical=new Set(['&&','||']);
  const mask=s=>s===2?65535:255;
  const low=(v,s)=>v&mask(s);
  const folded={
    '+':(a,b)=>a+b,'-':(a,b)=>a-b,'*':(a,b)=>a*b,'/':(a,b)=>Math.trunc(a/b),'%':(a,b)=>a%b,
    '&':(a,b)=>a&b,'|':(a,b)=>a|b,'^':(a,b)=>a^b,'<<':(a,b)=>a<<b,'>>':(a,b)=>a>>>b,
    '<':(a,b)=>a<b,'<=':(a,b)=>a<=b,'>':(a,b)=>a>b,'>=':(a,b)=>a>=b,
    '==':(a,b)=>a===b,'!=':(a,b)=>a!==b,'&&':(a,b)=>a&&b?1:0,'||':(a,b)=>a||b?1:0
  };
  function check(tree){
    const globals=new Map(),functions=new Map(),scopes=[globals],layout=[],used=Array(240).fill(false);
    let fn=null,loops=0;
    for(const [name,addr] of Object.entries(io)){
      globals.set(name,{name,addr,size:1,io:true,readonly:![243,244,247].includes(addr)&&addr<248});
    }
    function bind(v){
      if(scopes.at(-1).has(v.name)||intrinsic.has(v.name)||functions.has(v.name)||Object.hasOwn(io,v.name))
        fail(v.t,'名称重复或已保留 '+v.name);
      scopes.at(-1).set(v.name,v);
    }
    function resolve(n){
      for(let i=scopes.length-1;i>=0;i--)if(scopes[i].has(n.name))return scopes[i].get(n.name);
      fail(n.t,'找不到变量 '+n.name);
    }
    function compatible(n,size){
      if(n.size>size&&!(n.num!==undefined&&n.num<=mask(size)))
        fail(n.t,'窄化到 u8 可能丢失高位，请显式写 u8(表达式)');
    }
    function constant(n){
      expr(n);
      if(n.num===undefined)fail(n.t,'这里需要编译期常量');
      return n.num;
    }
    function place(v){
      const len=v.size*(v.elements||1);
      let address=v.fixed;
      if(address===undefined){
        address=32; // 00..1F are reserved for explicit scene bindings.
        while(address+len<=240&&used.slice(address,address+len).some(Boolean))address++;
      }
      if(address+len>240)fail(v.t,'私有 RAM 不足或地址超出 0xEF');
      if(used.slice(address,address+len).some(Boolean))fail(v.t,'RAM 地址重叠 '+v.name);
      used.fill(true,address,address+len);v.addr=address;
      layout.push({name:v.name,scope:fn?.name||'',size:v.size,addr:address,count:v.elements||1,line:v.t.line});
    }
    function binary(n){
      const {op,left:a,right:b}=n;
      const width=Math.max(a.size,b.size);
      n.size=logical.has(op)||compare.has(op)?1:op==='>>'||op==='<<'?a.size:width;
      if(op==='>>'||op==='<<'){
        if(b.num===undefined||b.num>=a.size*8)fail(b.t,'移位量必须是小于左值位宽的常量');
      }
      if((op==='/'||op==='%')&&b.num===0)fail(b.t,'除数不能为零');
      if(a.num!==undefined&&b.num!==undefined)n.num=low(+folded[op](a.num,b.num),n.size);
    }
    function call(n){
      const name=n.name,[a,b]=n.args;
      n.args.forEach(v=>expr(v));
      function arity(count){if(n.args.length!==count)fail(n.t,name+' 需要 '+count+' 个参数')}
      if(!intrinsic.has(name)){
        const f=functions.get(name);
        if(!f)fail(n.t,'找不到函数 '+name);
        if(f.name==='main'||!fn)fail(n.t,'这里不能调用 '+name);
        arity(f.params.length);
        f.params.forEach((p,i)=>compatible(n.args[i],p.size));
        n.fn=f;n.size=f.size;fn.calls.push(n);f.refs++;return;
      }
      if(name==='show'||name==='halt'){arity(0);n.size=0;return}
      if(name==='min'||name==='max'){
        arity(2);n.size=Math.max(a.size,b.size);
        if(a.num!==undefined&&b.num!==undefined)n.num=Math[name](a.num,b.num);
      }else if(name==='mul16'){
        arity(2);compatible(a,1);compatible(b,1);n.size=2;
        if(a.num!==undefined&&b.num!==undefined)n.num=a.num*b.num;
      }else if(name==='asr8'){
        arity(2);compatible(a,1);n.size=1;
        if(b.num===undefined||b.num>7)fail(b.t,'算术右移距离必须为 0..7');
        if(a.num!==undefined)n.num=((a.num<<24)>>(24+b.num))&255;
      }else{
        arity(1);n.size=name==='u16'?2:1;
        if(name==='sin8')compatible(a,1);
        else if(a.num!==undefined)n.num=low(a.num,n.size);
      }
    }
    function expr(n){
      if(n.kind==='num'){n.num=n.value;n.size=n.value<=255?1:2}
      else if(n.kind==='name'||n.kind==='index'){
        const v=n.ref=resolve(n);n.size=v.size;
        if(n.kind==='index'){
          if(!v.elements)fail(n.t,n.name+' 不是数组');
          expr(n.index);compatible(n.index,1);
          if(n.index.num!==undefined&&n.index.num>=v.elements)fail(n.index.t,'数组下标越界');
        }else if(v.elements)fail(n.t,'数组 '+n.name+' 需要下标');
        if(v.constant)n.num=v.num;
      }else if(n.kind==='call')call(n);
      else if(n.kind==='unary'){
        expr(n.value);n.size=n.op==='!'?1:n.value.size;
        const u=n.value.num;
        if(u!==undefined)n.num=low(n.op==='!'?+!u:n.op==='-'?-u:n.op==='~'?~u:u,n.size);
      }else if(n.kind==='select'){
        expr(n.test);expr(n.yes);expr(n.no);
        n.size=Math.max(n.yes.size,n.no.size);
        if(n.test.num!==undefined)n.num=(n.test.num?n.yes:n.no).num;
      }else{expr(n.left);expr(n.right);binary(n)}
      if(!n.size)fail(n.t,'void 不能用作数值');
    }
    function declaration(n,global){
      if(n.count){
        n.elements=constant(n.count);
        if(!n.elements||n.elements*n.size>240)fail(n.t,'无效数组长度');
      }
      if(n.at)n.fixed=constant(n.at);
      if(n.constant){
        if(!n.value||n.elements||Array.isArray(n.value))fail(n.t,'常量需要单个初始值');
        n.num=constant(n.value);compatible(n.value,n.size);
      }else if(n.value){
        if(Array.isArray(n.value)!==!!n.elements)fail(n.t,'请检查数组或标量的初始化格式');
        if(n.elements&&n.value.length>n.elements)fail(n.t,'初始化元素太多');
        for(const v of n.elements?n.value:[n.value]){
          if(global)constant(v);else expr(v);
          compatible(v,n.size);
        }
      }
      bind(n);
      if(!global&&!n.constant)place(n);
    }
    function scoped(stmt){
      scopes.push(new Map());
      const exits=walk(stmt);
      scopes.pop();return exits;
    }
    function walk(n){
      if(n.kind==='block'){
        scopes.push(new Map());let exits=false;
        for(const item of n.body)exits=walk(item)||exits;
        scopes.pop();return exits;
      }
      if(n.kind==='var')declaration(n,false);
      else if(n.kind==='assign'){
        if(!['name','index'].includes(n.left.kind))fail(n.t,'此处需要可写变量');
        expr(n.left);expr(n.right);
        const to=n.left.ref;
        if(to.constant||to.readonly)fail(n.t,'不能写入 '+to.name);
        if(n.op==='=')compatible(n.right,n.left.size);
        else{
          n.calc={t:n.t,kind:'binary',op:n.op.slice(0,-1),left:n.left,right:n.right};
          binary(n.calc);compatible(n.calc,n.left.size);
        }
      }else if(n.kind==='call'){
        call(n);return n.name==='halt';
      }else if(n.kind==='if'){
        expr(n.test);
        const yes=scoped(n.yes),no=n.no?scoped(n.no):false;
        return yes&&no;
      }else if(n.kind==='for'||n.kind==='while'){
        scopes.push(new Map());
        if(n.init)walk(n.init);
        expr(n.test);if(n.step)walk(n.step);
        loops++;scoped(n.body);loops--;
        scopes.pop();
      }else if(n.kind==='break'||n.kind==='continue'){
        if(!loops)fail(n.t,n.kind+' 只能在循环内使用');
      }else if(n.kind==='return'){
        if(!!n.value!==!!fn.size)fail(n.t,fn.size?'函数需要返回值':'void 函数不能返回值');
        if(n.value){expr(n.value);compatible(n.value,fn.size)}
        return true;
      }
      return false;
    }
    for(const f of tree.functions){
      if(intrinsic.has(f.name)||functions.has(f.name)||globals.has(f.name))fail(f.t,'重复或保留的函数名 '+f.name);
      f.calls=[];f.refs=0;functions.set(f.name,f);
    }
    const main=functions.get('main');
    if(!main||main.size||main.params.length)fail(main?.t||tree.eof,'程序需要 void main() 入口');
    for(const v of tree.vars)declaration(v,true);
    for(const fixed of [true,false]){
      for(const v of tree.vars)if(!v.constant&&(v.fixed!==undefined)===fixed)place(v);
    }
    for(fn of tree.functions){
      scopes.push(new Map());
      for(const p of fn.params){bind(p);place(p)}
      const exits=walk(fn.body);
      if(fn.size&&!exits)fail(fn.t,'函数 '+fn.name+' 可能没有返回值');
      scopes.pop();
    }
    // Each function has a private statically allocated frame. Enforce the
    // same finite call graph even when optimizing and inlining small helpers.
    function visit(f,path){
      if(path.includes(f))fail(f.t,'不允许递归调用 '+f.name);
      if(path.length>16)fail(f.t,'调用链超过 16 层');
      if(f.depth!==undefined)return f.depth;
      let depth=0;
      for(const c of f.calls)depth=Math.max(depth,1+visit(c.fn,path.concat(f)));
      if(depth>16)fail(f.t,'调用链超过 16 层');
      return f.depth=depth;
    }
    visit(main,[]);
    for(const f of tree.functions)visit(f,[]);
    return {main,functions,layout,used};
  }
  return {check,compare,logical,mask};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=FoxCheck;
