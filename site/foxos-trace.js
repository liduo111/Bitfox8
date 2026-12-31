// Passive monitor. Reconstruct the integer files from public writeback
// pins, snapshot them at exceptions and compare at the returning IRET.
// The scheduler runs on the four processors. This observer never feeds it.
const FoxTrace=(()=>{
  const OS=typeof module==='undefined'?FoxOS:require('./foxos.js');
  const causes=['svc','timer','device','ipi'];
  function attach(program,cores,{audit=true,record=true,maxEvents=24000}={}){
    const s=program.symbols,events=[],mmio=[],spans=Array.from({length:7},()=>[]);
    const each=()=>({regs:new Uint32Array(16),tid:0,target:0,saved:Array(4).fill(null),
      last:null,dispatch:0,switches:0,restored:0,fresh:0,timers:0,ipi:0,devices:0,syscalls:0,
      kernel:1,sleep:0,work:0,userCommits:0,slotCycles:[0,0,0,0]});
    const harts=Array.from({length:cores},each);
    for(const h of harts)h.regs[13]=16384;
    const counts={gpu:0,npu:0,dma:0,both:0,gpuMAC:0,npuIssue:0,waitRows:0,posts:0,dualMAC:0,
      overlap:0,allRetire:0,allUser:0,allUserRetire:0,dotBoth:0,cpuDots:0,tripleMAC:0,sixMAC:0,
      dmaBoth:0,dmaUser:0};
    let cut=false,time=0;
    function requirePin(ok,msg,hart){
      if(!ok)throw Error('FoxOS · H'+hart+' @ '+time+' · '+msg);
    }
    function add(ev){if(!record)return;if(events.length<maxEvents)events.push(ev);else cut=true}
    function span(i,kind){
      if(!record||kind===null)return;
      const list=spans[i],prev=list.at(-1);
      if(prev&&prev[1]===time&&prev[2]===kind)prev[1]++;
      else if(list.length<maxEvents)list.push([time,time+1,kind]);
      else cut=true;
    }
    function snapshot(h,i,pc,svc){
      const tid=h.tid;
      const ev={at:time,hart:i,tid,pc,kind:svc===null?'irq':OS.services[svc],
        arg:h.regs[1],mask:h.regs[2]};
      h.last=ev;
      if(svc!==null)h.syscalls++;
      if(audit&&tid>=0){
        requirePin(!h.saved[tid],'double save',i);
        if(svc!==4)h.saved[tid]={regs:h.regs.slice(),pc:pc+(svc===null?0:4),svc};
      }
      add(ev);
    }
    function resume(h,i){
      const tid=h.target,saved=h.saved[tid],r=h.regs;
      requirePin(tid>=0&&tid<4,'invalid selected slot',i);
      if(audit){
        if(saved){
          for(let k=1;k<=15;k++){
            if(k===1&&saved.svc!==null&&saved.svc!==0)continue;
            requirePin(r[k]===saved.regs[k],'slot '+tid+' r'+k+' '+r[k]+' expected '+saved.regs[k],i);
          }
          h.restored++;
        }else{
          requirePin(tid!==0,'missing foreground image',i);
          for(let k=1;k<=15;k++)requirePin(r[k]===(k===13?11776+1536*tid:0),'new r'+k,i);
          h.fresh++;
        }
        h.expected=saved?saved.pc:s.OS_USER;
        h.saved[tid]=null;
        requirePin(r[13]>=10240+1536*tid&&r[13]<=11776+1536*tid,'stack left slice',i);
      }
      if(h.tid!==tid)h.switches++;
      h.dispatch++;
      h.tid=tid;
      add({at:time,hart:i,tid,kind:'resume',value:r[1],sp:r[13]});
    }
    function sample(p){
      time=p.elapsed;
      let active=0,retiring=0;
      for(let i=0;i<cores;i++){
        const bit=1<<i,h=harts[i],pc=p.pc[i],valid=p.valid&bit,retire=p.commit&bit;
        if(p.reg_we&bit)h.regs[(p.reg_dst>>>(4*i))&15]=p.reg_data[i];
        if(h.expected!==undefined&&valid){
          requirePin(pc===h.expected,'resume PC '+pc+' expected '+h.expected,i);
          h.expected=undefined;
        }
        if(p.halted&bit){span(i,'halt');continue}
        if(pc===s.K_IDLE&&valid&&!(p.irq_take&bit)){h.sleep++;span(i,'sleep')}
        else if(pc>=s.OS_USER&&valid&&!(p.irq_take&bit)){
          requirePin(h.tid>=0,'idle task executed user code',i);
          h.work++;h.slotCycles[h.tid]++;
          if(retire){h.userCommits++;retiring++}
          active++;span(i,h.tid);
        }else{h.kernel++;span(i,'kernel')}
        if(p.dot_issue&bit)counts.cpuDots++;
        if(p.irq_take&bit)snapshot(h,i,pc,null);
        if(!retire)continue;
        if((p.insn[i]>>>24)===OS.isa.ops.SVC)snapshot(h,i,pc,p.insn[i]&255);
        if(pc===s.K_DECODE){
          const cause=h.regs[3];
          if(cause){
            requirePin(h.last?.kind==='irq'&&cause<=3,'unmatched IRQ',i);
            h.last.kind=causes[cause];
            if(cause===1)h.timers++;else if(cause===2)h.devices++;else h.ipi++;
          }
        }
        if(pc===s.K_SWITCH){
          const ptr=h.regs[10];
          h.target=ptr?(ptr-8192)/128:-1;
          requirePin(Number.isInteger(h.target)&&h.target>=-1&&h.target<4,'bad task pointer',i);
          if(!ptr){h.tid=-1;add({at:time,hart:i,tid:-1,kind:'park'})}
        }
        if(pc===s.K_RESUME)resume(h,i);
      }
      if(p.device_write&&record){
        if(mmio.length<maxEvents)mmio.push([time,p.reg_offset,p.reg_value]);else cut=true;
      }
      const gpu=p.g7_busy,npu=p.npu_busy,dma=!!(p.m76_busy&4);
      if(gpu){counts.gpu++;span(4,'gpu')}
      if(npu){counts.npu++;span(5,'npu')}
      if(dma){counts.dma++;span(6,'dma')}
      if(gpu&&p.g7_mac)counts.gpuMAC++;
      if(npu&&p.npu_events[1]>>>31)counts.npuIssue++;
      if(p.rt_hold)counts.waitRows++;
      if(p.rt_notify){counts.posts++;add({at:time,hart:-1,tid:-1,kind:'publish',value:p.rt_published*64})}
      if(gpu&&npu){
        counts.both++;
        if(dma){counts.dmaBoth++;if(retiring)counts.dmaUser++}
        if(p.npu_events[1]>>>31&&p.g7_mac){
          counts.dualMAC++;
          if(p.dot_issue)counts.tripleMAC++;
          if(p.dot_issue===15)counts.sixMAC++;
        }
        if(active)counts.overlap++;
        if(p.commit===15)counts.allRetire++;
        if(active===4)counts.allUser++;
        if(retiring===4)counts.allUserRetire++;
        if(p.dot_issue)counts.dotBoth++;
      }
    }
    function finish(stats){
      const rows=harts.map(({regs,saved,expected,last,target,tid,...r},i)=>{
        if(audit&&!stats.error){
          requirePin(!saved.some(Boolean)&&expected===undefined,'lost context',i);
          requirePin(r.kernel+r.work+r.sleep===stats.rows[i].cycles,'accounting',i);
          requirePin(r.devices+r.timers+r.ipi===stats.rows[i].interrupts,'IRQ accounting',i);
        }
        return r;
      });
      return {events,mmio,spans,counts,rows,cut};
    }
    return {sample,finish};
  }
  return {attach};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=FoxTrace;
