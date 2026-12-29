// Identical input layouts and explicit timing boundaries for G7 and B32.
// Reference arithmetic and passive traces never feed the hardware pipeline.
const G7Runs=(()=>{
  const browser=typeof module==='undefined';
  const G=browser?G7:require('./g7.js'),X=browser?XMem:require('./xmem.js');
  const R=browser?FabricRuns:require('./fabric-runs.js'),M=X.BASE;
  function check(ok,msg){if(!ok)throw Error(msg)}
  function equal(a,b,label){
    check(a.length===b.length,label+' 长度不一致');
    for(let j=0;j<a.length;j++)if(a[j]!==b[j])throw Error(label+'['+j+'] · '+a[j]+' ≠ '+b[j]);
  }
  function run(g,source,options,input,at,words,ticket=false){
    g.power();
    const p=g.program(source,options);
    const {x}=g;
    // Outside the measured interval. Detect missing writes even after
    // another trial. The CPU ticket immediately follows the matrix.
    x.upload(M+at,new Uint32Array(words+4).fill(0xdeadbeef));
    const up=x.measure(()=>{
      if(input)x.upload(M,input);
      if(ticket)x.write(M+98304,0);
    },true);
    const q=g.execute(options);
    const down=x.download(M+at,words);
    check(x.download(M+at+4*words,4).words.every((n,i)=>n===(ticket&&!i?0:0xdeadbeef)),'输出尾部越界');
    const {stats:s,record,timing}=q;
    const total=up.cycles+timing.cycles+down.clocks;
    const stats={waves:p.waves,codeBytes:p.codeBytes,boot:p.clocks,cycles:s.cycles,issued:s.issued,
        vectors:s.vectors,beats:s.beats,reads:s.reads,writes:s.writes,wait:s.wait,overlap:s.overlap,
        prefetch:s.prefetch,barriers:s.barriers,dots:s.dots,stalls:s.stalls,perWave:s.perWave,
        input:up.cycles,run:timing.cycles,output:down.clocks,total,cold:total+p.clocks};
    return {program:p.image,input,raw:new Int32Array(down.words.buffer),stats,record,traffic:timing};
  }
  function verifyTrace({record:r,stats:s,program}){
    check(r.length===s.cycles&&!r.lost&&!r.missed&&!r.truncated,'需要完整的 G7 轨迹');
    const n={issued:0,beats:0,reads:0,writes:0,overlap:0,prefetch:0,barriers:0,dots:0};
    const waves=[0,0,0,0];let wc=0,pc=0,lastBeat=-1,owner=-1;
    for(let i=0;i<r.length;i++){
      const e=r.at(i);
      check(e.clock===i,'轨迹时钟跳变');
        const op=e.issue?G.codes.get(e.op)?.name:null;
        // Immediate dots feed the lanes on issue. A tile starts next
        // clock, possibly after another tile's last beat on this edge.
        const direct=op==='VDOT';
        check(e.mac===(direct||i<=lastBeat),'乘加时钟不匹配');
        if(e.mac)check(e.mathWave===(direct?e.wave:owner),'乘加线程组不匹配');
        if(op==='MM'||op==='MMA'){
          check(i>=lastBeat,'分块乘加重叠');
          owner=e.wave;lastBeat=i+(e.word&4095)/4;
        }
      if(e.issue){
        check(program.words[e.pc]===e.word&&e.op===e.word>>>24,'发射指令不匹配');
        check((e.ready>>e.wave)&1,'等待中的组发射了指令');
        waves[e.wave]++;n.issued++;
          if(direct||op==='MM'||op==='MMA')n.dots++;
      }
      if(e.mac){
        n.beats++;
        if(e.store)n.overlap++;
        if(e.read)n.prefetch++;
      }
      n.reads+=+e.read;n.writes+=+e.store;n.barriers+=+e.bar;
      if(e.write){wc++;check(e.lanes&&e.vd!==0,'向量写回缺失')}
      if(e.pack)check(r.packed(pc++).clock===i,'分块写回缺失');
    }
    for(const key of Object.keys(n))check(s[key]===n[key],'G7 计数器不一致 · '+key);
    check(r.count===wc&&r.packs===pc,'写回次数不匹配');
    equal(waves,s.perWave,'线程组发射数');
    return n;
  }
  function matrix(g,source,{seed=13,...opts}={}){
    const input=R.inputs(seed);
    const item=run(g,source,{capture:3,...opts},new Uint32Array(input.buffer),32768,16384,true);
    equal(item.raw,R.matrix(input),'矩阵输出');
    return {...item,seed};
  }
  function digits(g,source,model,images,opts={}){
    const input=R.batchInput(model,images),n=images.length;
    const item=run(g,source,{capture:n>128?4:7,...opts},input,131072,12*n);
    const {raw,record:r,stats:s}=item;
    const packs=Math.ceil(n/8)*3,hidden=new Uint8Array(n*24);
    const next=[0,0,0,0];
    check(!r.truncated&&r.packs===packs,'隐藏层分块数量不正确');
    for(let j=0;j<packs;j++){
      const v=r.packed(j),i=next[v.wave]++;
      const base=8*(v.wave+s.waves*Math.floor(i/3));
      check(base<n&&v.part===i%3&&v.op===G.ops.get('PACKA').opcode,'隐藏层组编号或列编号不正确');
      for(let row=0;row<8;row++){
        const block=v.bytes.subarray(8*row,8*row+8);
        if(base+row<n)hidden.set(block,24*(base+row)+v.part*8);
        else check(block.every(v=>v===0),'无效尾行应为零');
      }
    }
    const list=images.map((image,i)=>{
      const ref=R.infer(model,image);
      const values=hidden.slice(24*i,24*i+24);
      const scores=raw.slice(12*i,12*i+10);
      const prediction=raw[12*i+10],stamp=raw[12*i+11];
      equal(values,ref.hidden,'隐藏层 '+i);equal(scores,ref.scores,'分类分数 '+i);
      check(prediction===ref.prediction,'分类结果不正确 · '+i);
      check(prediction===10?stamp===0:stamp>0&&stamp<s.cycles,'时间戳无效');
      return {hidden:values,scores,prediction,stamp};
    });
    return {...item,hidden,list};
  }
  function vector(g,source,{seed=41,...opts}={}){
    const input=R.pattern(256,seed),item=run(g,source,{capture:3,...opts},input,1024,256);
    equal(item.raw,Int32Array.from(input,(v,i)=>Math.max(0,((3*v+7)^(i&63)))),'向量结果');
    return item;
  }
  // Q12 numerical oracle for one output word. It is used only AFTER the
  // G7 program returns the entire RGB image plus iteration bytes on AXI4.
  function fractalPixel(x0,y0,max,jx,jy){
    let x=jx||jy?x0:0,y=jx||jy?y0:0,n=0;
    const cx=jx||jy?jx:x0,cy=jx||jy?jy:y0;
    while(n<max&&x*x+y*y<=67108864){
      const a=((x*x-y*y)>>12)+cx;
      y=((x*y)>>11)+cy;x=a;n++;
    }
    const channel=(phase,amp,base)=>{
      const v=128-Math.abs(((13*n+phase)&255)-128);
      return base+((v*v*amp)>>14);
    };
    const rgb=n===max?0x1c0e08:channel(-13,240,9)|(channel(23,220,17)<<8)|(channel(55,211,34)<<16);
    return (n<<24)|rgb;
  }
  const views={
    coast:[-8960,-4800,120,0,0],
    spiral:[-3620,224,9,0,0],
    julia:[-7680,-4800,120,-3054,463],
    islands:[-7168,-4480,112,-1638,2458]
  };
  function fractal(g,source,{view='coast',width=128,iterations=28,...opts}={}){
    check([128,256].includes(width)&&Object.hasOwn(views,view)&&Number.isInteger(iterations)
          &&iterations>=1&&iterations<=64,'分形范围无效');
    const height=width*5/8,[x0,y0,dx,jx,jy]=views[view];
    const step=Math.round(dx*128/width),tickets=width*height/64;
    const args=[tickets,width,x0,y0,step,iterations,jx,jy].map(v=>v>>>0);
    const item=run(g,source,{capture:0,...opts,args},new Uint32Array(4),16384,width*height);
    check(g.x.read(M)===tickets+item.stats.waves,'原子任务计数不符');
    for(let y=0,i=0;y<height;y++)for(let x=0;x<width;x++,i++){
      const ref=fractalPixel(x0+x*step,y0+y*step,iterations,jx,jy);
      if(item.raw[i]!==ref)throw Error('分形像素不匹配 · '+x+', '+y+' · '+G.hex(item.raw[i])+' / '+G.hex(ref));
    }
    return {...item,width,height,tickets,iterations,view,args};
  }
  return {run,matrix,digits,vector,fractal,fractalPixel,views,verifyTrace};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=G7Runs;
