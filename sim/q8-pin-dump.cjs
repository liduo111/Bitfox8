// Mask unqualified values. The four-state replay checks every selected
// bit with case inequality, so an X cannot match a measured 0 or 1.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
module.exports=function(m,out,extra){
  const {p,all,fields}=m,bytes=all.byteLength;
  const every='cfg_error published uploading busy done received checksum error team pending barrier dot_issue vec_load vec_busy valid halted commit reg_we irq_take show scene_we fault elapsed pc cycles retired stalls redirects access io_ready io_reply accepted l1_hit l2_hit ready reading writing locked merged rmw returning'.split(' ');
  const care=new Uint32Array(all.length),frame=Buffer.alloc(2*bytes);
  function select(key,offset=0,bits=fields[key][1]){
    assert(fields[key][2]&&offset+bits<=fields[key][1]);
    let pos=fields[key][0]*32+offset;
    while(bits>0){
      const k=Math.min(bits,32-(pos&31));
      care[pos>>>5]|=(0xffffffff>>>(32-k))<<(pos&31);
      pos+=k;bits-=k;
    }
  }
  for(const key of every)select(key);
  const common=care.slice(),fd=fs.openSync(out+'.bin','w');
  let clocks=0,interrupts=0,dots=0,posts=0;
  function step(){
    m.step();clocks++;
    if(p.reset)care.fill(0);
    else{
      care.set(common);
      if(extra)extra(p,select);
      if(p.io_reply)select('io_value');
      for(let i=0;i<4;i++){
        const bit=1<<i;
        if(p.valid&bit)select('insn',i*32,32);
        if(p.reg_we&bit){select('reg_data',i*32,32);select('reg_dst',4*i,4)}
        if(p.scene_we&bit){select('scene_addr',8*i,8);select('scene_data',8*i,8)}
        if(p.access&bit){
          select('action',i*2,2);select('word_addr',i*16,16);select('mask',i*4,4);
          const type=(p.action>>>(2*i))&3;
          if(type)select('payload',i*32,32);
          if(type!==1&&(p.ready&bit))select('response',i*32,32);
        }
      }
      dots+=+(!!p.dot_issue);posts+=+(!!p.pending);interrupts+=+(!!p.irq_take);
    }
    // $fread packs the first byte at the high end.
    Buffer.from(care.buffer).copy(frame);Buffer.from(all.buffer,all.byteOffset,bytes).copy(frame,bytes);
    frame.subarray(0,bytes).reverse();frame.subarray(bytes).reverse();
    fs.writeSync(fd,frame);
  }
  function reset(){
    m.clear();p.reset=1;for(let i=0;i<4;i++)step();p.reset=0;
  }

  function finish(meta={}){
    fs.closeSync(fd);
    assert(interrupts&&posts&&dots);
    fs.writeFileSync(out+'.json',JSON.stringify({fields,width:bytes*8,clocks,...meta}));
    return {clocks,dots,interrupts,posts};
  }
  return {traced:{...m,step,reset},finish};
};
