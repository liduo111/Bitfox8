// Shared workload protocol. Outputs are read through the M76 host port.
// Software oracles only validate results. Ownership comes from stores on
// the four processor ports, never from the requested scheduling policy.
const Q8Runs=(()=>{
  const web=typeof module==='undefined';
  const F=web?Fox4:require('./fox4.js'),R=web?FabricRuns:require('./fabric-runs.js');
  const H=web?Q8Host:require('./q8-host.js'),{check}=H;
  const programs={matrix:'panels',digits:'classify',latency:'latency',fractal:'fractal',team:'team',signal:'signal'};
  function plan(count,cores){return count===1&&cores>1?'latency':'digits'}
  const profiles=['q8-0p','q8-1p','q8-2p','q8-3p','q8'];
  const targets=[...profiles.map((name,wide)=>({name,wide,physical:4,key:String(wide)})),
    ...[1,2,3].map(n=>({name:'q8-h'+n,wide:n,physical:n,key:'h'+n}))];
  function target(physical,wide){
    const q=targets.find(t=>t.physical===physical&&t.wide===wide);
    check(q,'unsupported processor configuration');
    return q;
  }
  function fractal(){
    return Int32Array.from({length:10240},(_,pos)=>{
      const cx=(pos%128)*104-9024,cy=(Math.floor(pos/128)-40)*112;
      let a=0,b=0,i=0;
      for(;i<48&&a*a+b*b<=67108864;i++){
        const x=Math.floor((a*a-b*b)/4096)+cx;
        b=Math.floor(a*b/2048)+cy;a=x;
      }
      return i;
    });
  }
  function signal(){
    const noise=R.pattern(1024,81),tri=t=>Math.abs((t&127)-64)-32;
    const samples=Int32Array.from(noise,(v,i)=>tri(i)*(i<512?36:22)+tri(i*6)*9+(v>>>24)-128);
    const input=Uint32Array.from({length:1028},(_,i)=>samples[(i-2)&1023]);
    const expected=new Int32Array(4096);
    let env=0,level=-1024,hold=0;
    for(let i=0;i<1024;i++){
      const at=k=>samples[(i+k)&1023];
      expected[i]=Math.floor(([1,4,6,4,1].reduce((s,w,k)=>s+w*at(k-2),8))/16);
      expected[1024+i]=Math.floor((at(2)-at(-2)+2*(at(1)-at(-1)))/4);
      const diff=Math.abs(at(0))-env;
      env+=Math.floor(diff/(diff>0?4:32));
      expected[2048+i]=env;
      if(hold)hold--;
      else if(at(0)>384&&level<0||at(0)<-384&&level>0){level=-level;hold=7}
      expected[3072+i]=level;
    }
    return {task:'signal',input,offset:8192,size:4096,macs:0,expected};
  }
  function fixture(task,opts={}){
    if(task==='signal')return signal();
    const {seed=13,model,test}=opts;
    const count=task==='latency'?1:opts.count??2000;
    const none=new Uint32Array();
    if(task==='matrix'){
      const bytes=R.inputs(seed);
      return {task,seed,input:new Uint32Array(bytes.buffer),offset:32768,size:16384,
        macs:128**3,expected:R.matrix(bytes)};
    }
    if(task==='digits'||task==='latency'){
      check(Number.isInteger(count)&&count>=1&&count<=2000,'digit count');
      const images=opts.images||(count<=10?model.examples.slice(0,count):
        Array.from({length:count},(_,i)=>test.subarray(i*64,i*64+64)));
      check(images.length===count,'digit packet');
      const input=R.batchInput(model,images),refs=images.map(x=>R.infer(model,x));
      const expected=Int32Array.from(refs.flatMap(x=>[...x.scores,x.prediction,+(x.prediction!==10)]));
      const hidden=Uint8Array.from(refs.flatMap(x=>x.hidden));
      return {task,count,input,offset:131072,size:count*12,hidden,expected,
        macs:1776*refs.filter(x=>x.prediction!==10).length,standard:count===2000&&!opts.images};
    }
    if(task==='fractal')return {task,input:none,offset:0,size:10240,expected:fractal(),macs:0};
    if(task==='team')return {task,input:none,offset:0,size:64,macs:0};
    throw Error('Unknown Q8 program');
  }
  function verify(f,raw,hidden,cores,clocks){
    if(f.task==='team'){
      const sum=10416;
      check(raw[0]===sum&&raw[1]===31,'sum of squares');
      const owners=Array(cores).fill(0),tickets=new Set();
      for(let i=0;i<31;i++){
        const word=raw[32+i],id=word>>>16;
        check(id<cores&&(word&65535)<31,'owner or ticket');
        tickets.add(word&65535);owners[id]+=(i+1)**2;
      }
      check(tickets.size===31,'duplicate ticket');
      for(let i=0;i<cores;i++)check(raw[4+4*i]===owners[i]&&raw[20+i]===sum,'worker subtotal');
      return;
    }
    for(let i=0;i<raw.length;i++){
      if(f.hidden&&i%12===11){
        check(f.expected[i]?raw[i]>0&&raw[i]<clocks:raw[i]===0,'stamp '+i);
      }else check(raw[i]===f.expected[i],f.task+'['+i+'] '+raw[i]+' / '+f.expected[i]);
    }
    if(f.hidden)for(let i=0;i<hidden.length;i++)
      check(hidden[i]===f.hidden[i],'activation '+i+' '+hidden[i]+' / '+f.hidden[i]);
  }
  function execute(source,f,program,cores,opts={}){
    const machine=source.run?source:H.attach(source);
    const build=typeof program==='string'?F.compile(program):program;
    const owners=new Uint8Array(f.size),ticks=new Uint32Array(f.size);
    const hidden=new Uint8Array(f.hidden?.length||0);
    const split=f.task==='latency',hiddenOwners=new Uint8Array(hidden.length/4);
    const hiddenTicks=new Uint32Array(hiddenOwners.length),localTicks=new Uint32Array(24);
    const local=new Uint32Array(24),captured=new Uint8Array(4);
    const workers=Array(cores).fill(0);
    let records=0;
    function sample(p){
      if(opts.observe)opts.observe(p);
      if(f.hidden&&!split)for(let i=0;i<cores;i++){
        const w=p.insn[i],offset=w&65535;
        // The program packs hidden[6] at private byte 0. Identify ordinary
        // SW rD,zero,offset retirement; no private-memory debug backdoor.
        if((p.commit>>i&1)&&(w&0xff0f0000)===0x47000000&&offset<24){
          local[i*6+(offset>>>2)]=p.payload[i];localTicks[i*6+(offset>>>2)]=p.elapsed;
          captured[i]|=1<<(offset>>>2);
        }
      }
      if(!p.accepted)return;
      for(let i=0;i<cores;i++)if((p.accepted>>i&1)&&(p.action>>>(2*i)&3)===1){
        const at=(p.word_addr[i>>1]>>>(16*(i&1))&65535)-(f.offset>>>2);
        if(split&&at>=16&&at<22){
          check(!hiddenOwners[at-16],'duplicate hidden group');
          hiddenOwners[at-16]=i+1;hiddenTicks[at-16]=p.elapsed;
          for(let j=0;j<4;j++)hidden[(at-16)*4+j]=p.payload[i]>>>(8*j);
        }
        if(at<0||at>=f.size)continue;
        if(f.task!=='team')check(!owners[at],'duplicate result '+at);
        owners[at]=i+1;ticks[at]=p.elapsed;
        if(split){
          if(at===11)records++;
          if(at>=10)continue;
        }else if(f.hidden){
          if(at%12!==11)continue;
          check(captured[i]===63,'incomplete hidden vector');
          captured[i]=0;
          const image=(at/12)|0;
          for(let j=0;j<6;j++){
            hiddenOwners[image*6+j]=i+1;hiddenTicks[image*6+j]=localTicks[i*6+j];
          }
          for(let j=0;j<24;j++)hidden[image*24+j]=local[6*i+(j>>2)]>>>(8*(j&3));
          records++;
        }else if(f.task==='team'&&(at<32||at>=63))continue;
        workers[i]++;
      }
    }
    machine.reset();
    const code=machine.load(build),input=machine.upload(0,f.input);
    const r=machine.run(cores,{limit:16000000,...opts,sample});
    const {words,ticks:output}=machine.read(f.offset,f.size),raw=new Int32Array(words.buffer);
    check(!r.error&&(!f.hidden||records===f.count),'output records');
    if(split){
      check(hiddenOwners.every(v=>v>0),'missing hidden group');
      const dump=machine.read(131136,8).words;
      check(new Uint8Array(dump.buffer).slice(0,24).every((v,i)=>v===hidden[i]),'shared activation readback');
    }
    if(f.task!=='team')check(owners.every(v=>v>0),'missing result');
    verify(f,raw,hidden,cores,r.clocks);
    let correct=null;
    if(f.standard){
      correct=0;
      for(let i=0;i<2000;i++)correct+=+(raw[12*i+10]===Math.floor(i/200));
      check(correct===1984,'digit accuracy');
    }
    const {clocks,launch,drain,frames,...rest}=r;
    const total=code+launch+input+clocks+drain+output;
    const stats={task:f.task,clocks,code,launch,input,drain,output,total,workers,correct,macs:f.macs,...rest};
    return {stats,raw,hidden,hiddenOwners,hiddenTicks,owners,ticks,frames};
  }
  return {execute,fixture,profiles,programs,verify,plan,targets,target};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Q8Runs;
