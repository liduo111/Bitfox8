// Counted loops, conservative interval analysis and legality of signed
// reductions. A proof must cover bounds, every lane and every outer index.
const Fox2Loops=(()=>{
  const exact=x=>({lo:x,hi:x,stride:0});
  const gcd=(a,b)=>b?gcd(b,a%b):a;
  function walk(s,match){
    if(!s)return false;
    if(match(s))return true;
    if(s.kind==='block')return s.body.some(x=>walk(x,match));
    if(s.kind==='if')return walk(s.yes,match)||walk(s.no,match);
    if(s.kind==='for'||s.kind==='while')return walk(s.init,match)||walk(s.step,match)||walk(s.body,match);
    return false;
  }
  function counted(s){
    const v=s.init,end=s.test,inc=s.step;
    if(s.kind!=='for'||v?.kind!=='var'||v.constant||v.elements||Math.abs(v.size)!==4||
       v.value?.num!==0||end.op!=='<'||end.left.ref!==v||inc?.kind!=='assign'||
       inc.left.ref!==v||inc.op!=='+='||inc.right.num!==1)return null;
    const n=end.right.num;
    if(!Number.isInteger(n)||n<1||n>16384||walk(s.body,x=>x.kind==='assign'&&x.left.ref===v))return null;
    return {v,n,range:{lo:0,hi:n-1,stride:n===1?0:1}};
  }
  function interval(e,ranges){
    if(!e)return exact(0);
    if(e.num!==undefined)return exact(e.num);
    if(e.kind==='name')return ranges.get(e.ref);
    if(e.kind!=='binary'||!['+','-','*','<<'].includes(e.op))return;
    let a=interval(e.left,ranges),b=interval(e.right,ranges);
    if(!a||!b||a.lo<0||b.lo<0)return;
    if(e.op==='*'&&a.lo===a.hi)[a,b]=[b,a];
    let lo,hi,stride;
    if(e.op==='+'||e.op==='-'){
      lo=a.lo+(e.op==='+'?b.lo:-b.hi);
      hi=a.hi+(e.op==='+'?b.hi:-b.lo);
      stride=gcd(a.stride,b.stride);
    }else{
      if(b.lo!==b.hi||e.op==='<<'&&b.hi>30)return;
      const m=e.op==='<<'?2**b.lo:b.lo;
      lo=a.lo*m;hi=a.hi*m;stride=a.stride*m;
    }
    if(lo<0||hi>0x7fffffff)return;
    return {lo,hi,stride};
  }
  function reduction(s,ranges,vector){
    const loop=counted(s);
    if(!loop||loop.n>128)return;
    const {v,n}=loop;
    const body=s.body.kind==='block'?s.body.body:[s.body];
    if(body.length!==1)return;
    const stmt=body[0];
    if(stmt.kind!=='assign'||stmt.op!=='+='||stmt.left.kind!=='name'||
       stmt.left.ref.global||Math.abs(stmt.left.size)!==4||stmt.right.op!=='*')return;
    const inputs=[];
    let aligned=true;
    for(const e of [stmt.right.left,stmt.right.right]){
      if(e.kind!=='index'||e.ref.size!==-1)return;
      const i=e.index;
      let base;
      if(i.ref!==v){
        if(i.op!=='+')return;
        if(i.right.ref===v)base=i.left;
        else if(i.left.ref===v)base=i.right;
        else return;
      }
      const r=interval(base,ranges);
      if(!r||r.lo<0||r.hi+n>e.ref.elements)return;
      const origin=e.ref.global?e.ref.addr:e.ref.offset;
      if((origin+r.lo)%4||r.stride%4)aligned=false;
      inputs.push({base,ref:e.ref,range:r});
    }
    // Cap unroll cost in emitted instructions. Long signed reductions
    // are practical only if all complete groups lower to DOT8.
    if(n>64&&!(vector&&aligned))return;
    return {stmt,inputs,n,lanes:vector&&aligned&&n>=4?4:1,aligned};
  }
  function expand(s,loop,ranges,vector){
    if(!loop||loop.n>16||s.body.kind!=='block'||s.body.body.length>6)return false;
    // A short constant fill can share one scaled base. Byte packers can
    // use immediate shifts. Preserve assignment order and all side effects.
    const body=s.body.body;
    if(body.length===1&&body[0].kind==='assign'&&body[0].op==='='&&
       body[0].left.kind==='index'&&body[0].right.num!==undefined)return true;
    if(loop.n===4&&body.length<=3&&body.every(x=>x.kind==='assign'&&x.left.kind==='name')&&
       body.some(x=>x.op==='|='&&x.right.op==='<<'))return true;
    if(!vector)return false;
    // Expand explicit four-lane streams too. These bodies cannot jump,
    // mutate the induction variable or change the number of iterations.
    if(loop.n<=8&&s.body.body.some(x=>x.kind==='assign'&&x.right.name==='dot8')&&
       s.body.body.every(x=>x.kind==='var'&&!x.elements||x.kind==='assign'&&x.right.name==='dot8'))
      return true;
    const inner=s.body.body.filter(x=>x.kind==='for');
    if(inner.length!==1||s.body.body.some(x=>!['assign','var','for'].includes(x.kind)))return false;
    const r=new Map(ranges);r.set(loop.v,loop.range);
    const plan=reduction(inner[0],r,true);
    return plan?.lanes===4&&loop.n*plan.n<=256;
  }
  // Coefficient of the current induction variable. Other counted indices
  // belong to enclosing loops and are invariant during this loop.
  function slope(e,v,ranges){
    if(!e||interval(e,ranges))return 0;
    if(e.kind==='name'&&e.ref===v)return 1;
    if(e.kind!=='binary')return NaN;
    const s=slope(e.left,v,ranges);
    if(e.op==='+'||e.op==='-')return s+(e.op==='+'?1:-1)*slope(e.right,v,ranges);
    if(e.op==='*')return e.left.num!==undefined?e.left.num*slope(e.right,v,ranges):s*e.right.num;
    if(e.op==='<<')return s*2**e.right.num;
    return NaN;
  }
  // Four independent reductions can reuse each element of a common input.
  // Require distinct output storage and consecutive results. Reject any
  // call, arbitrary offset or extra side effect in the entire column body.
  function tile(s,loop,ranges,vector){
    if(!loop||loop.n%4||s.body.kind!=='block'||s.body.body.length!==3)return;
    const [acc,inner,store]=s.body.body;
    if(acc.kind!=='var'||acc.constant||acc.elements||acc.value?.num!==0||
       store.kind!=='assign'||store.op!=='='||store.left.kind!=='index'||
       Math.abs(store.left.size)!==4||store.right.ref!==acc)return;
    const {v,range}=loop;
    const scope=new Map(ranges);scope.set(v,range);
    const plan=reduction(inner,scope,vector);
    if(!plan||plan.stmt.left.ref!==acc||plan.n>(plan.lanes===4?128:48))return;
    const dst=interval(store.left.index,scope);
    if(!dst||dst.lo<0||dst.hi>=store.left.ref.elements||slope(store.left.index,v,ranges)!==1)return;
    const strides=plan.inputs.map(x=>slope(x.base,v,ranges));
    if(strides[1]===0){strides.reverse();plan.inputs.reverse()}
    if(strides[0]!==0||!Number.isInteger(strides[1])||strides[1]<plan.n)return;
    return {...plan,stride:strides[1],store};
  }
  return {counted,interval,reduction,expand,exact,tile};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Fox2Loops;
