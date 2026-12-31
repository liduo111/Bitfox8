// Transaction scoreboard for the flattened M76 netlist. The reference
// is ONE linear byte array. It neither permutes storage nor predicts
// arbitration. Every granted operation must be consistent with a serial
// history and the declared response latency, including during contention.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const model=require('../site/m76-pins.js').open(fs.readFileSync(process.argv[2]||'generated/bf_m76_grid.wasm'));
const {p,step,clear,all,fields}=model;
const stress=process.argv.includes('--stress'),vectors=process.argv.includes('--vectors');
const flat=process.argv.includes('--linear'),cache=process.argv.includes('--no-cache')?0:process.argv.includes('--l1')?1:2;
const mem=new Uint32Array(65536),bytes=new Uint8Array(mem.buffer);
let seed=0x1076feba,clock=0;
function rand(){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return seed>>>0}
const columns=[1,2,4,3,2,5,3,4,2,5,1,7,2,4];
const decode=new Uint8Array(16384);
for(let i=1;i<decode.length;i++)
  decode[i]=decode[i&(i-1)]^columns[31-Math.clz32(i&-i)];
function bank(line){return flat?line&7:decode[line]}
if(!flat)for(let j=0;j<12;j++)assert.equal(new Set(Array.from({length:8},(_,i)=>bank(i<<j))).size,8);
function put(a,n,b,v){
  const i=n*b>>5,s=n*b&31,mask=(1<<b)-1;
  a[i]=a[i]&~(mask<<s)|(v&mask)<<s;
  if(s+b>32)a[i+1]=a[i+1]&~(mask>>>(32-s))|(v&mask)>>>(32-s);
}
function get(a,n,b){
  const i=n*b>>5,s=n*b&31;
  return ((a[i]>>>s)|(s+b>32?a[i+1]<<(32-s):0))&((1<<b)-1);
}
// An optional four-state, pre-edge replay. Only architecturally
// qualified data pins participate in comparisons of uninitialized RAM.
const file=vectors?fs.openSync('generated/m76-grid.bin','w'):null;
const care=new Uint32Array(all.length);
const frame=Buffer.alloc(all.byteLength*2);
const dynamic=['c_dout','c_lines','p_value','v_value','t_value'];
for(const [key,[off,bits,out]] of Object.entries(fields))if(out&&!dynamic.includes(key))
  for(let j=0;j<bits;j+=32)care[off+j/32]=bits-j>=32?0xffffffff:2**(bits-j)-1;
let samples=0;
function save(){
  if(!vectors||clock>3730)return;
  for(let j=0;j<all.length;j++){
    frame.writeUInt32BE(care[j],(all.length-1-j)*4);
    frame.writeUInt32BE(all[j],(2*all.length-1-j)*4);
  }
  fs.writeSync(file,frame);samples++;
}
let owed=[],rvalid=0,cvalid=0,lock=0,peak=0;
let reads=0,writes=0,atomics=0,fast=0,shared=0,multicast=0,dual=0;
function fail(why){throw Error('clock '+clock+' · '+why)}
function tick(){
  step();clock++;
  if(vectors&&clock<=3730)for(const key of dynamic){
    const [n,b]=fields[key];care.fill(0,n,n+b/32);
  }
  function compare(key,i,v){
    if(p[key][i]!==v)fail(key+'['+i+'] got '+p[key][i]+' expected '+v);
    care[fields[key][0]+i]=0xffffffff;
  }
  if(p.p_reply!==rvalid||p.c_reply!==cvalid||p.locked!==lock)fail('late or lost response');
  if(p.reading&p.writing)dual++;
  if(p.merged)multicast++;
  if((p.c_accept&cvalid)||(p.c_ready&~p.c_valid)||(p.c_accept&~p.c_valid)||
     (p.l1_hit&p.l2_hit)||((p.l1_hit|p.l2_hit)&~p.c_accept))fail('scalar protocol');
  for(const [key,i,v] of owed)compare(key,i,v);
  owed=[];rvalid=p.p_rgrant;cvalid=0;lock=p.rmw;
  const rlines=[],wlines=[],actions=[];
  let rm=0,wm=0,am=0;
  function read(key,i,word,op,arg){
    const line=word>>2,b=bank(line);
    if(rm>>b&1){
      if(rlines[b]!==line||op||(am>>b&1))fail('bad multicast');
    }
    rm|=1<<b;rlines[b]=line;
    if(op){
      if(op<2)fail('invalid command');
      am|=1<<b;atomics++;
      actions.push([word,op===2?arg+mem[word]:arg]);
    }
    reads++;
    if(key==='c_dout')owed.push([key,i,mem[word]]);
    else for(let j=0;j<4;j++)owed.push([key,4*i+j,mem[4*line+j]]);
  }
  function write(line,be,data,k,scalar=false){
    const b=bank(line);
    if(wm>>b&1)fail('two writers');
    wm|=1<<b;wlines[b]=line;writes++;
    for(let j=0;j<16;j++)if(be>>j&1)
      bytes[line*16+j]=data[k+(scalar?0:j>>2)]>>(8*(j&3));
  }
  for(let i=0;i<4;i++){
    const bit=1<<i,op=p.c_op>>(2*i)&3,w=get(p.c_word,i,16);
    if(p.c_accept&bit){
      if(op!==1){
        if(op===0)for(let j=0;j<4;j++){
          const ref=mem[(w&~3)+j];
          if(p.l1_hit&bit)compare('c_lines',4*i+j,ref);
          else owed.push(['c_lines',4*i+j,ref]);
        }
        if(p.l1_hit&bit){
          if(op||!cache)fail('illegal L1');
          fast++;compare('c_dout',i,mem[w]);
        }else{
          cvalid|=bit;
          if(p.l2_hit&bit){
            if(op||cache<2)fail('illegal L2');
            shared++;owed.push(['c_dout',i,mem[w]]);
          }else read('c_dout',i,w,op,p.c_din[i]);
        }
      }
    }
    if(Boolean(p.c_ready&bit)!==Boolean((p.c_reply&bit)||(p.l1_hit&bit)||(op===1&&(p.c_accept&bit))))
      fail('wrong scalar ready');
  }
  for(const key of ['p','v','t'])for(const dir of ['r','w']){
    if(p[key+'_'+dir+'grant']&~p[key+'_'+dir+(dir==='r'?'d':'r')])fail('grant without request');
  }
  for(let i=0;i<6;i++)if(p.p_rgrant>>i&1)
    read('p_value',i,get(p.p_word,i,16),p.p_op>>(2*i)&3,p.p_arg[i]);
  for(let i=0;i<8;i++){
    if(p.v_rgrant>>i&1)read('v_value',i,((p.v_ra>>(i<4?0:12)&4095)*4+(i&3))*4,0);
    if(p.t_rgrant>>i&1)read('t_value',i,(p.t_ra*8+i)*4,0);
  }
  for(const [w,v] of actions)mem[w]=v;
  for(let i=0;i<4;i++)if((p.c_accept>>i&1)&&(p.c_op>>(2*i)&3)===1){
    const w=get(p.c_word,i,16);
    write(w>>2,(p.c_be>>(4*i)&15)<<(4*(w&3)),p.c_din,i,true);
  }
  for(let i=0;i<6;i++)if(p.p_wgrant>>i&1)
    write(get(p.p_line,i,14),get(p.p_be,i,16),p.p_data,4*i);
  for(let i=0;i<8;i++){
    if(p.v_wgrant>>i&1)write((p.v_wa>>(i<4?0:12)&4095)*4+(i&3),get(p.v_be,i,16),p.v_data,4*i);
    if(p.t_wgrant>>i&1)write(p.t_wa*8+i,get(p.t_be,i,16),p.t_data,4*i);
  }
  if(rm!==p.reading||wm!==p.writing||am!==p.rmw||(p.locked&wm))fail('physical slots');
  for(let b=0;b<8;b++)if(rm&wm&1<<b&&rlines[b]===wlines[b])fail('primitive collision');
  save();
}
function idle(){clear();tick();tick()}
function reset(){
  clear();p.reset=1;step();step();clock+=2;
  for(const key of dynamic){const [i,b]=fields[key];care.fill(0,i,i+b/32)}
  save();p.reset=0;
  owed=[];cvalid=0;rvalid=0;lock=0;
}
function fill(){
  clear();p.t_be.fill(0xffffffff);p.t_wr=255;
  for(let i=0;i<2048;i++){
    p.t_wa=i;for(let k=0;k<32;k++)p.t_data[k]=rand();
    tick();assert.equal(p.t_wgrant,255);
  }
  idle();
}
function scan(){
  clear();p.t_rd=255;
  for(let i=0;i<2048;i++){p.t_ra=i;tick();assert.equal(p.t_rgrant,255)}
  idle();
}
function demand(word,op=0,mask=1){
  clear();p.c_valid=mask;p.c_op=op*85;p.c_be=65535;
  for(let i=0;i<4;i++){put(p.c_word,i,16,word);p.c_din[i]=1}
  let level=0;
  for(let i=0;i<60;i++){
    tick();
    if(p.l1_hit)level=1;else if(p.l2_hit)level=2;
    p.c_valid&=~p.c_ready;
    if(!p.c_valid)return level;
  }
  fail('deadlocked scalar');
}
// At each source hold denied requests until acceptance. For the scalar
// contract keep even accepted loads stable until their reply.
function hammer(n,mode){
  clear();
  const age=new Uint16Array(22);
  function hot(){return mode===0?rand()&16383:mode===1?rand()&31:mode===2?31:rand()&3?2032+(rand()&31):rand()&16383}
  function count(i,denied){
    if(denied){
      peak=Math.max(peak,++age[i]);
      if(age[i]>160)fail('liveness violation port '+i);
    }else age[i]=0;
  }
  for(let cycle=0;cycle<n+320;cycle++){
    if(cycle<n){
      for(let i=0;i<4;i++)if(!(p.c_valid>>i&1)){
        p.c_valid|=1<<i;
        const op=mode===2?2:rand()&3?0:1+rand()%3;
        p.c_op=p.c_op&~(3<<2*i)|op<<2*i;
        p.c_be=p.c_be&~(15<<4*i)|(rand()&15)<<4*i;
        p.c_din[i]=rand();put(p.c_word,i,16,4*hot()+(rand()&3));
      }
      for(let i=0;i<6;i++){
        if(!(p.p_rd>>i&1)){
          p.p_rd|=1<<i;put(p.p_word,i,16,4*hot()+(rand()&3));
          p.p_op=p.p_op&~(3<<2*i)|(mode===2?2:rand()&3?0:2+(rand()&1))<<2*i;
          p.p_arg[i]=rand();
        }
        if(!(p.p_wr>>i&1)){
          p.p_wr|=1<<i;put(p.p_line,i,14,hot());put(p.p_be,i,16,rand());
          for(let j=0;j<4;j++)p.p_data[i*4+j]=rand();
        }
      }
      for(let i=0;i<2;i++){
        if(!(p.v_rd>>4*i&15)){
          p.v_rd|=(mode===2?15:1+rand()%15)<<4*i;
          p.v_ra=p.v_ra&~(4095<<(12*i))|(hot()>>2)<<12*i;
        }
        if(!(p.v_wr>>4*i&15)){
          p.v_wr|=(mode===2?15:1+rand()%15)<<4*i;
          p.v_wa=p.v_wa&~(4095<<(12*i))|(hot()>>2)<<12*i;
          for(let j=0;j<2;j++)p.v_be[2*i+j]=rand();
          for(let j=0;j<16;j++)p.v_data[16*i+j]=rand();
        }
      }
      if(!p.t_rd){p.t_rd=mode===2?255:1+rand()%255;p.t_ra=hot()>>3}
      if(!p.t_wr){
        p.t_wr=mode===2?255:1+rand()%255;p.t_wa=hot()>>3;
        for(let j=0;j<4;j++)p.t_be[j]=rand();
        for(let j=0;j<32;j++)p.t_data[j]=rand();
      }
    }
    tick();
    p.c_valid&=~p.c_ready;p.p_rd&=~p.p_rgrant;p.p_wr&=~p.p_wgrant;
    p.v_rd&=~p.v_rgrant;p.v_wr&=~p.v_wgrant;
    p.t_rd&=~p.t_rgrant;p.t_wr&=~p.t_wgrant;
    for(let i=0;i<4;i++)count(i,p.c_valid>>i&1);
    for(let i=0;i<6;i++){count(4+i,p.p_rd>>i&1);count(10+i,p.p_wr>>i&1)}
    for(let i=0;i<2;i++){count(16+i,p.v_rd>>4*i&15);count(18+i,p.v_wr>>4*i&15)}
    count(20,p.t_rd);count(21,p.t_wr);
    if(cycle>=n&&!(p.c_valid|p.p_rd|p.p_wr|p.v_rd|p.v_wr|p.t_rd|p.t_wr))break;
  }
  idle();
}

reset();fill();
// Distinct subwords share a cached line. A peer's first read gets L2.
// Partial stores and atomic updates must evict all four private copies.
assert.equal(demand(0),0);assert.equal(demand(1),cache?1:0);
assert.equal(demand(2,0,14),cache===2?2:0);
assert.equal(demand(3,0,15),cache?1:0);
demand(0,2,15);assert.equal(demand(1,0,15),0);
demand(2,3,2);assert.equal(demand(1,0,15),0);
clear();p.v_wr=1;p.v_be[0]=8;p.v_data[0]=0xf1f1f1f1;tick();
assert.equal(demand(0,0,15),0);
clear();p.p_wr=1;p.p_be[0]=2;p.p_data[0]=0xa3a3;tick();
assert.equal(demand(0,0,15),0);
// Coincident fill and a conflicting partial store. Test a second
// invalidation from an unrelated atomic accepted on that same bank.
clear();p.c_valid=1;put(p.c_word,0,16,32);tick();
p.p_wr=1;put(p.p_line,0,14,8);p.p_be[0]=0xffff;p.p_data.fill(0xbede1234);
p.p_rd=2;p.p_op=8;put(p.p_word,1,16,4*bank(8));p.p_arg[1]=123;tick();
assert(p.c_ready&&p.p_wgrant&&p.p_rgrant);idle();assert.equal(demand(32),0);
// The critical window is a shared hit AND an independent same-line
// update before the one-cycle fill installs the old value in L1.
if(cache===2)for(const op of [1,2,3]){
  reset();demand(80);
  clear();p.c_valid=8;put(p.c_word,3,16,80);
  if(op===1){
    p.p_wr=4;put(p.p_line,2,14,20);put(p.p_be,2,16,15);p.p_data[8]=rand();
  }else{
    p.p_rd=4;put(p.p_word,2,16,80);p.p_op=op<<4;p.p_arg[2]=rand();
  }
  tick();assert.equal(p.l2_hit,8);assert.equal(p.p_wgrant|p.p_rgrant,4);
  p.p_wr=p.p_rd=0;tick();idle();
  assert.equal(demand(80,0,8),0);
}
// Broadcast across every class. Each physical line is fetched once.
clear();p.c_valid=15;p.p_rd=63;p.t_rd=1;p.v_rd=17;tick();
assert.equal(p.reading,1);assert.equal(p.p_rgrant,63);assert.equal(p.v_rgrant,17);
assert.equal(p.merged,1);p.p_rd=p.t_rd=p.v_rd=0;tick();idle();
// Four independent scalar requesters contend on one counter.
clear();p.t_wr=1;p.t_be[0]=15;tick();
for(let i=0;i<48;i++)demand(0,2,15);
assert.equal(mem[0],192);
for(const mode of [2,1,3,0])hammer(stress?32000:2400,mode);
scan();reset();scan();
clear();p.t_wr=1;p.t_be[0]=15;tick();
for(let i=0;i<1024;i++)demand(0,2,15);
assert.equal(mem[0],4096);assert.equal(demand(0),0);

assert(multicast>0&&atomics>=4096&&dual>500&&(!cache||fast>50)&&(cache<2||shared>5));
if(vectors){fs.closeSync(file);console.log('4-state replay frames',samples)}
console.log('PASS M76 flat byte history',JSON.stringify({cache,flat,clock,reads,writes,atomics,fast,shared,multicast,dual,peak}));
