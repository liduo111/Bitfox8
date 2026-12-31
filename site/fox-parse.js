// Fox front end. No JavaScript evaluation, host extensions or file includes.
// Tokens retain their source positions through type checking and lowering.
const FoxParse=(()=>{
  const priority={'||':1,'&&':2,'|':3,'^':4,'&':5,'==':6,'!=':6,
                  '<':7,'<=':7,'>':7,'>=':7,'<<':8,'>>':8,'+':9,'-':9,'*':10,'/':10,'%':10};
  const assign=new Set('= += -= *= /= %= &= |= ^= <<= >>='.split(' '));
  const reserved=new Set('const u8 u16 void if else while for break continue return true false'.split(' '));
  function fail(t,why){
    const e=new SyntaxError('第 '+t.line+' 行，第 '+t.col+' 列 · '+why);
    e.line=t.line;e.column=t.col;e.detail=why;
    throw e;
  }
  function lex(source,gpu=false){
    const tokens=[];
    let pos=0,line=1,col=1;
    if(source.length>131072)fail({line,col},'源程序超过 128 Ki 个字符');
    const regex=/\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|[a-zA-Z_]\w*|0[xX][0-9a-fA-F]+|0[bB][01]+|(?:\d+\.\d*|\.\d+|\d+)(?:[eE][+-]?\d+)?|<<=|>>=|[<>]=|[<>]{2}|==|!=|\+\+|--|&&|\|\||[+\-*/%&|^]=|[(){}[\],;?:@!~+\-*/%&|^=<>]/y;
    while(pos<source.length){
      regex.lastIndex=pos;
      const m=regex.exec(source),at={line,col};
      if(!m)fail(at,'无法识别字符 '+source[pos]);
      const s=m[0];
      if(!gpu&&/^(?:\d|\.)/.test(s)&&/[.eE]/.test(s)&&!/^0[xX]/.test(s))fail(at,'此目标不支持浮点常量');
      if(s==='/'&&source[pos+1]==='*')fail(at,'块注释未结束');
      if(!/^(?:\s|\/[/*])/.test(s)){
        if(s.length>128)fail(at,'标识符或数值太长');
        if(tokens.length>=32000)fail(at,'程序超过 32000 个词法单元');
        tokens.push({...at,s});
      }
      for(const ch of s){if(ch==='\n'){line++;col=1}else col++}
      pos+=s.length;
    }
    tokens.push({s:'<EOF>',line,col});
    return tokens;
  }
  function parse(source,{b32=false,lineOffset=0,gpu=false,threaded=false}={}){
    const tokens=lex(source.replace(/\r\n?/g,'\n'),gpu);
    if(lineOffset)for(const token of tokens)token.line+=lineOffset;
    // Width in bytes. A negative width is signed. The default vocabulary,
    // including names such as "i32" in a Fox 1 program, is unchanged.
    const types=b32?{u8:1,u16:2,u32:4,i8:-1,i16:-2,i32:-4}:{u8:1,u16:2};
    // Kernel types never reserve names in Fox 1 or Fox 2 programs.
    if(gpu)Object.assign(types,{v32:'v',buffer:'buffer',f32:'f'});
    const isType=s=>Object.hasOwn(types,s);
    let i=0,depth=0;
    const peek=()=>tokens[i],take=()=>tokens[i++];
    const eat=s=>peek().s===s?take():null;
    const need=s=>eat(s)||fail(peek(),'需要 '+s+'，实际读到 '+peek().s);
    function enter(){if(++depth>96)fail(peek(),'括号或语句嵌套过深')}
    function identifier(){
      const t=peek();
      if(!/^[a-zA-Z_]/.test(t.s)||reserved.has(t.s)||isType(t.s)||
         threaded&&['parallel','single','static'].includes(t.s))fail(t,'需要名称');
      return take().s;
    }
    function type(allowVoid=false){
      if(isType(peek().s))return types[take().s];
      if(allowVoid&&eat('void'))return 0;
      if(b32)fail(peek(),'需要整数类型'+(allowVoid?'或 void':''));
      fail(peek(),allowVoid?'需要 u8、u16 或 void':'需要 u8 或 u16');
    }
    function expression(min=1){
      enter();
      const t=peek();
      let n;
      if(['!','~','-','+'].includes(t.s)){
        take();n={kind:'unary',t,op:t.s,value:expression(11)};
      }else if(eat('(')){
        n=expression();need(')');
      }else if(gpu&&/^[\d.]/.test(t.s)&&!/^0[xX]/.test(t.s)&&/[.eE]/.test(t.s)){
        take();n={kind:'decimal',t,value:t.s};
      }else if(/^\d/.test(t.s)||t.s==='true'||t.s==='false'){
        take();const value=t.s==='true'?1:t.s==='false'?0:Number(t.s);
        if(b32){
          if(!Number.isInteger(value)||value>0xffffffff)fail(t,'数值超出 32 位范围');
        }else if(!Number.isInteger(value)||value>65535)fail(t,'数值必须在 0..65535 范围内');
        n={kind:'num',t,value};
      }else{
        const name=isType(t.s)?take().s:identifier();
        if(eat('(')){
          const args=[];
          if(!eat(')')){
            do{args.push(expression())}while(eat(','));
            need(')');
          }
          n={kind:'call',t,name,args};
        }else if(eat('[')){
          n={kind:'index',t,name,index:expression()};need(']');
        }else n={kind:'name',t,name};
      }
      let chain=0;
      while(Object.hasOwn(priority,peek().s)&&priority[peek().s]>=min){
        if(++chain>128)fail(peek(),'表达式太长，请分开计算');
        const op=take();
        n={kind:'binary',t:op,op:op.s,left:n,right:expression(priority[op.s]+1)};
      }
      if(min===1&&eat('?')){
        const yes=expression();need(':');
        n={kind:'select',t,test:n,yes,no:expression()};
      }
      depth--;return n;
    }
    function binding(t,name,size,global,constant=false){
      let count,at,value;
      if(eat('[')){count=expression();need(']')}
      if(eat('@')){
        if(!global||constant)fail(t,'仅全局变量能指定 RAM 地址');
        at=expression();
      }
      if(eat('=')){
        if(eat('{')){
          value=[];
          if(!eat('}')){
            do{value.push(expression())}while(eat(',')&&peek().s!=='}');
            need('}');
          }
        }else value=expression();
      }
      return {kind:'var',t,name,size,constant,count,at,value};
    }
    function action(decl=false){
      const t=peek();
      if(decl&&(t.s==='const'||isType(t.s))){
        const constant=!!eat('const'),size=type();
        return binding(t,identifier(),size,false,constant);
      }
      const left=expression();
      if(assign.has(peek().s)){
        const op=take().s;
        return {kind:'assign',t,op,left,right:expression()};
      }
      if(peek().s==='++'||peek().s==='--'){
        return {kind:'assign',t,left,op:take().s[0]+'=',right:{kind:'num',t,value:1}};
      }
      if(left.kind!=='call')fail(t,'需要赋值或函数调用');
      return left;
    }
    function block(){
      const t=need('{'),body=[];
      while(!eat('}')){
        if(peek().s==='<EOF>')fail(peek(),'代码块缺少 }');
        body.push(statement());
      }
      return {kind:'block',t,body};
    }
    function guard(){need('(');const v=expression();need(')');return v}
    function statement(){
      enter();
      const t=peek(),kind=t.s;
      let stmt;
      if(kind==='{')stmt=block();
      else if(threaded&&eat('single'))stmt={kind,t,body:block()};
      else if(threaded&&kind==='parallel'&&tokens[i+1]?.s==='sections'){
        take();take();need('{');
        const body=[];
        while(!eat('}')){
          need('section');body.push(block());
          if(body.length>64)fail(t,'并行任务段最多 64 个');
        }
        if(!body.length)fail(t,'并行区至少需要一个 section');
        stmt={kind:'sections',t,body};
      }
      else if(threaded&&(eat('parallel')||eat('static'))){
        const schedule=kind==='static'?'static':eat('dynamic')?'dynamic':eat('block')?'block':
          eat('weighted')?'weighted':'cyclic';
        let queue,grain;
        if(schedule==='dynamic'){
          need('(');queue=expression();need(',');grain=expression();need(')');
        }
        if(peek().s!=='for')fail(peek(),kind+' 后需要 for 循环');
        stmt={...statement(),schedule,queue,grain};
      }
      else if(eat('if')){
        const test=guard(),yes=statement(),no=eat('else')?statement():null;
        stmt={kind,t,test,yes,no};
      }else if(eat('while'))stmt={kind,t,test:guard(),body:statement()};
      else if(eat('for')){
        need('(');const init=peek().s===';'?null:action(true);need(';');
        const test=peek().s===';'?{kind:'num',value:1,t}:expression();need(';');
        const step=peek().s===')'?null:action();need(')');
        stmt={kind,t,init,test,step,body:statement()};
      }else if(eat('return')){
        stmt={kind,t,value:peek().s===';'?null:expression()};need(';');
      }else if(eat('continue')||eat('break')){stmt={kind,t};need(';')}
      else{stmt=action(true);need(';')}
      depth--;return stmt;
    }
    const vars=[],functions=[],imports=[];
    if(b32){
      while(peek().s==='use'){
        const t=take(),name=identifier();
        let capacity;
        if(eat('(')){
          const size=peek();
          if(!/^\d/.test(size.s))fail(size,'容量必须是整数');
          capacity=Number(take().s);need(')');
        }
        need(';');imports.push({t,name,capacity});
      }
      if(imports.length){
        const internal=tokens.find(t=>t.s.startsWith('__fx_'));
        if(internal)fail(internal,'__fx_ 是运行时保留前缀');
      }
    }
    while(peek().s!=='<EOF>'){
      const t=peek(),kernel=gpu&&!!eat('kernel'),constant=!!eat('const'),size=type(!constant),name=identifier();
      if(kernel&&(constant||size||peek().s!=='('))fail(t,'需要 kernel void 名称(参数)');
      if(!constant&&eat('(')){
        const params=[];
        if(!eat(')')){
          do{
            const t=peek(),size=type();
            params.push({t,size,name:identifier()});
          }while(eat(','));
          need(')');
        }
        const attrs={};
        if(kernel){
          attrs.kernel=true;
          if(eat('@')){
            attrs.waves=expression();
            if(eat(','))attrs.budget=expression();
          }
        }
        functions.push({t,size,name,params,...attrs,body:block()});
      }else{
        if(!size)fail(t,'变量不能声明为 void');
        vars.push(binding(t,name,size,true,constant));need(';');
      }
    }
    return {functions,vars,eof:peek(),imports};
  }
  return {parse,fail,lex};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=FoxParse;
