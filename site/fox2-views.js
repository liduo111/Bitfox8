// Read-only views of recorded regressions and of live B32 SRAM.
function fox2Views({el,set,node,fmt,download,choose}){
  const names={handScalar:'V6.6 · 标量',hand:'V6.6 · DOT8',tuned:'手写 · 展开',
    plain:'Fox · 关闭优化',scalar:'Fox · 标量',compact:'Fox · 紧凑',fast:'Fox · 快速',buffers:'动态 · 运行库'};
  const dynamic=JSON.parse(files['buffer-stats.json']);
  dynamic.kernel=dynamic.elapsed;
  let bench='ridge',runId=0,checking=false;
  const metric=el('Metric'),ref=el('Reference');
  const labels={kernel:'核心计算',cycles:'程序总计',codeBytes:'程序大小',loads:'数据读取',stalls:'等待',retired:'提交指令'};
  const units={kernel:'CPU 周期',cycles:'CPU 周期',codeBytes:'字节',loads:'次',stalls:'CPU 周期',retired:'条'};
  function cancel(){
    runId++;
    if(checking)set('Verified','复测已停止，已保留回归数据。');
    checking=false;set('Verify','本机复测');el('Progress').hidden=true;
  }
  function compare(which=bench){
    if(which!==bench){
      cancel();set('Verified','');bench=which;
    }
    const ridge=bench==='ridge',stats={...FOX2_STATS[bench],buffers:dynamic},key=metric.value;
    const avg=ridge&&key==='kernel';
    const val=k=>stats[k][key]/(avg?475:1);
    const label=k=>avg?val(k).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}):fmt(val(k));
    const base=ref.value,delta=(val('fast')/val(base)-1)*100;
    set('FoxValue',label('fast'));set('HandValue',label(base));
    set('Delta',(delta>0?'+':'')+delta.toFixed(2)+'%');
    el('BenchRace').setAttribute('aria-pressed',String(ridge));
    el('BenchMat').setAttribute('aria-pressed',String(!ridge));
    set('MetricLabel',key==='kernel'?(ridge?'平均每次神经网络决策':'32 × 32 矩阵计算'):labels[key]);
    set('MetricUnit',units[key]+'　·　数值越小，横条越短');
    const barlist=el('Bars');barlist.replaceChildren();
    const order=['fast','tuned','hand','compact','scalar','handScalar','plain'];
    if(!ridge)order.splice(3,0,'buffers');
    const max=Math.max(...order.map(val),1);
    for(const k of order){
      const button=node('button','','xBar'+(k==='fast'?' best':k===base?' ref':k==='buffers'?' runtime':''));
      const track=node('div','','xTrack'),bar=node('i');
      bar.style.width=100*val(k)/max+'%';track.append(bar);
      button.append(node('span',names[k]),track,node('b',label(k)));
      button.title='运行这份实现 · '+fmt(stats[k].codeBytes)+' 字节 · '+fmt(stats[k].cycles)+' CPU 周期';
      button.onclick=()=>k==='buffers'?choose('buffers','fast'):choose(bench,k);barlist.append(button);
    }
    set('Evidence',ridge?'475 次决策一致　·　476 次更新　·　第 1 名　·　3 HP':
      '1,024 个结果逐项一致　·　INT8 输入　·　INT32 累加');
    const boundary=key==='codeBytes'?'指令与参数初始化代码，不含 12 字节文件头。':
      key==='kernel'?(ridge?'从特征提取到按键返回，包含调用与返回。':'包含地址计算、访存、乘加和循环，排除输入生成。'):
      '完整程序，含初始化。排除 AXI 上传和 GPU 绘制。';
    set('Explain','随版本保存的原始样例回归结果。'+boundary+
      (ridge?'手写展开版固定使用 DOT8，复用输入并保留输出分数。':'动态版使用 8 KiB 堆，总计还包括分配、清零和释放。')+
      '点横条可以切换实现。差距按 Fox 除以手写值再减一计算。');
    if(!el('Verified').textContent)set('Verified','重新编译样例，复测快速版、两份手写 DOT8 程序'+(ridge?'。':'及动态版。'));
  }
  async function verify(){
    if(checking){cancel();return}
    const token=++runId,name=bench,race=name==='ridge',stats=FOX2_STATS[name];
    const progress=el('Progress');
    const delay=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    checking=true;set('Verify','停止');progress.hidden=false;progress.value=0;
    function check(ok,msg){if(!ok)throw Error(msg)}
    try{
      set('Verified','通过 AXI 装载三份程序…');await delay();
      if(token!==runId)return;
      const tests=['fast','tuned','hand'].map(mode=>{
        const program=mode==='fast'?Fox2.compile(files[name+'.fox2']):
          B32.assemble(Fox2Programs.assembly(name,mode,files));
        const d=B32Host.attach(new WebAssembly.Instance(model).exports);
        d.power();const {crc}=d.load(program);d.launch();
        check(crc===stats[mode].crc,'程序 CRC 已变化');
        return {d,mode,sum:0};
      });
      const n=race?476:1;
      for(let i=0;i<n;i++){
        if(token!==runId)return;
        for(const item of tests){
          const {d,mode}=item,v=d.run();
          check(v.rc===(race?1:2),'意外停机或预算不足');
          item.sum+=race?d.peek(36):mode==='fast'?d.peek(6144):d.regs[12];
          if(mode==='fast')continue;
          const first=tests[0].d;
          if(race){
            check(first.scene.every((x,j)=>x===d.scene[j]),'场景不同');
            check(d.peek(32)===first.peek(32),'按键不同');
            for(let addr=528;addr<568;addr+=4)check(d.peek(addr)===first.peek(addr),'网络状态不同');
          }else for(let addr=0;addr<6144;addr+=4)check(d.peek(addr)===first.peek(addr),'矩阵不同');
        }
        if(i%6===0||i===n-1){
          progress.value=(i+1)/n;
          set('Verified',race?'已核对 '+(i+1)+' / 476 次更新':'已核对 1,024 个元素');
          await delay();
        }
      }
      if(token!==runId)return;
      for(const {d,mode,sum} of tests){
        check(d.status().cycles===stats[mode].cycles&&sum===stats[mode].kernel,'与回归计数不同');
      }
      let extra='';
      if(!race){
        const program=Fox2.compile(files['buffers.fox2']),d=B32Host.attach(new WebAssembly.Instance(model).exports);
        d.power();check(d.load(program).crc===dynamic.crc,'动态版 CRC 已变化');d.launch();
        const view=Fox2Inspect.attach(d,program);
        for(let j=0;j<4;j++)check(d.run().rc===1,'动态版未到达输出检查点');
        const heap=view.snapshot().heap;
        check(heap.consistent&&heap.live===3,'动态版缓冲区无效');
        for(const [key,base] of [['a',4096],['bt',5120],['c',0]]){
          const block=heap.blocks.find(x=>x.handle===view.first(key));
          check(block?.size===(key==='c'?4096:1024),'动态版尺寸错误');
          for(let i=0;i<block.size;i+=4)check(d.peek(block.addr+i)===tests[0].d.peek(base+i),'动态版输入或结果不同');
        }
        const kernel=view.first('elapsed');
        check(kernel===dynamic.kernel,'动态版计数不同');
        check(d.run().rc===1&&d.run().rc===1&&d.run().rc===2&&
          d.status().cycles===dynamic.cycles&&!view.snapshot().heap.live,'动态版未完整释放');
        extra='　动态版 '+fmt(kernel);
      }
      set('Verified','复测通过 · 快速 / 手写展开 / V6.6　'+tests.map(x=>race?(x.sum/475).toFixed(2):fmt(x.sum)).join(' / ')+extra);
    }catch(e){if(token===runId)set('Verified','复测失败 · '+e.message)}
    finally{if(token===runId){checking=false;set('Verify','再次复测');progress.hidden=true}}
  }
  el('Verify').onclick=verify;
  metric.onchange=ref.onchange=()=>compare();
  el('BenchRace').onclick=()=>compare('ridge');
  el('BenchMat').onclick=()=>compare('matrix');
  const heat=el('Heat'),ctx=heat.getContext('2d');
  let grid,index=0,group=0;
  function metrics(id,items){
    const out=el(id);out.replaceChildren();
    for(const [label,value] of items){
      const card=node('div',label);card.append(node('b',value));out.append(card);
    }
  }
  function paintCell(){
    if(!grid)return;
    const {a,bt,c,N,low,high}=grid;
    index=Math.max(0,Math.min(index,c.length-1));
    const row=Math.floor(index/N),col=index%N;
    const dx=heat.width/N;
    ctx.fillStyle='#0f1c28';ctx.fillRect(0,0,heat.width,heat.height);
    for(let i=0;i<c.length;i++){
      const v=c[i],ratio=Math.sqrt(v<0?v/low:high?v/high:0);
      const tint=v<0?[255,155,94]:[89,238,201];
      ctx.fillStyle='rgb('+tint.map((x,j)=>Math.round([29,47,65][j]*(1-ratio)+x*ratio)).join(',')+')';
      ctx.fillRect(Math.round(i%N*dx),Math.round(Math.floor(i/N)*dx),Math.ceil(dx-1),Math.ceil(dx-1));
    }
    ctx.fillStyle='#fdffff23';ctx.fillRect(0,row*dx,heat.width,dx);ctx.fillRect(col*dx,0,dx,heat.height);
    ctx.lineWidth=3;ctx.strokeStyle='#fffcdf';ctx.strokeRect(col*dx+1,row*dx+1,dx-2,dx-2);
    ctx.lineWidth=1;ctx.strokeStyle='#000';ctx.strokeRect(col*dx+3,row*dx+3,dx-6,dx-6);
    set('Cell','C['+row+', '+col+']');set('CellValue',fmt(c[index]));
    const terms=[];
    for(let k=0;k<N;k+=4){
      const parts=[],end=Math.min(k+4,N);let sum=0;
      for(let j=k;j<end;j++){
        const x=a[row*N+j],y=bt[col*N+j];sum+=x*y;parts.push(x+' × '+(y<0?'('+y+')':y));
      }
      terms.push({k,end,sum,text:parts.join(' + ')});
    }
    const max=Math.max(1,...terms.map(q=>Math.abs(q.sum)));
    const out=el('Products');out.replaceChildren();
    function display(j){
      group=j;
      Array.from(out.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===j)));
      set('Terms',terms[j].text+' = '+fmt(terms[j].sum));
    }
    for(const [j,q] of terms.entries()){
      const slot=node('button'),track=node('span','','xGauge'),bar=node('i');
      slot.title=q.text+' = '+q.sum;slot.onclick=()=>display(j);
      slot.append(node('span',q.k+'–'+(q.end-1)),track,node('b',fmt(q.sum)));
      bar.style.width=50*Math.abs(q.sum)/max+'%';
      if(q.sum<0){bar.style.right='50%';bar.style.background='var(--fire)'}
      else bar.style.left='50%';
      track.append(bar);out.append(slot);
    }
    display(Math.min(group,terms.length-1));
    const sum=terms.reduce((a,b)=>a+b.sum,0);
    set('Sum','Σ '+fmt(sum)+(sum===c[index]?'　✓ 与 RAM 一致':'　≠ RAM'));
    heat.setAttribute('aria-label','矩阵 C 第 '+row+' 行第 '+col+' 列，值 '+c[index]+'，方向键移动');
  }
  function matrix(d,layout,profile,clock){
    const field=(name,addr,size,type,count)=>layout?.find(x=>x.name===name)||{addr,size,type,count};
    const ca=field('c',0,4,'i32',1024),aa=field('a',4096,1,'i8',1024),bb=field('bt',5120,1,'i8',1024);
    const N=Math.sqrt(ca.count);
    if(!Number.isInteger(N)||!N||N>64||aa.count!==ca.count||bb.count!==ca.count||
       ca.type!=='i32'||aa.type!=='i8'||bb.type!=='i8')return false;
    const [a,bt,c]=[aa,bb,ca].map(v=>Fox2Profile.read(d,v).data);
    let hits=0;
    c.forEach((v,i)=>{
      let expected=0;
      for(let k=0;k<N;k++)expected+=a[Math.floor(i/N)*N+k]*bt[(i%N)*N+k];
      if(expected===v)hits++;
    });
    const low=Math.min(...c),high=Math.max(...c);
    grid={a,bt,c,N,low,high};
    set('Hits',fmt(hits)+' / '+fmt(c.length)+' 一致');
    el('Hits').classList.toggle('xBad',hits!==c.length);
    set('MatTitle','C = A × B　'+N+' × '+N);
    set('Low',fmt(low));set('High',fmt(high));
    set('MatrixNote','点格子选结果，点横条查看对应的乘法。分组和由输入重算。');
    metrics('MatMetrics',[['矩阵计算周期',fmt(clock)],['完整 CPU 周期',fmt(d.status().cycles)],['执行 DOT8',fmt(profile.dot8)]]);
    paintCell();return true;
  }
  heat.onclick=e=>{
    if(!grid)return;
    const rect=heat.getBoundingClientRect(),N=grid.N;
    const pos=v=>Math.max(0,Math.min(N-1,Math.floor(v*N)));
    index=N*pos((e.clientY-rect.top)/rect.height)+pos((e.clientX-rect.left)/rect.width);
    paintCell();
  };
  heat.onkeydown=e=>{
    if(!grid)return;
    const n=grid.N,drift={ArrowLeft:-1,ArrowRight:1,ArrowUp:-n,ArrowDown:n}[e.key];
    if(!drift)return;
    e.preventDefault();
    if(drift===-1&&index%n===0||drift===1&&index%n===n-1)return;
    if(index+drift>=0&&index+drift<n*n){index+=drift;paintCell()}
  };
  el('CSV').onclick=()=>{
    if(!grid)return;
    const {c,N}=grid;
    const rows=Array.from({length:N},(_,i)=>c.slice(i*N,i*N+N).join(','));
    download('matrix-C.csv',rows.join('\n')+'\n','text/csv');
  };
  return {compare,cancel,matrix,metrics,names};
}
