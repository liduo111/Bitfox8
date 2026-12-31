// Pin driver shared by Node and the browser worker. No access to internal
// SRAM, register arrays or simulator counters. step() samples before edge.
const Q8Host=(()=>{
  const web=typeof module==='undefined';
  const B=(web?B32:require('./b32.js')).quad;
  const Pins=web?M76Pins:require('./m76-pins.js');
  function check(ok,why){if(!ok)throw Error('Q8 · '+why)}
  function attach(source){
    // Tests can wrap the same public pins to record every input and
    // qualified pre-edge result, including boot and readback.
    const model=source?.fields?source:Pins.open(source),{p,reset}=model;
    let clock=0;
    function step(){clock++;model.step()}
    function command(op,data,expect=false){
      p.cfg_valid=1;p.cfg_op=op;p.cfg_data=data;step();p.cfg_valid=0;
      check(!!p.cfg_error===expect,'configuration '+op+(expect?' accepted':' rejected'));
    }
    function load(program){
      const q=B.image(program);
      command(1,q.header);
      for(const word of q.words)command(2,word);
      command(3,0xb1660000|q.crc);
      return 2+q.words.length;
    }
    function transfer(offset,words,write){
      check(Number.isInteger(offset)&&offset>=0&&!(offset&15)&&offset+words.byteLength<=262144&&
            words.BYTES_PER_ELEMENT===4&&!(words.length%4),'16-byte host transfer');
      const count=words.length/4;
      let sent=0,replies=0,ticks=0;
      p.io_write=+write;p.io_be=65535;
      while(write?sent<count:replies<count){
        check(ticks++<64*count+16,'host port timeout');
        p.io_valid=+(sent<count);
        if(sent<count){
          p.io_line=(offset>>>4)+sent;
          if(write)p.io_data.set(words.subarray(sent*4,sent*4+4));
        }
        step();
        if(p.io_valid&&p.io_ready)sent++;
        if(!write&&p.io_reply){
          check(replies<sent,'unexpected read response');words.set(p.io_value,replies++*4);
        }
      }
      p.io_valid=0;p.io_write=0;
      return ticks;
    }
    function upload(offset,words){return transfer(offset,words,true)}
    function read(offset,count){
      const words=new Uint32Array(count);
      const ticks=transfer(offset,words,false);
      return {words,ticks};
    }
    function begin(cores,keys=0){
      check(Number.isInteger(cores)&&cores>=1&&cores<=4,'1–4 processors required');
      p.keys=keys;command(4,cores);
      let clocks=1;
      do{step();check(++clocks<=1030,'start timeout')}while(!p.valid&&!p.done);
      check(p.valid===(1<<cores)-1&&p.elapsed===1&&p.busy,'team did not start together');
      // First fetch belongs to execution. The current pre-edge sample is
      // the first execute cycle and must be counted exactly once.
      return clocks-2;
    }
    function run(cores,options={}){
      const {limit=5000000,keys=0,trace=0,from=0,profile=true,sample,progress}=options;
      const start=clock,launch=begin(cores,keys),team=(1<<cores)-1;
      const rows=Array.from({length:cores},()=>({dots:0,loads:0,reads:0,writes:0,atomics:0,
        l1:0,l2:0,memoryWait:0,barrierWait:0,barriers:0,events:0,interrupts:0}));
      const frames=[],parallel=Array(5).fill(0);
      const pop=[0,1,1,2,1,2,2,3,1,2,2,3,2,3,3,4];
      const stride=options.stride||1;
      let n=0;
      while(!p.done){
        if(++n>limit){command(6,0);throw Error('Q8 · 超出执行预算 '+limit+'，检查屏障、等待和循环')}
        if(!p.fault&&p.halted!==team){
          if(sample)sample(p);
          if(profile){
            const commits=p.commit,arrived=p.barrier,dots=p.dot_issue,loads=p.vec_load;
            const accept=p.accepted,req=p.access,ok=p.ready,irq=p.irq_take;
            parallel[pop[commits]]++;
            for(let i=0;i<cores;i++){
              const bit=1<<i,r=rows[i];
              if(dots&bit)r.dots++;
              if(loads&bit)r.loads++;
              if(irq&bit)r.interrupts++;
              if(arrived&bit){if(commits&bit)r.barriers++;else r.barrierWait++}
              if(req&bit){
                if(!(ok&bit))r.memoryWait++;
                if(accept&bit){
                  const op=(p.action>>>(2*i))&3;
                  if(!op){r.reads++;if(p.l1_hit&bit)r.l1++;if(p.l2_hit&bit)r.l2++}
                  else if(op===1)r.writes++;else r.atomics++;
                }
              }
              if((commits&bit)&&(p.insn[i]>>>24)===B.ops.WAIT)r.events++;
            }
          }
          if(frames.length<trace&&p.elapsed>=from&&!((p.elapsed-from)%stride)){
            frames.push({t:p.elapsed,pc:Array.from(p.pc),words:Array.from(p.insn),valid:p.valid,
              commit:p.commit,halted:p.halted,dot:p.dot_issue,load:p.vec_load,bar:p.barrier,
              irq:p.irq_take,pending:p.pending,req:p.access,op:p.action,ready:p.ready,
              addr:Array.from({length:4},(_,i)=>(p.word_addr[i>>1]>>>(16*(i&1))&65535)*4),
              l1:p.l1_hit,l2:p.l2_hit,rd:p.reading,wr:p.writing});
          }
        }
        if(progress&&!(n&16383))progress(n);
        step();
      }
      if(!options.allowError)check(!p.error&&!p.fault&&p.halted===team,
        'team '+p.error+' / fault 0x'+p.fault.toString(16)+' / PC '+Array.from(p.pc).join(', '));
      const clocks=p.elapsed;
      for(let i=0;i<cores;i++){
        const r=rows[i];
        Object.assign(r,{cycles:p.cycles[i],retired:p.retired[i],stalls:p.stalls[i],
          redirects:p.redirects[i],pc:p.pc[i],fault:(p.fault>>>(4*i))&15});
      }
      if(!p.error){
        check(clocks===Math.max(...rows.map(r=>r.cycles)),'wall clock mismatch');
        check(rows.every(r=>r.retired+r.stalls<r.cycles),'retirement accounting');
        if(profile){parallel[0]++;check(parallel.reduce((a,b)=>a+b)===clocks,'activity accounting')}
      }
      const drain=clock-start-launch-clocks;
      if(!p.error)check(drain===2,'finish and status clocks');
      return {cores,launch,clocks,drain,error:p.error,fault:p.fault,rows,parallel,frames};
    }
    return {...model,step,reset,command,load,upload,read,begin,run};
  }
  return {attach,check};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Q8Host;
