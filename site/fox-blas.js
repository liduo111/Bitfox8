// Shape-specialized Fox source. The host only packs/unpacks buffers.
// Every arithmetic operation in a plan is compiled and executed on G7.
const FoxBLAS=(()=>{
  const web=typeof module==='undefined';
  const F=web?Fox3:require('./fox3.js'),H=web?Half:require('./half.js');
  const Z=web?G7Runs:require('./g7-runs.js'),D=web?FPRuns:require('./fp-runs.js');
  const P=web?FoxProfile:require('./fox-profile.js');
  const round=(n,d)=>Math.ceil(n/d)*d;
  const check=(ok,m)=>{if(!ok)throw RangeError('FoxBLAS · '+m)};
  function dim(n,max,name){
    check(Number.isInteger(n)&&n>=1&&n<=max,name+' 必须在 1..'+max+' 之间');return n;
  }
  function array(v,n,name,i8=false,integer=false){
    check((Array.isArray(v)||ArrayBuffer.isView(v))&&v.length===n,name+' 需要 '+n+' 个元素');
    for(let j=0;j<n;j++){
      const x=v[j];
      check(typeof x==='number'&&(!i8||Number.isInteger(x)&&x>=-128&&x<=127)&&
        (!integer||Number.isInteger(x)&&x>=-2147483648&&x<=2147483647),name+'['+j+'] 数据类型或范围错误');
    }
  }
  function literal(x,integer=false){
    if(integer){check(Number.isInteger(x)&&x>=-2147483647&&x<=2147483647,'整数标量超限');return String(x)}
    check(typeof x==='number'&&Number.isFinite(Math.fround(x)),'系数需要有限 FP32 数');
    return Math.fround(x).toExponential(9);
  }
  function finish(spec){
    check(spec.at%16===0&&spec.count%4===0&&spec.at+4*spec.count+16<=262144,'布局超出 256 KiB，已预留写越界保护');
    const kernel=F.compile(spec.source).gpu;
    return Object.freeze({...spec,kernel,bytes:spec.at+4*spec.count});
  }
  function gemm(opts={}){
    const m=dim(opts.m,4096,'M'),n=dim(opts.n,4096,'N'),k=dim(opts.k,4096,'K');
    const batch=dim(opts.batch??1,1024,'batch'),type=opts.type??'fp16',int=type==='i8',bf=type==='bf16';
    check(int||bf||type==='fp16','type 需要 fp16、bf16 或 i8');
    const {transposeA=false,transposeB=false,sharedB=false,bias=false,activation='none',alpha=1,beta=0,fused=true}=opts;
    for(const flag of [transposeA,transposeB,sharedB,bias,fused])check(typeof flag==='boolean','布尔选项错误');
    check(['none','relu'].includes(activation),'activation 需要 none 或 relu');
    const aLit=literal(alpha,int),bLit=literal(beta,int),relu=activation==='relu';
    const mp=round(m,8),np=round(n,8),mt=mp/8,nt=np/8,bs=int?1:2;
    const limit=128/bs,panels=Math.ceil(k/limit),pitch=panels===1?round(k*bs,8):128;
    const step=pitch/bs,tail=k-step*(panels-1),use=int?round(tail,4):tail;
    const aBytes=mp*pitch*panels,bBytes=np*pitch*panels,cBytes=mp*np*4;
    const bAt=aBytes*batch,biasAt=bAt+bBytes*(sharedB?1:batch),cAt=biasAt+(bias?4*np:0);
    const at=cAt+(beta!==0?batch*cBytes:0),count=batch*mp*np;
    check(at+4*count+16<=262144,'矩阵、面板和结果超出共享内存');
    const canTune=m===128&&n===128&&k===128&&batch===1&&!bias&&!relu&&alpha===1&&beta===0;
    let algorithm=opts.algorithm??'auto';
    check(['auto','tuned','resident','stream'].includes(algorithm),'未知分块策略');
    if(algorithm==='auto')algorithm=canTune?'tuned':panels<=2?'resident':'stream';
    check(algorithm!=='tuned'||canTune,'专用内核只支持没有后处理的 128³ 单次乘法');
    check(algorithm!=='resident'||panels<=2,'驻留策略最多使用两个 K 面板');
    const tuned=algorithm==='tuned',stream=algorithm==='stream';
    const capacity=stream?nt:Math.floor(16/panels),strips=nt>capacity;
    const byCol=mt<4&&nt>mt;
    const waves=dim(opts.waves??(tuned?(int?4:3):Math.min(4,byCol?nt:mt)),4,'waves');
    const post=alpha!==1||beta!==0||bias||relu;
    const tileIndex=(row,col)=>((row>>3)*nt+(col>>3))*64+(row&7)*8+(col&7);
    function pack(data){
      const {a,b,c}=data;
      array(a,m*k*batch,'A',int);array(b,k*n*(sharedB?1:batch),'B',int);
      if(bias)array(data.bias,n,'bias',false,int);
      if(beta!==0)array(c,m*n*batch,'C',false,int);
      const input=new Uint32Array(at/4),short=int?new Int8Array(input.buffer):new Uint16Array(input.buffer);
      const put=x=>int?x:H.from(x,bf);
      for(let q=0;q<batch;q++){
        for(let i=0;i<m;i++)for(let t=0;t<k;t++){
          const index=q*aBytes/bs+Math.floor(t/step)*mp*step+i*step+t%step;
          short[index]=put(a[q*m*k+(transposeA?t*m+i:i*k+t)]);
        }
        if(q===0||!sharedB)for(let j=0;j<n;j++)for(let t=0;t<k;t++){
          const index=bAt/bs+q*bBytes/bs+Math.floor(t/step)*np*step+j*step+t%step;
          short[index]=put(b[q*n*k+(transposeB?j*k+t:t*n+j)]);
        }
        if(beta!==0)for(let i=0;i<m;i++)for(let j=0;j<n;j++){
          const x=c[q*m*n+i*n+j];
          input[cAt/4+q*mp*np+tileIndex(i,j)]=int?x:H.bits(x);
        }
      }
      if(bias)for(let j=0;j<n;j++)input[biasAt/4+j]=int?data.bias[j]:H.bits(data.bias[j]);
      return input;
    }
    function unpack(words){
      check(words.length===count,'输出缓冲区长度不符');
      const out=int?new Int32Array(batch*m*n):new Float32Array(batch*m*n);
      for(let q=0;q<batch;q++)for(let i=0;i<m;i++)for(let j=0;j<n;j++){
        const x=words[q*mp*np+(tuned?i*np+j:tileIndex(i,j))];
        out[q*m*n+i*n+j]=int?x:H.value(x);
      }
      return out;
    }
    const describe={kind:'gemm',type,algorithm,m,n,k,batch,mp,np,panels,pitch,waves,at,count,
      alpha,beta,activation,bias,fused,transposeA,transposeB,sharedB,pack,unpack};
    if(tuned){
      const name=int?'panels':bf?'bfloat':'mixed';
      const file=name+'.fox3';
      let source=web?files[file]:require('node:fs').readFileSync(require('node:path').join(__dirname,file),'utf8');
      source=source.replace('void '+name+'()','void gemm(buffer mem)').replace(/@ \d/,'@ '+waves)
        .replace(/tile_b\((\d+)/g,'tile_b(mem + $1')
        .replace(/(i32 (?:next|ptr|base) = )/g,'$1mem + ');
      if(!int)source=source.replace(/tile_a\(/g,'tile_a(mem + ');
      return finish({...describe,source});
    }
    const op=int?'mm':bf?'bmm':'hmm',ty=int?'v32':'f32',load=int?'load64':'loadf',store=int?'store64':'storef';
    const lines=['// '+batch+' x ['+m+', '+k+'] * ['+k+', '+n+']  '+type+'  '+algorithm,
      '// Tile-major 8 x 8 output. Padded cells are removed on readback.',
      'kernel void gemm(buffer mem) @ '+waves+', 4000000 {'];
    let depth=1;
    const line=s=>lines.push('    '.repeat(depth)+s);
    const start=s=>{line(s+' {');depth++},end=()=>{depth--;line('}')};
    const offset=(n,d=0)=>(n?' + '+n:'')+(batch>1&&d?' + sample * '+d:'');
    line('i32 id = wave_id();');
    if(batch>1){line('i32 sample = 0;');start('while (sample < '+batch+')')}
    if(strips){line('i32 strip = 0;');start('while (strip < '+nt+')');
      line('i32 cols = '+capacity+';');line('if (strip + cols > '+nt+') cols = '+nt+' - strip;')}
    const col=strips?'(strip + j)':'j',cols=strips?'cols':String(nt);
    const B='mem'+offset(bAt,sharedB?0:bBytes),A='mem'+offset(0,aBytes);
    if(!stream){
      if(waves>1)start('if (!id)');
      for(let p=0;p<panels;p++)line('tile_b('+B+offset(p*np*pitch)+(strips?' + strip * '+8*pitch:'')+', '+(strips?'cols * 8':np)+', '+(panels===2?8*p:0)+', '+pitch+');');
      if(waves>1){end();line('barrier();')}
    }
    line('i32 i = '+(byCol?'0':'id')+';');start('while (i < '+mt+')');
    if(!stream)for(let p=0;p<panels;p++)line('tile_a('+A+offset(p*mp*pitch)+' + i * '+8*pitch+', 8, id'+offset(p*4)+', '+pitch+');');
    line('i32 j = '+(byCol?'id':'0')+';');start('while (j < '+cols+')');
    if(stream){
      line(ty+' acc = '+(int?'0':'0.0')+';');
      line('i32 t = 0;');start('while (t < '+panels+')');
      line('tile_a('+A+' + i * '+8*pitch+' + t * '+mp*pitch+', 8, id, '+pitch+');');
      line('tile_b('+B+' + j * '+8*pitch+' + t * '+np*pitch+', 8, id, '+pitch+');');
      if(panels>1&&use!==step){
        line('if (t == '+(panels-1)+') acc = '+op+'a(acc, id, id, '+use+');');
        line('else acc = '+op+'a(acc, id, id, '+step+');');
      }else line('acc = '+op+'a(acc, id, id, '+use+');');
      line('t++;');end();
    }else{
      line(ty+' acc = '+op+'(id, j, '+(panels===1?use:step)+');');
      if(panels===2)line('acc = '+op+'a(acc, id + 4, j + 8, '+use+');');
    }
    line('i32 out = mem'+offset(at,cBytes)+' + (i * '+nt+' + '+col+') * 256;');
    if(post&&!fused){
      line('// Materialize the accumulator in shared memory for the split control.');
      line(store+'(out, acc);');line('fence();');line('acc = '+load+'(out);');
    }
    if(alpha!==1)line('acc = acc * '+aLit+';');
    if(beta!==0){
      const old=load+'(out - '+(at-cAt)+')';
      if(int)line('acc += '+(beta===1?old:old+' * '+bLit)+';');
      else line('acc = fma('+old+', '+bLit+', acc);');
    }
    if(bias){
      const v='load8(mem + '+biasAt+' + '+col+' * 32)';
      line('acc += '+(int?v:'from_bits('+v+')')+';');
    }
    if(relu)line('acc = '+(int?'max(acc, 0)':'fmax(acc, 0.0)')+';');
    line(store+'(out, acc);');line('j += '+(byCol?waves:1)+';');end();
    line('i += '+(byCol?1:waves)+';');end();
    if(!stream&&waves>1&&(strips||batch>1))line('barrier();');
    if(strips){line('strip += '+capacity+';');end()}
    if(batch>1){line('sample++;');end()}
    end();
    return finish({...describe,source:lines.join('\n')+'\n'});
  }
  // FP32 AXPY, scale, dot and absolute sum. All reduction stages,
  // including the final cross-wave sum, execute on G7.
  function vector(opts={}){
    const n=dim(opts.n,65536,'length'),op=opts.op??'axpy',alpha=opts.alpha??1;
    check(['axpy','scal','dot','asum'].includes(op),'未知向量运算');
    const binary=op==='axpy'||op==='dot',reduce=op==='asum'||op==='dot';
    const pad=round(n,64),len=4*pad;
    const waves=dim(opts.waves??Math.min(4,pad/64),4,'waves');
    const scratch=(binary?2:1)*len,at=scratch+(reduce&&waves>1?256*waves:0);
    const count=reduce?64:pad,coef=literal(alpha);
    const code=['// '+op.toUpperCase()+' · '+n+' FP32 values, zero-padded to '+pad,
      'kernel void '+op+'(buffer mem) @ '+waves+', 1000000 {',
      '    i32 id = wave_id();',
      '    i32 p = id * 256;'];
    if(reduce)code.push('    f32 acc = 0.0;');
    code.push('    while (p < '+len+') {','        f32 x = loadf(mem + p);');
    if(binary)code.push('        f32 y = loadf(mem + '+len+' + p);');
    if(reduce)code.push('        '+(binary?'acc = fma(x, y, acc);':'acc += from_bits(as_bits(x) & 0x7fffffff);'));
    else code.push('        storef(mem + '+at+' + p, '+(binary?'fma(x, '+coef+', y)':'x * '+coef)+');');
    code.push('        p += '+waves*256+';','    }');
    if(reduce){
      if(waves>1){
        code.push('    storef(mem + '+scratch+' + id * 256, acc);','    fence();','    barrier();',
          '    if (id) return;');
        for(let w=1;w<waves;w++)code.push('    acc += loadf(mem + '+(scratch+256*w)+');');
      }
      for(const stride of [32,16,8,4,2,1])code.push('    acc += from_bits(shuffle(as_bits(acc), '+stride+'));');
      code.push('    storef(mem + '+at+', acc);');
    }
    code.push('}');
    function pack({x,y}){
      array(x,n,'x');if(binary)array(y,n,'y');
      const input=new Float32Array(scratch/4);input.set(x);if(binary)input.set(y,pad);
      return new Uint32Array(input.buffer);
    }
    function unpack(raw){
      check(raw.length===count,'向量输出长度不符');
      return Float32Array.from(raw.subarray(0,reduce?1:n),H.value);
    }
    return finish({kind:op,type:'fp32',alpha,waves,n,at,count,pack,unpack,source:code.join('\n')+'\n'});
  }
  function measure(g,plan,input,options={}){
    const kernel=options.kernel||plan.kernel;
    const packed=plan.pack(input),capture=options.capture??19;
    const q=Z.run(g,kernel,{args:[0],capture,budget:Math.min(4000000,kernel.budget)},packed,plan.at,plan.count);
    q.stats.fp=D.counters(g);
    if(capture&16)q.profile=P.analyze(kernel,q.stats,q.record.profile);
    q.values=plan.unpack(q.raw);
    return q;
  }
  // One relocatable workspace per binding. Several plans can coexist,
  // use independent addresses and join a single Fox Compute queue.
  function bind(ctx,plan,input){
    const packed=plan.pack(input);
    const buf=ctx.alloc(Math.max(plan.bytes/4,plan.waves*64));
    try{ctx.upload(buf,packed)}catch(e){ctx.free(buf);throw e}
    return Object.freeze({
      buffer:buf,update(data){return ctx.upload(buf,plan.pack(data))},
      enqueue(options){return ctx.enqueue(plan.kernel,[buf],options)},
      read(){return plan.unpack(ctx.download(buf,plan.count,plan.at/4).words)},
      run(options){const job=ctx.run(plan.kernel,[buf],options);return {...job,values:this.read()}},
      free(){ctx.free(buf)}
    });
  }
  // Tune on the actual device model. Candidates have the same K order.
  // Validate all logical result bits before allowing timing to decide.
  function tune(g,opts,input,{objective='total',waves=[1,2,3,4],algorithms,onTrial}={}){
    check(['cycles','total','cold'].includes(objective),'未知计时目标');
    const base=gemm(opts);
    if(!algorithms)algorithms=[base.algorithm,...(base.panels<=2?['resident']:[]),'stream'];
    check(Array.isArray(waves)&&waves.length>0&&waves.length<=4&&Array.isArray(algorithms)&&algorithms.length>0&&algorithms.length<=4,'候选集错误');
    const plans=[];
    for(const algorithm of new Set(algorithms))for(const w of new Set(waves))
      plans.push(gemm({...opts,algorithm,waves:w}));
    return tunePlans(g,plans,input,{objective,onTrial});
  }
  function tunePlans(g,plans,input,{objective='total',onTrial}={}){
    check(['cycles','total','cold'].includes(objective),'未知计时目标');
    check(Array.isArray(plans)&&plans.length>0&&plans.length<=16,'候选集错误');
    const seen=new Set(),trials=[];
    let expected,winner;
    for(const plan of plans){
      const algorithm=plan.algorithm??(plan.fused?'fused':'split');
      const key=algorithm+'-'+plan.waves+'-'+Array.from(plan.kernel.words).join(',');
      if(seen.has(key))continue;
      seen.add(key);
      const q=measure(g,plan,input,{capture:0});
      const values=new Uint32Array(q.values.buffer);
      if(!expected)expected=values;
      else check(values.length===expected.length&&values.every((v,i)=>v===expected[i]),'候选程序结果不一致 '+key);
      const {cycles,total,cold,reads,writes}=q.stats;
      const item={algorithm,waves:plan.waves,cycles,total,cold,reads,writes,words:plan.kernel.words.length};
      trials.push(item);if(onTrial)onTrial({...item},trials.length);
      if(!winner||item[objective]<winner.metrics[objective]||
          (item[objective]===winner.metrics[objective]&&item.cold<winner.metrics.cold))winner={plan,metrics:item};
    }
    return {...winner,trials,objective};
  }
  return {gemm,vector,measure,bind,tune,tunePlans};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=FoxBLAS;