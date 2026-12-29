// Fox 3. Shared Fox parser, separate wave semantics and G7 register banks.
// An optional host block is compiled by the unchanged Fox 2 / B32 backend.
const Fox3=(()=>{
  const web=typeof module==='undefined',P=web?FoxParse:require('./fox-parse.js');
  const IR=web?Fox3IR:require('./fox3-ir.js'),F=web?Fox2:require('./fox2.js');
  const {fail}=P;
  const imm=k=>({k:k|0}),literal=x=>x?.k!==undefined;
  const zero=bank=>({bank,id:0,color:0});
  const bin={'+':'ADD','-':'SUB','*':'MUL','&':'AND','|':'OR','^':'XOR','<<':'SHL','>>':'SAR'};
  const comparisons=['==','!=','<','<=','>','>='];
  function fold(t,op,a,b){
    if((op==='<<'||op==='>>'||op==='>>>')&&(b<0||b>31))fail(t,'移位量超出 0..31');
    if((op==='/'||op==='%')&&!b)fail(t,'除数不能为零');
    const fn={'+':()=>a+b,'-':()=>a-b,'*':()=>Math.imul(a,b),'/':()=>a/b,'%':()=>a%b,
      '>>':()=>a>>b,'<<':()=>a<<b,'>>>':()=>a>>>b,'&':()=>a&b,'|':()=>a|b,'^':()=>a^b,
      '<':()=>a<b,'>':()=>a>b,'>=':()=>a>=b,'<=':()=>a<=b,'==':()=>a===b,'!=':()=>a!==b,
      '&&':()=>!!(a&&b),'||':()=>!!(a||b)};
    if(!Object.hasOwn(fn,op))fail(t,'未知运算 '+op);
    return imm(fn[op]());
  }
  function type(t,size){
    if(size===-4)return 's';
    if(size==='v'||size==='f')return size;
    if(size==='buffer')return 'buffer';
    fail(t,'内核类型需要 i32、v32、f32 或 buffer 参数');
  }
  // Parse the decimal rational directly. Avoid a double rounding through
  // host binary64 at the midpoint between adjacent binary32 values.
  function decimal(t,literal){
    const [number,power='0']=literal.toLowerCase().split('e');
    const signed=number.startsWith('-'),sign=signed?0x80000000:0;
    const [whole,part='']=number.replace('-','').split('.');
    const shift=Number(power)-part.length;
    let n=BigInt(whole+part),d=1n;
    if(!n||shift< -256)return sign;
    if(shift>64)fail(t,'浮点常量溢出');
    if(shift>0)n*=10n**BigInt(shift);else d=10n**BigInt(-shift);
    let e=n.toString(2).length-d.toString(2).length;
    if((e<0?n<<BigInt(-e):n)<(e>0?d<<BigInt(e):d))e--;
    e=Math.max(-126,e);
    if(e<=23)n<<=BigInt(23-e);else d<<=BigInt(e-23);
    let mant=n/d;
    const twice=2n*(n%d);
    if(twice>d||(twice===d&&(mant&1n)))mant++;
    if(mant===16777216n){mant>>=1n;e++}
    if(e>127)fail(t,'浮点常量溢出');
    return sign+(e+126)*8388608+Number(mant);
  }
  function lower(source,tree,fn,functions,options){
    const rows=[],loops=[],scopes=[new Map()],calls=new Set();
    let serial=0,stamp=0,work=0,cache=new Map(),lastPred='',lineOverride;
    const fresh=(bank,t)=>({id:++serial,bank,adj:new Set(),prefer:new Set(),t,rev:0});
    const key=q=>q?.bank?q.bank+q.id+'/'+(q.rev||0):String(q);
    function invalidate(){cache=new Map();lastPred=''}
    function emit(t,op,d,...a){
      if(rows.length>=1800)fail(t,'内核展开过长，请拆分');
      const r={t:lineOverride||t,op,d,a};rows.push(r);
      if(d)d.rev=++stamp;
      if([':','END','TRAP','JMP','BZ','BNZ','BLT','BGE'].includes(op))invalidate();
      return r;
    }
    const mark=(t,l)=>emit(t,':',null,l),label=()=>'L'+(++serial);
    function calc(t,bank,op,...a){
      const sig=[op,...a.map(key)].join(',');
      const old=cache.get(sig);
      // Rematerialize cheap constants instead of pinning a vector through
      // a long reduction. Each lane register holds a full 256 bytes.
      if(old&&(!['VADDI','SPLAT','LI'].includes(op)||rows.length-old.at<10))return old;

      const q=fresh(bank,t);
      q.at=rows.length;q.pure=true;emit(t,op,q,...a);cache.set(sig,q);return q;
    }
    function frozen(t,q){
      if(!literal(q))fail(t,'这里需要编译期整数常量');
      return q.k;
    }
    function s(t,q){
      if(q.bank==='s')return q;
      if(!literal(q))fail(t,'需要整组一致的标量 i32');
      const k=q.k,u=k>>>0;
      if(!k)return zero('s');
      if(u<1048576)return calc(t,'s','LI',u);
      if(k>=-2048&&k<0)return calc(t,'s','ADDI',zero('s'),k);
      const hi=calc(t,'s','SHL',calc(t,'s','LI',u>>>12),12);
      return (u&4095)?calc(t,'s','OR',hi,s(t,imm(u&4095))):hi;
    }
    function v(t,q){
      if(q.fp)fail(t,'浮点数需要显式转换为整数或位模式');
      if(q.bank==='v')return q;
      if(literal(q)&&!q.k)return zero('v');
      if(literal(q)&&q.k>=-2048&&q.k<=2047)return calc(t,'v','VADDI',zero('v'),q.k);
      return calc(t,'v','SPLAT',s(t,q));
    }
    function cast(t,bank,q){return bank==='s'?s(t,q):bank==='f'?asFloat(t,q):v(t,q)}
    function view(q,fp){
      if(!!q.fp===fp)return q;
      const d=fresh('v',q.t||fn.t);
      emit(q.t||fn.t,'MOV',d,q);d.fp=fp;return d;
    }
    function fpBits(t,word){return view(v(t,imm(word)),true)}
    function asFloat(t,x){
      if(x.fp)return x;
      if(literal(x))return fpBits(t,decimal(t,String(x.k)));
      fail(t,'需要 f32，可使用 f32(x) 转换整数或 from_bits(x) 解释位模式');
    }
    function floatOp(t,op,...a){
      const d=calc(t,'v',op,...a.map(q=>asFloat(t,q)));d.fp=true;return d;
    }
    function binary(t,op,a,b){
      if(a.fp||b.fp){
        const instr={'+':'VFADD','-':'VFSUB','*':'VFMUL'}[op];
        if(!instr)fail(t,'不支持的浮点运算 '+op);
        return floatOp(t,instr,a,b);
      }
      if(literal(a)&&literal(b))return fold(t,op,a.k,b.k);
      if(literal(a)&&['+','*','&','|','^'].includes(op))[a,b]=[b,a];
      const vec=a.bank==='v'||b.bank==='v',bank=vec?'v':'s';
      const prefix=vec?'V':'',lhs=cast(t,bank,a);
      if(['<<','>>','>>>'].includes(op)){
        const n=frozen(t,b);
        if(n<0||n>31)fail(t,'移位量超出 0..31');
        return n?calc(t,bank,prefix+(op==='>>>'?'SHR':bin[op]),lhs,n):lhs;
      }
      if(!Object.hasOwn(bin,op))fail(t,'不支持此运算 '+op+'，比较可放在条件或选择表达式中');
      if(literal(b)){
        const k=b.k;
        if(!k&&['+','-','|','^'].includes(op))return lhs;
        if(op==='+'||op==='-'){
          const n=op==='+'?k:-k;
          if(n>=-2048&&n<2048)return calc(t,bank,prefix+'ADDI',lhs,n);
        }
        if(vec&&(op==='&'||op==='^')&&k>=0&&k<4096)return calc(t,bank,'V'+bin[op]+'I',lhs,k);
        if(op==='*'){
          if(!k)return zero(bank);
          if(k===1)return lhs;
          if((k&(k-1))===0)return binary(t,'<<',lhs,imm(31-Math.clz32(k)));
          if(vec){
            // Constant shift/add synthesis. Avoid narrowing either operand.
            let out,weight=0;
            for(let i=0;i<32;i++)if(k>>>i&1)weight++;
            if(weight<=4){
              for(let i=0;i<32;i++)if(k>>>i&1){
                const term=binary(t,'<<',lhs,imm(i));out=out?binary(t,'+',out,term):term;
              }
              return out;
            }
          }
        }
      }
      const rhs=cast(t,bank,b);
      if(vec&&op==='*'){
        // VMUL takes signed low halves. x = sign16(x) + high(x) * 65536.
        // Three 16x16 products suffice for the low 32 bits of x*y.
        const high=x=>binary(t,'-',binary(t,'>>>',x,imm(16)),binary(t,'>>',binary(t,'<<',x,imm(16)),imm(31)));
        const mul=(x,y)=>calc(t,'v','VMUL',x,y);
        const cross=binary(t,'+',mul(lhs,high(rhs)),mul(rhs,high(lhs)));
        return binary(t,'+',mul(lhs,rhs),binary(t,'<<',cross,imm(16)));
      }
      return calc(t,bank,prefix+bin[op],lhs,rhs);
    }
    function resolve(t,name){
      for(let i=scopes.length-1;i>=0;i--)if(scopes[i].has(name))return scopes[i].get(name);
      fail(t,'未定义的名称 '+name);
    }
    function bind(t,name,q){
      const scope=scopes.at(-1);
      if(scope.has(name))fail(t,'重复定义 '+name);
      scope.set(name,q);
    }
    function test(n){
      if(n.kind==='binary'&&comparisons.includes(n.op))return [n.op,expr(n.left),expr(n.right)];
      return ['!=',expr(n),imm(0)];
    }
    function pred(t,n){
      let [op,a,b]=test(n);
      if(op==='>'||op==='>='){[a,b]=[b,a];op=op==='>'?'<':'<='}
      if(a.fp||b.fp){
        const value=calc(t,'v',op==='<'?'VFLT':op==='<='?'VFLE':'VFEQ',asFloat(t,a),asFloat(t,b));
        emit(t,op==='!='?'PEQ':'PNE',null,value,zero('v'));lastPred='';return;
      }
      const ins={'<':'PLT','<=':'PLE','==':'PEQ','!=':'PNE'}[op];
      const x=v(t,a),y=v(t,b),sig=[ins,key(x),key(y)].join();
      if(lastPred!==sig)emit(t,ins,null,x,y);
      lastPred=sig;
    }
    function branch(n,to,yes){
      const t=n.t;
      if(n.kind==='unary'&&n.op==='!')return branch(n.value,to,!yes);
      if(n.kind==='binary'&&(n.op==='&&'||n.op==='||')){
        if((n.op==='||')===yes){
          branch(n.left,to,yes);branch(n.right,to,yes);
        }else{
          const end=label();branch(n.left,end,!yes);branch(n.right,to,yes);mark(t,end);
        }
        return;
      }
      let [op,a,b]=test(n);
      if(literal(a)&&literal(b)){
        if(!!fold(t,op,a.k,b.k).k===yes)emit(t,'JMP',null,to);
        return;
      }
      if(op==='=='||op==='!='){
        const val=s(t,binary(t,'-',a,b));
        emit(t,(op==='==')===yes?'BZ':'BNZ',null,val,to);
      }else{
        if(op==='>'||op==='<=')[a,b]=[b,a];
        emit(t,(['<','>'].includes(op)===yes)?'BLT':'BGE',null,s(t,a),s(t,b),to);
      }
    }
    function address(n){
      const {t,index}=n,base=resolve(t,n.name);
      if(!base.buffer)fail(t,'下标需要 buffer 参数');
      if(index.kind!=='call'||index.name!=='global_id'||index.args.length)
        fail(t,'G7 连续访问需要 global_id()，分块访问请用 load64 或 store64');
      return binary(t,'+',base,binary(t,'<<',calc(t,'s','WID'),imm(8)));
    }
    function expr(n){
      if(++work>30000)fail(n.t,'内联表达式过大');
      const {t,kind,op}=n;
      if(kind==='num')return imm(n.value);
      if(kind==='decimal')return fpBits(t,decimal(t,n.value));
      if(kind==='name')return resolve(t,n.name);
      if(kind==='index'){
        const d=fresh('v',t);emit(t,'VLD',d,address(n));return d;
      }
      if(kind==='unary'){
        const a=expr(n.value);
        if(op==='+')return a;
        if(op==='-'&&a.fp)return view(binary(t,'^',view(a,false),imm(0x80000000)),true);
        if(op==='-')return binary(t,'-',imm(0),a);
        if(op==='~')return binary(t,'^',a,imm(-1));
        if(op==='!'&&literal(a))return imm(!a.k);
      }
      if(kind==='binary')return binary(t,op,expr(n.left),expr(n.right));
      if(kind==='select'){
        const left=expr(n.yes),right=expr(n.no),bank=left.fp||right.fp?'f':'v';
        const a=cast(t,bank,left),b=cast(t,bank,right);
        pred(t,n.test);
        const q=fresh('v',t);emit(t,'VSEL',q,a,b);q.fp=bank==='f';return q;
      }
      if(kind==='call')return call(n,false);
      fail(t,'无法作为表达式使用');
    }
    function call(n,statement){
      const {t,name,args}=n;
      const arity=k=>{if(k!==args.length)fail(t,name+' 需要 '+k+' 个参数')};
      if(name==='any'&&!statement){
        arity(1);pred(t,args[0]);const d=fresh('s',t);emit(t,'ANY',d);return d;
      }
      if(name==='store_if'&&statement){
        arity(4);
        const addr=s(t,expr(args[0])),x=v(t,expr(args[1])),pitch=s(t,expr(args[2]));
        pred(t,args[3]);emit(t,'STP',null,x,addr,pitch);return;
      }
      const vals=args.map(expr);
      const a=i=>s(t,vals[i]),b=i=>v(t,vals[i]),k=i=>frozen(t,vals[i]);
      if(statement){
        switch(name){
          case 'barrier':case 'fence':case 'trap':
            arity(0);emit(t,name==='barrier'?'BAR':name.toUpperCase(),null);return;
          case 'store':arity(2);emit(t,'ST',null,a(1),a(0));return;
          case 'storef':
            if(args.length!==2)arity(3);
            emit(t,'STV',null,asFloat(t,vals[1]),a(0),args.length===2?zero('s'):a(2));return;
          case 'store64':
            if(args.length!==2)arity(3);
            emit(t,'STV',null,b(1),a(0),args.length===2?zero('s'):a(2));return;
          case 'tile_a':case 'tile_b':
            arity(4);emit(t,name==='tile_a'?'LDA':'LDB',null,a(0),a(1),a(2),k(3));return;
          case 'pack_a':case 'pack_b':
            arity(3);emit(t,name==='pack_a'?'PACKA':'PACKB',null,b(0),a(1),k(2));return;
        }
        fail(t,'未知语句或未使用的返回值 '+name);
      }
      function effect(bank,op,...params){
        const d=fresh(bank,t);emit(t,op,d,...params);return d;
      }
      switch(name){
        case 'f32':{
          arity(1);
          if(literal(vals[0])||vals[0].fp)return asFloat(t,vals[0]);
          const q=calc(t,'v','VITOF',b(0));q.fp=true;return q;
        }
        case 'ftoi':arity(1);return calc(t,'v','VFTOI',asFloat(t,vals[0]));
        case 'as_bits':arity(1);return view(asFloat(t,vals[0]),false);
        case 'from_bits':arity(1);return view(b(0),true);
        case 'loadf':{
          arity(1);const q=effect('v','VLD',a(0));q.fp=true;return q;
        }
        case 'pack_f16':case 'pack_bf16':
          arity(2);return calc(t,'v',name==='pack_f16'?'VPKH':'VPKB',...vals.map(q=>asFloat(t,q)));
        case 'low_f16':case 'high_f16':case 'low_bf16':case 'high_bf16':{
          arity(1);
          const op=(name.startsWith('low')?'VLO':'VHI')+(name.endsWith('bf16')?'B':'H');
          const d=calc(t,'v',op,b(0));d.fp=true;return d;
        }
        case 'hmm':case 'bmm':case 'hmma':case 'bmma':{
          const accum=name.endsWith('a'),offset=+accum;
          arity(3+offset);
          const d=fresh('v',t);d.fp=true;
          if(accum)emit(t,'MOV',d,asFloat(t,vals[0]));
          emit(t,name.toUpperCase(),d,a(offset),a(offset+1),k(offset+2)).acc=accum;
          return d;
        }
        case 'fma':{
          arity(3);
          const [x,y,z]=vals.map(q=>asFloat(t,q));
          const d=fresh('v',t);d.fp=true;emit(t,'MOV',d,z);
          emit(t,'VFMA',d,x,y).acc=true;return d;
        }
        case 'fmin':case 'fmax':
          arity(2);return floatOp(t,name==='fmin'?'VFMIN':'VFMAX',...vals);
        case 'wave_id':arity(0);return calc(t,'s','WID');
        case 'wave_count':arity(0);return calc(t,'s','NWAVE');
        case 'lane_id':arity(0);return calc(t,'v','VID');
        case 'global_id':arity(0);return binary(t,'+',binary(t,'<<',calc(t,'s','WID'),imm(6)),calc(t,'v','VID'));
        case 'clock':arity(0);return effect('s','CLOCK');
        case 'arg':arity(1);return calc(t,'s','ARG',k(0));
        case 'load':arity(1);return effect('s','LD',a(0));
        case 'load64':case 'load8':arity(1);return effect('v',name==='load64'?'VLD':'VLD8',a(0));
        case 'atomic_add':case 'atomic_swap':
          arity(2);return effect('s',name==='atomic_add'?'ATADD':'SWAP',a(0),a(1));
        case 'row_or_a':case 'row_or_b':
          arity(1);return effect('v',name==='row_or_a'?'ROA':'ROB',a(0));
        case 'read_a':case 'read_b':
          arity(2);return effect('v',name==='read_a'?'RDA':'RDB',a(0),k(1));
        case 'mm':arity(3);return effect('v','MM',a(0),a(1),k(2));
        case 'mma':case 'dot8':{
          arity(name==='mma'?4:3);
          const d=fresh('v',t);emit(t,'MOV',d,b(0));
          if(name==='mma')emit(t,'MMA',d,a(1),a(2),k(3)).acc=true;
          else emit(t,'VDOT',d,b(1),b(2)).acc=true;
          return d;
        }
        case 'min':case 'max':case 'mul16':
          arity(2);return calc(t,'v',name==='mul16'?'VMUL':'V'+name.toUpperCase(),b(0),b(1));
        case 'splat':case 'v32':arity(1);return b(0);
        case 'relu8':arity(1);return calc(t,'v','VRELU',b(0));
        case 'shuffle':arity(2);return calc(t,'v','VSHX',b(0),k(1));
        case 'shr':arity(2);return binary(t,'>>>',...vals);
      }
      const f=functions.get(name);
      if(!f||f.kernel)fail(t,'未知的内核函数 '+name);
      if(calls.has(name)||calls.size>24)fail(t,'内联递归或调用过深');
      arity(f.params.length);
      calls.add(name);
      const frame=new Map();
      f.params.forEach((p,i)=>{
        if(frame.has(p.name))fail(p.t,'重复参数 '+p.name);
        const bank=type(p.t,p.size);
        if(bank==='buffer'||bank==='s'&&vals[i].bank==='v')fail(t,'内联参数类型不匹配');
        frame.set(p.name,bank==='s'?vals[i]:cast(t,bank,vals[i]));
      });
      const saved=scopes.splice(1),old=lineOverride;
      lineOverride=lineOverride||t;
      scopes.push(frame);
      const end=f.body.body.at(-1);
      if(end?.kind!=='return'||!end.value)fail(f.t,'内联函数应以返回值结束');
      for(const item of f.body.body.slice(0,-1)){
        if(item.kind!=='var')fail(item.t,'内联函数只接受局部声明和结尾 return');
        stmt(item);
      }
      const result=cast(t,type(f.t,f.size),expr(end.value));
      scopes.pop();scopes.push(...saved);lineOverride=old;calls.delete(name);
      return result;
    }
    function assign(n){
      const {t,left,right,op}=n;
      if(left.kind==='index'){
        if(op!=='=')fail(t,'buffer 写入仅支持 =');
        emit(t,'STV',null,v(t,expr(right)),address(left),zero('s'));return;
      }
      if(left.kind!=='name')fail(t,'需要可写变量');
      const q=resolve(t,left.name);
      if(q.fixed||!q.id||!q.local)fail(t,'不可写的变量 '+left.name);
      const value=expr(right);
      const result=op==='='?value:binary(t,op.slice(0,-1),q,value);
      emit(t,'MOV',q,cast(t,q.fp?'f':q.bank,result));
    }
    function scoped(n){scopes.push(new Map());stmt(n);scopes.pop()}
    function stmt(n){
      if(!n)return;
      const {t,kind}=n;
      if(kind==='var'){
        const bank=type(t,n.size);
        if(n.count||n.at||Array.isArray(n.value)||!n.value||bank==='buffer')fail(t,'内核局部变量需要初始值，不能是数组或 buffer');
        const value=expr(n.value);
        if(n.constant){
          if(bank!=='s')fail(t,'常量需要 const i32');
          bind(t,n.name,imm(frozen(t,value)));return;
        }
        const d=fresh(bank==='f'?'v':bank,t);d.local=true;d.fp=bank==='f';
        emit(t,'MOV',d,cast(t,bank,value));bind(t,n.name,d);return;
      }
      if(kind==='assign')return assign(n);
      if(kind==='call')return call(n,true);
      if(kind==='block'){
        scopes.push(new Map());n.body.forEach(stmt);scopes.pop();return;
      }
      if(kind==='return'){
        if(n.value)fail(t,'kernel 不能返回值');
        emit(t,'END',null);return;
      }
      if(kind==='if'){
        const no=label(),end=label();
        branch(n.test,no,false);scoped(n.yes);
        if(n.no){emit(t,'JMP',null,end);mark(t,no);scoped(n.no);mark(t,end)}
        else mark(t,no);
        return;
      }
      if(kind==='while'||kind==='for'){
        const head=label(),step=label(),end=label();
        scopes.push(new Map());stmt(n.init);
        branch(n.test,end,false);
        mark(t,head);loops.push({step,end});scoped(n.body);loops.pop();
        mark(t,step);stmt(n.step);branch(n.test,head,true);mark(t,end);
        scopes.pop();return;
      }
      if(kind==='break'||kind==='continue'){
        if(!loops.length)fail(t,'需要在循环内使用 '+kind);
        emit(t,'JMP',null,loops.at(-1)[kind==='break'?'end':'step']);return;
      }
      fail(t,'不支持的语句 '+kind);
    }
    if(tree.imports.length)fail(tree.imports[0].t,'use 声明请放入 host 块');
    for(const q of tree.vars){
      if(!q.constant||q.size!==-4)fail(q.t,'全局声明只支持 const i32');
      stmt(q);
    }
    const waves=options.waves??(fn.waves?frozen(fn.t,expr(fn.waves)):4);
    const budget=options.budget??(fn.budget?frozen(fn.t,expr(fn.budget)):16777215);
    if(!Number.isInteger(waves)||waves<1||waves>4||!Number.isInteger(budget)||budget<1||budget>16777215)
      fail(fn.t,'驻留组数量应为 1..4，预算应为 1..16777215');
    if(fn.params.length>8)fail(fn.t,'G7 只有 8 个参数槽');
    scopes.push(new Map());
    const params=fn.params.map((p,i)=>{
      const bank=type(p.t,p.size);
      if(bank!=='s'&&bank!=='buffer')fail(p.t,'入口参数需要 i32 或 buffer');
      const q=calc(p.t,'s','ARG',i);q.buffer=bank==='buffer';q.fixed=true;
      bind(p.t,p.name,q);return {name:p.name,type:bank==='s'?'i32':'buffer'};
    });
    stmt(fn.body);emit(fn.t,'END',null);
    return {...IR.allocate(source,rows,waves,budget),name:fn.name,params};
  }
  // Cache one program, exactly matching the physical G7 code store. The
  // generated dispatchers intentionally leave ownership with the CPU.
  function driver(kernels){
    const lines=['u32 fc_resident;','u32 fc_running;'];
    for(const [i,k] of kernels.entries()){
      const args=k.params.map((p,j)=>'u32 p'+j);
      lines.push('void launch_'+k.name+'('+args.join(', ')+') {',
        '    if (fc_running) trap();','    if (fc_resident != '+(i+1)+') {',
        '        gpu_begin('+k.waves+', '+k.budget+');',
        ...Array.from(k.words,w=>'        gpu_emit(0x'+w.toString(16)+');'),
        '        fc_resident = '+(i+1)+';','    }',
        ...args.map((p,j)=>'    gpu_arg('+j+', p'+j+');'),
        '    gpu_launch();','    fc_running = 1;','}');
    }
    lines.push('u32 compute_wait() {','    if (!fc_running) trap();','    u32 result = gpu_wait();',
      '    fc_running = 0;','    return result;','}',
      'void compute_release() {','    if (fc_running) trap();','    if (fc_resident) gpu_release();',
      '    fc_resident = 0;','}');
    return lines.join('\n');
  }
  function compile(source,options={}){
    source=source.replace(/\r\n?/g,'\n');
    const tokens=P.lex(source,true);
    let part=source,host='',hasHost=false;
    const start=tokens.findIndex((t,i)=>t.s==='host'&&tokens[i+1].s==='{');
    if(start>=0){
      const t=tokens[start],end=tokens.at(-2);
      if(end.s!=='}')fail(t,'host 块必须位于文件末尾');
      const lines=source.split('\n'),offset=q=>lines.slice(0,q.line-1).reduce((a,b)=>a+b.length+1,0)+q.col-1;
      part=source.slice(0,offset(t));hasHost=true;
      host=source.slice(offset(tokens[start+1])+1,offset(end));
    }
    const tree=P.parse(part,{b32:true,gpu:true}),functions=new Map(),kernels=[];
    for(const f of tree.functions){
      if(functions.has(f.name))fail(f.t,'重复函数 '+f.name);
      functions.set(f.name,f);
    }
    for(const f of tree.functions)if(f.kernel)kernels.push(lower(source,tree,f,functions,options));
    if(!kernels.length)fail(tree.eof,'需要至少一个 kernel void 入口');
    const gpu=options.kernel?kernels.find(k=>k.name===options.kernel):kernels[0];
    if(!gpu)fail(tree.eof,'找不到内核 '+options.kernel);
    const runtime=driver(kernels);
    const hostSource=hasHost?'use fabric;\n'+host+'\n'+runtime:'';
    let cpu=null;
    if(hasHost){
      try{cpu=F.compile(hostSource)}catch(e){
        if(e.line)fail({line:tokens[start+1].line+e.line-2,col:e.column||1},'B32 · '+(e.detail||e.message));
        throw e;
      }
    }
    return {language:'Fox 3.0',gpu,kernels,cpu,runtime,hostSource};
  }
  return {compile,driver};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Fox3;
