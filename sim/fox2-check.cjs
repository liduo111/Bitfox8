// Compiler/ABI checks on the B32 hardware model, with both optimizer settings.
const {assert,host,run,B,F,Prof,start}=require('./fox2-helper.cjs');
const d=host(),modes=[{},{optimize:false}];
const errors=[
  ['','void main'],['i32 f(){if(1)return 2;}','可能没有返回值'],
  ['void g(){} void f(){i32 n=g();}','void 不能'],
  ['u32 x @ 2;','对齐'],['i8 a[0];','长度'],['i16 a[8193];','长度'],
  ['i32 x @ 4; u8 b @ 7;','重叠'],['u8 x @ 16384;','16 KiB'],
  ['i8 x[2] = {1,2,3};','初始值过多'],['i32 t[4]; void f(){t[-1]=0;}','越界'],
  ['i32 t[4]; void f(){t[4]=0;}','越界'],['void f(){KEY=1;}','写入'],
  ['void f(){i32 x=1/0;}','除数'],['void f(){u32 x=1<<32;}','移位'],
  ['void f(){u32 x=4294967296;}','32 位'],['void f(){return 9;}','返回值'],
  ['void f(){out(256,0);}','槽号'],['void f(){out(KEY,0);}','槽号'],
  ['void f(i32 a,i32 b,i32 c,i32 d,i32 e){}','四个'],
  ['void f(i32 a){}void g(){f();}','需要 1 个参数'],['void f(){break;}','循环内'],
  ['const i32 N=7;void f(){N++;}','不能写入'],['i32 main(){return 1;}','void main'],
  ['u32 x=KEY;','编译期常量'],['void f(){u32 x=unknown;}','找不到'],
  ['void f(){callHost();}','找不到函数'],['void f(){x() = 9;}','可写变量'],
  ['i32 a[4096];void f(){i32 b[1];}void main(){f();}','栈帧'],
  ['void f(){u8 a[10000];g();}void g(){u8 b[8000];}void main(){f();}','调用链'],
  ['void main(){out(0,1); /*','注释'],['void main(){main();}','不能调用']
];
for(const [src,needle] of errors){
  const program=src&&!src.includes('main(')?src+'\nvoid main(){}':src;
  assert.throws(()=>F.compile(program),e=>Number.isInteger(e.line)&&e.column>0&&e.message.includes(needle),src);
}
console.log('PASS',errors.length,'Fox 2 source diagnostics, line and column, static data and stack layout');

for(const opt of modes){
  const recursion=run(d,`
    i32 fact; i32 total; i32 fib; i32 order;
    i32 factorial(i32 n){ if (n<2) return 1; return n*factorial(n-1); }
    i32 seq(i32 n){ if(n<2)return n; return seq(n-1)+seq(n-2); }
    i32 tree(i32 n,i8 x,u16 y,i32 z){
      i32 tmp[6]={n,x,y,z};
      if(n>0)tmp[5]=tree(n-1,x-1,y+1,z*2);
      return tmp[0]+tmp[1]+tmp[2]+tmp[3]+tmp[4]+tmp[5];
    }
    i32 call(i32 a,i32 b,i32 c,i32 d){return ((a*10+b)*10+c)*10+d;}
    void main(){
      fact=factorial(10);
      total=tree(7,-2,9,1);
      fib=seq(11);
      order=call(seq(2),factorial(2),seq(4),factorial(3));
    }`,opt);
  assert.deepEqual([0,4,8,12].map(a=>d.peek(a)),[3628800,28+8*7+255,89,1236]);
  assert.equal(recursion.f.stackBytes,null);
  assert(recursion.p.stackPeak>=8*32&&recursion.p.stackPeak%16===0);
  assert.equal(recursion.p.saves,recursion.p.restores);
  assert.equal(d.regs[13],16384);

  const last=run(d,`
    u32 bottom @ 0 = 0x11223344;
    u32 top @ 16348 = 0xDEADBEEF;
    i32 f(i32 n){return n?f(n-1)+n:1;}
    void main(){bottom=f(30);}`,opt,6);
  assert.equal(last.s.fault,6);assert.equal(d.regs[13],16352);
  assert.equal(d.peek(0),0x11223344);assert.equal(d.peek(16348),0xdeadbeef);
  assert.match(last.f.listing[last.s.pc/4].detail,/栈空间不足/);

  const side=run(d,`
    i32 counter; i32 out1; i32 out2; i32 buf[5]={1,2,3,4,5}; i32 marker;
    i32 next(){counter++;return counter;}
    i32 digits(i32 a,i32 b,i32 c,i32 d){return 1000*a+100*b+10*c+d;}
    void bump(){marker+=100;}
    void main(){
      out1=digits(next(),next(),next(),next());
      buf[next()-1]+=next();
      if (counter==6 || next()) bump();
      if (!counter && next()) marker=9;
      i32 local[8]={10,11,12};
      out2=(counter==6?local[2]:next())+local[7];
      for (i32 i=0;i<5;i++){
        if(i==2)continue;
        for (i32 j=0;j<4;j++){if(j==2)break;marker+=i+j;}
      }
    }`,opt);
  assert.equal(side.mem('counter')[0],6);assert.equal(side.mem('out1')[0],1234);
  assert.equal(side.mem('out2')[0],12);assert.equal(side.mem('marker')[0],120);
  assert.deepEqual(side.mem('buf'),[1,2,3,4,11]);
  assert.equal(d.regs[13],16384);
  const cases=[
    ['i32 x=-1; u8 a[4]; void main(){a[x]=42;}',6],
    ['u32 x=0x40000000; i32 a[2]; void main(){x=a[x];}',6],
    ['i32 x=0;void main(){x=100/x;}',5],['i32 x=0;void main(){x=1%x;}',5],
    ['void main(){trap();}',6]
  ];
  for(const [code,fault] of cases)assert.equal(run(d,code,opt,6).s.fault,fault);

  const data=run(d,`
    i8 a @ 3=-128;u8 b @ 2=255;i16 c @ 0=-32500; u16 e @ 4=60000;
    i32 r[14];
    i8 neg(i32 a){return -a;}
    void main(){
      r[0]=a;r[1]=b;r[2]=c;r[3]=e;
      r[4]=0xffffffff>>31;r[5]=i32(0xffffffff)>>31;
      r[6]=i32(-2147483648)/-1;r[7]=(-9)%4;
      r[8]=u32(-1)>1;r[9]=neg(130);
      r[10]=dot8(-100,0x7FFD0280,0xFF050480);
      r[11]=mulhi(u32(-1),u32(-1)); r[12]=clz(0); r[13]=ror(3,1);
    }`,opt);
  assert.deepEqual(data.mem('r'),[-128,255,-32500,60000,1,-1,-2147483648,-1,1,126,16150,-2,32,-2147483647]);

  const count=30,names=Array.from({length:count},(_,i)=>'x'+i);
  const forced=run(d,`i32 result; i32 f(i32 i){return i*3+1;}
    void main(){
      `+names.map((name,i)=>'i32 '+name+'=f('+i+');').join('\n')+`
      result=`+names.join('+')+`;
    }`,opt);
  assert.equal(d.peek(0),count+3*(count-1)*count/2);
  assert(forced.p.spills>10&&forced.p.reloads>10&&forced.f.stats.spillSlots>10);
  assert.equal(forced.p.stackPeak,forced.f.stackBytes);
  assert.equal(d.regs[13],16384);

  const resume=F.compile(`
    u8 state;
    void push(i32 n){
      if (n) push(n-1);
      state = n + KEY;
      out(0,state);
      show();
    }
    void main(){push(3);}`,opt);
  const {trace}=start(d,resume);
  for(let i=0;i<4;i++){
    assert.equal(trace.run({held:1+i}).rc,1);
    assert.equal(d.scene[0],1+2*i);
    assert.equal(d.regs[13]%16,0);
  }
  assert.equal(trace.run().rc,2);assert.equal(d.regs[13],16384);
}
console.log('PASS ABI, signed subwords, recursive frames, argument order, live spills, stack guard, nested SHOW and resumption');

const dot=(N,x,y,code='sum+=a[k]*b[k];',opts={})=>{
  const a=Array.from({length:N},(_,i)=>(i*53+17&255)-128);
  const b=Array.from({length:N},(_,i)=>(i*29+123&255)-128);
  a[0]=-128;b[0]=127;
  const src=`i8 a[`+N+`] @ `+x+`={`+a+`};
    i8 b[`+N+`] @ `+y+`={`+b+`};i32 result @ 0;
    void main(){i32 sum=77; for(i32 k=0;k<`+N+`;k++){`+code+`}result=sum;}`;
  const p=run(d,src,opts);
  const stride=code.includes('k++')?2:1;
  assert.equal(d.peek(0)|0,a.reduce((sum,v,i)=>sum+(i%stride?0:v*b[i]),77));
  return p;
};
for(const len of [1,2,3,4,5,7,8,13,16,31,32,63,64,65,97,127,128,129]){
  for(const offset of [0,1,2,3]){
    const {p}=dot(len,16+offset,256);
    const groups=offset||len>128?0:len>>2;
    assert.equal(p.dot8,groups);
    assert.equal(p.mac+4*p.dot8,len);
  }
  assert.equal(dot(len,16,256,undefined,{vector:false}).p.dot8,0);
}
assert.equal(dot(13,16,100,'sum+=a[k]*b[k];k++;').p.dot8,0);
const tiled=`
  i8 a[16] @ 0={1,2,3,4,5,6,7,8,-1,3,5,-6,7,8,9,10};
  i8 b[32] @ 16={5,1,-1,-2,3,4,-2,1,1,0,-1,-2,4,-3,2,4,1,1,1,1,1,1,1,1,4,0,1,3,4,5,6,7};
  i32 c[8] @ 48;
  void main(){
    for(i32 i=0;i<2;i++){
      for(i32 j=0;j<4;j++){
        i32 x=0;
        for(i32 k=0;k<8;k++)x+=b[k+j*8]*a[i*8+k];
        c[4*i+j]=x;
      }
    }
  }`;
function product(src){
  const ref=run(d,src,{optimize:false}).mem('c');
  for(const mode of [{},{vector:false},{compact:true}]){
    const r=run(d,src,mode);
    assert.deepEqual(r.mem('c'),ref);
    if(!mode.compact)assert(r.f.stats.tiled);
  }
}
product(tiled);
product(tiled.replace('i32 c[8] @ 48;', '').replace('void main(){','void main(){i32 c[8];')
  .replace('i32 c[8];','i32 tmp[8];').replace('c[4*i+j]=x;', 'tmp[4*i+j]=x;')
  .replace('void main()', 'i32 c[8]; void main()').replace(/\}\s*$/, 'for(i32 m=0;m<8;m++)c[m]=tmp[m];}'));
console.log('PASS 91 aligned, misaligned, remainder, scalar and mutated-counter reductions through length 129, blocked transpose and stack output');
