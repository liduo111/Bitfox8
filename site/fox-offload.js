// Generate a real B32 caller for a library kernel. The CPU uploads the
// program once and reads the first result at every SHOW boundary.
const FoxOffload=(()=>{
  const web=typeof module==='undefined';
  const F=web?Fox3:require('./fox3.js'),X=web?XMem:require('./xmem.js');
  const P=web?FoxProfile:require('./fox-profile.js');
  function check(ok,text){if(!ok)throw Error('B32 · '+text)}
  function compile(plan,repeats=2){
    check(Number.isInteger(repeats)&&repeats>=1&&repeats<=64,'重复次数应为 1..64');
    const digits=plan.kind==='digits',base=digits?131072:plan.at,k=plan.kernel;
    check(k.params.length===(digits?0:1),'程序的入口参数与计算库约定不同');
    const source=plan.source.trimEnd()+'\n\n'+[
      'host {',
      '    u32 elapsed @ 0;',
      '    u32 count @ 4;',
      '    u32 first @ 8;',
      '    void main() {',
      '        for (u32 i = 0; i < '+repeats+'; i++) {',
      '            launch_'+k.name+'('+(digits?'':'0')+');',
      '            elapsed = compute_wait();',
      '            first = shared_read('+base+');',
      '            count++;',
      '            show();',
      '        }',
      '        compute_release();',
      '    }',
      '}',''
    ].join('\n');
    const compiled=F.compile(source,{waves:k.waves});
    check(k.words.length===compiled.gpu.words.length&&k.words.every((v,i)=>v===compiled.gpu.words[i]),'主机包装改变了内核');
    return {...compiled,source,repeats,base};
  }
  function run(g,plan,inputs,{repeats=Array.isArray(inputs)?inputs.length:2,onRead}={}){
    const jobs=Array.isArray(inputs)?inputs:[inputs],packed=jobs[0];
    check(jobs.length===1||jobs.length===repeats,'输入份数与运行次数不符');
    const code=compile(plan,repeats),d=g.x.d;
    const count=plan.kind==='digits'?12*packed[1]:plan.count;
    check(jobs.every(v=>v instanceof Uint32Array&&v.byteLength===packed.byteLength&&
        (plan.kind!=='digits'||v[1]===packed[1]))&&packed.byteLength<=code.base&&packed.length>0&&count>0&&
      code.base+count*4+16<=262144,'输入与输出布局错误');
    g.power();
    const load=d.load(code.cpu).hostCycles;
    const poison=new Uint32Array(count+4).fill(0xdeadbeef);
    g.x.upload(X.BASE+code.base,poison);
    const input=g.x.upload(X.BASE,packed).clocks;
    d.launch();
    const launches=[];
    let raw,previous=0;
    for(let i=0;i<repeats;i++){
      // SHOW suspends the B32 core. Host traffic and guards stay outside
      // its active-cycle interval. A new input may reuse the resident code.
      let upload=i===0?input:0;
      if(i){
        g.x.upload(X.BASE+code.base,poison);
        if(jobs.length>1)upload=g.x.upload(X.BASE,jobs[i]).clocks;
      }
      g.w.g7_capture(16);
      let r;
      try{r=d.run({budget:4194304,clocks:4194304})}finally{g.w.g7_capture(0)}
      check(r.rc===1&&d.peek(4)===i+1,'未在预期的 SHOW 停下');
      const stats=g.counters();
      check(stats.cycles===d.peek(0),'CPU 读取的 G7 周期不符');
      const profile=P.analyze(code.gpu,stats,g.profile(stats.cycles));
      const q=g.x.download(X.BASE+code.base,count);
      if(raw&&jobs.length===1)check(q.words.every((v,j)=>v===(raw[j]>>>0)),'重复运行结果不同');
      raw=new Int32Array(q.words.buffer);
      if(onRead)onRead(raw.slice(),i);
      check((raw[0]>>>0)===(d.peek(8)>>>0),'CPU 的首字读回不匹配');
      check(g.x.download(X.BASE+code.base+4*count,4).words.every(v=>v===0xdeadbeef),'输出越界');
      launches.push({upload,b32:r.cycles-previous,gpu:profile.cycles,issued:stats.issued,output:q.clocks,first:raw[0]>>>0});
      previous=r.cycles;
    }
    const end=d.run();
    check(end.rc===2&&g.read(5)===0,'没有正确释放 GPU');
    return {code,load,input,launches,release:end.cycles-previous,raw};
  }
  return {compile,run};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=FoxOffload;
