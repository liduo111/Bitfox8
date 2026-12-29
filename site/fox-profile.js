// Lossless event counts over the whole job. A launch may last longer
// than the cycle trace. The raw hardware observer folds adjacent buckets.
const FoxProfile=(()=>{
  const G=typeof module==='undefined'?G7:require('./g7.js');
  const fields=['clocks','issued','int8','floating','matrix','reads','writes','writebacks','sleep','blocked','overlap','gap'];
  function check(ok,m){if(!ok)throw Error('Profiler · '+m)}
  function analyze(k,s,raw){
    check(raw&&raw.cycles===s.cycles,'缺少完整采样，请使用 capture 位 16');
    const {cycles,width,pcs,bins}=raw;
    const windows=[],code=[],lines=new Map(),perWave=[0,0,0,0],all={};
    for(const name of fields)all[name]=0;
    check(bins.length===Math.ceil(cycles/width)*12&&pcs.length===2048,'长度不匹配');
    for(let i=0;i<bins.length;i+=12){
      const row={start:i/12*width};
      fields.forEach((name,j)=>{row[name]=bins[i+j];all[name]+=row[name]});
      check(row.clocks===row.issued+row.sleep+row.blocked,'发射时间分组');
      check(row.clocks===Math.min(width,cycles-row.start),'采样窗跨度');
      windows.push(row);
    }
    for(const [key,n] of Object.entries({clocks:s.cycles,issued:s.issued,reads:s.reads,writes:s.writes,
      int8:s.beats,floating:s.fp?.beats,matrix:s.fp?.mixed})){
      if(n!==undefined)check(all[key]===n,key+' · '+all[key]+' / '+n);
    }
    for(let pc=0;pc<256;pc++){
      let issued=0,blocked=0;
      const waves=[];
      for(let w=0;w<4;w++){
        const index=2*(pc+w*256);
        issued+=pcs[index];perWave[w]+=pcs[index];blocked+=pcs[index+1];
        waves.push(pcs[index]);
      }
      if(!(issued||blocked))continue;
      const word=k.words[pc],op=word>>>24,imm=word&4095;
      check(word!==undefined,'PC 超出程序');
      const mixed=op>=0x68&&op<=0x6b,int8=op===0x4e||op===0x4f,dot=op===0x36;
      // Cost is the number of feed slots initiated here, with one for
      // a single-cycle instruction. Units overlap and cannot be summed
      // as exclusive time. Masked vector stores may write fewer bytes.
      const feeds=mixed?4*imm:int8?imm/4:dot?1:op>=0x50?4:0;
      const line=k.map?.[pc]?.line||pc+1;
      const row={pc,line,op:G.codes.get(op)?.name||'?',text:k.records?.[pc]?.text||G.hex(word),
                 issued,blocked,waves,feeds:issued*feeds,slots:issued*Math.max(1,feeds)};
      code.push(row);
      if(!lines.has(line))lines.set(line,{line,issued:0,blocked:0,slots:0,feeds:0,pcs:[]});
      const l=lines.get(line);
      for(const key of ['issued','blocked','slots','feeds'])l[key]+=row[key];
      l.pcs.push(pc);
    }
    check(perWave.every((n,w)=>n===s.perWave[w]),'线程组发射次数');
    check(code.reduce((n,q)=>n+q.blocked,0)===all.blocked,'候选指令等待');
    check(code.reduce((n,q)=>n+q.feeds,0)===all.int8+all.floating,'乘加或浮点时隙');
    const hotspots=[...lines.values()].sort((a,b)=>b.slots-a.slots||b.blocked-a.blocked||a.line-b.line);
    return {cycles,width,windows,all,perWave,hotspots,code};
  }
  function csv(profile){
    return [['start',...fields],...profile.windows.map(row=>[row.start,...fields.map(f=>row[f])])]
      .map(row=>row.join(',')).join('\n')+'\n';
  }
  return {analyze,csv};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=FoxProfile;
