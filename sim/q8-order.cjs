// Independently serialize contending harts from the public accept pins.
// Reads observe the state before same-edge writes. ADD and SWAP take
// effect at read acceptance even though their reply arrives later.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const F=require('../site/fox4.js'),B=F.isa,H=require('../site/q8-host.js'),R=require('../site/q8-runs.js');
const stress=process.argv.includes('--stress');
const count=stress?448:80,passes=stress?8:1;
function stream(seed){
  let v=seed;
  function rnd(){v^=v<<13;v^=v>>>17;v^=v<<5;return v>>>0}
  const ram=Uint32Array.from({length:2048},rnd);
  const code=['CSRR r12,HART','LI r11,0x20000000'];
  for(let i=0;i<4;i++)code.push('LI r1,'+i,'BEQ r1,r12,h'+i);
  const plan=[];
  for(let i=0;i<4;i++){
    const seq=plan[i]=[];
    code.push('h'+i+': LI r4,0');
    for(let k=0;k<count;k++){
      if(!(k%16))code.push('BAR '+(k/16));
      const op=k%16<2?0:k%16===2?2:rnd()%4;
      // Force popular words, false sharing within a line, conflict misses
      // and distant lines mapped to the same bank.
      const word=k%16<3?0:rnd()&[0,3,7,31,0x7fc,1023][rnd()%6];
      const data=rnd(),size=op===1?1<<(rnd()%3):4;
      const lane=rnd()&(4-size),offset=4*word;
      const mask=((1<<size)-1)<<lane;
      seq.push({op,word,data,mask,lane});
      if(op===0)code.push('LW r5,r11,'+offset);
      else{
        code.push('LI r3,'+data);
        if(op===1)code.push(({1:'SB',2:'SH',4:'SW'})[size]+' r3,r11,'+(offset+lane));
        else code.push('LI r2,'+offset,(op===2?'QADD':'QSWAP')+' r5,r2,r3');
      }
      if(op!==1)code.push('XOR r4,r4,r5');
    }
    code.push('BAR 1000','SHLI r12,r12,2','QSW r4,r12,8192','HLT');
  }
  return {plan,ram,program:B.assemble(code.join('\n'))};
}
function check(d,seed){
  const {plan,ram,program}=stream(seed);
  const cursor=[0,0,0,0],waiting=[],hashes=new Uint32Array(4);
  const stats=[0,0,0,0];
  let l1=0,merged=0,reads=0;
  function sample(p){
    const changes=new Map(),lines=new Set();
    for(let i=0;i<4;i++){
      const bit=1<<i;
      if(!(p.access&bit)){
        assert.equal(waiting[i],undefined);
        continue;
      }
      const op=(p.action>>>(2*i))&3,word=(p.word_addr[i>>1]>>>(16*(i&1)))&65535;
      if(word>=2048){
        assert.equal(op,1);assert.equal(word,2048+i);
        assert.equal(p.payload[i],hashes[i]);continue;
      }
      if(p.accepted&bit){
        assert.equal(waiting[i],undefined);
        const intent=plan[i][cursor[i]++];
        assert.equal(intent.op,op);assert.equal(intent.word,word);
        stats[op]++;
        const val=ram[word];
        if(op!==1){waiting[i]=val;hashes[i]^=val;reads++}
        if(op!==0){
          assert(!changes.has(word),'two writers at one serialization point');
          let result=intent.data;
          if(op===1){
            const mask=(p.mask>>>(4*i))&15;
            assert.equal(mask,intent.mask);
            result=val;
            for(let j=0;j<4;j++)if(mask&(1<<j)){
              const byte=intent.data>>>(8*(j-intent.lane))&255;
              assert.equal(p.payload[i]>>>(8*j)&255,byte);
              result=result&~(255<<(8*j))|byte<<(8*j);
            }
          }else{
            assert.equal(p.payload[i],intent.data);
            if(op===2)result+=val;
          }
          changes.set(word,result);
        }
        if(p.l1_hit&bit)l1++;
        // These four requests share a scalar front end per bank. The bank's
        // merged pin counts multicast across *different* front ends.
        else if(op===0){
          if(lines.has(word>>>2))merged++;
          lines.add(word>>>2);
        }
      }
      if((p.ready&bit)&&op!==1){
        assert.equal(p.response[i],waiting[i],'reply h'+i+' clock '+p.elapsed);
        waiting[i]=undefined;
      }
    }
    for(const [word,value] of changes)ram[word]=value;
  }
  d.reset();d.load(program);d.upload(0,ram);
  const r=d.run(4,{sample,limit:50000});
  assert.deepEqual(cursor,[count,count,count,count]);
  assert.deepEqual(d.read(0,2048).words,ram);
  assert.deepEqual(d.read(8192,4).words,hashes);
  assert(r.rows.every(x=>x.barriers===count/16+1));
  assert(stats.every(n=>n>10)&&merged&&l1,JSON.stringify({stats,l1,merged}));
  return reads;
}
// A Fox critical section guards non-atomic loads and stores on two
// different cache lines. Check the entire ticket log, including tails.
function mutex(d,cores){
  const n=stress?61:11;
  const src=`use threads;
    void main(){
      single {shared_set(0,0); shared_set(128,0); shared_set(256,0);}
      for(u32 k=0;k<${n};k++){
        while(atomic_swap(0,1)){}
        u32 old=shared_get(128);
        shared_set(128,old+1);
        shared_set(256,shared_get(256)+old);
        fence();
        shared_set(0,0);
        shared_set(512+(thread_id()*${n}+k)*4,old);
      }
      barrier();
    }`;
  d.reset();d.load(F.compile(src));d.run(cores,{limit:250000});
  const total=n*cores;
  const words=d.read(0,128+Math.ceil(total/4)*4).words;
  assert.equal(words[0],0);assert.equal(words[32],total);assert.equal(words[64],total*(total-1)/2);
  assert.deepEqual(Array.from(words.slice(128,128+total).sort()),Array.from({length:total},(_,i)=>i));
}
for(const name of R.profiles){
  const d=H.attach(fs.readFileSync('generated/'+name+'.wasm'));
  let replies=0;
  for(let pass=1;pass<=passes;pass++)replies+=check(d,0x51eb*pass+9);
  for(let cores=1;cores<=4;cores++)mutex(d,cores);
  console.log('PASS',name,count*passes*4,'ordered accesses,',replies,'replies, 1..4 worker critical sections');
}
