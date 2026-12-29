// Record actual stores to C for a side-by-side replay on one clock scale.
const {assert,host,start,read,F,B}=require('./fox2-helper.cjs');
const fs=require('node:fs'),programs=require('../site/fox2-programs.js');
const stats=JSON.parse(read('generated/fox2-stats.json')).matrix;
const data={},src={};
for(const file of ['matrix-dot8.b32','matrix-tiled.b32'])src[file]=read('experiments/fox2/'+file);
let ref;
for(const mode of ['hand','tuned','fast']){
  const build=mode==='fast'?F.compile(read('site/matrix.fox2')):
    B.assemble(programs.assembly('matrix',mode,src));
  const {d,pkg}=start(host(),build);
  assert.equal(pkg.crc,stats[mode].crc);
  let s=d.status(),begin,end;
  const stores=[],values=new Array(1024);
  do{
    const prev=s.retired;
    s=d.run({budget:64});
    for(const {cycle,word,address,value,dest} of d.trace(s.retired-prev)){
      const op=B.names[word>>>24];
      if(op==='CSRR'&&(word&0xfffff)===0){
        if(begin===undefined)begin=cycle;
        else {assert.equal(end,undefined);end=cycle}
      }
      if(dest!==17||address>=4096)continue;
      assert.equal(op,'SW');assert.equal(address%4,0);
      assert(begin!==undefined&&end===undefined);
      const index=address>>>2;
      assert.equal(values[index],undefined);
      values[index]=value|0;
      stores.push({at:cycle-begin,index,value:value|0});
    }
  }while(s.rc===3&&s.cycles<=1000000);
  assert.equal(s.rc,2);
  assert.equal(s.cycles,stats[mode].cycles);
  assert.equal(stores.length,1024);
  assert.equal(end-begin-1,stats[mode].kernel);
  for(let i=0;i<1024;i++)assert.equal(values[i],d.peek(i*4)|0);
  if(ref)assert.deepEqual(values,ref);else ref=values;
  data[mode]={kernel:end-begin-1,stores};
  console.log(mode,'first store',stores[0].at,'last',stores.at(-1).at,'kernel',data[mode].kernel);
}
if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(data)+'\n');
console.log('PASS 3072 timestamped B32 stores, all three output images match');
