// One row per element of C. Watch actual stores between the two reads
// of CYCLES. Reading the ring every 64 retirements does not change B32 time.
const {assert,B}=require('./fox2-helper.cjs');
function capture(d,{addr=0,rc=2}={}){
  const stores=[],values=new Array(1024),times=new Array(1024);
  let s=d.status(),begin,end;
  const limit=s.cycles+4194304;
  do{
    const prev=s.retired;
    s=d.run({budget:64});
    const count=s.retired-prev;
    assert(count>0&&count<=64);
    for(const {cycle,word,address,value,dest} of d.trace(count)){
      const op=B.names[word>>>24];
      if(op==='CSRR'&&(word&0xfffff)===0){
        if(begin===undefined)begin=cycle;
        else {assert.equal(end,undefined);end=cycle}
      }
      if(dest!==17||address<addr||address>=addr+4096)continue;
      assert.equal(op,'SW');assert.equal(address%4,0);
      assert(begin!==undefined&&end===undefined);
      const index=(address-addr)>>>2;
      assert.equal(values[index],undefined);
      values[index]=value|0;
      times[index]=cycle-begin;
      stores.push({at:times[index],index,value:value|0});
    }
  }while(s.rc===3&&s.cycles<=limit);
  assert.equal(s.rc,rc);
  assert.equal(stores.length,1024);
  const kernel=end-begin-1;
  assert(stores[0].at>0&&stores.at(-1).at<=kernel);
  for(let i=0;i<1024;i++)assert.equal(values[i],d.peek(addr+i*4)|0);
  return {kernel,values,times,stores};
}
module.exports={capture};
