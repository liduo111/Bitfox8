// Record actual stores to C for a side-by-side replay on one clock scale.
const {assert,host,start,read,F,B}=require('./fox2-helper.cjs');
const fs=require('node:fs'),programs=require('../site/fox2-programs.js');
const stats=JSON.parse(read('generated/fox2-stats.json')).matrix;
const {capture}=require('./fox2-stores.cjs');
const data={},src={};
for(const file of ['matrix-dot8.b32','matrix-tiled.b32'])src[file]=read('experiments/fox2/'+file);
let ref;
for(const mode of ['hand','tuned','fast']){
  const build=mode==='fast'?F.compile(read('site/matrix.fox2')):
    B.assemble(programs.assembly('matrix',mode,src));
  const {d,pkg}=start(host(),build);
  assert.equal(pkg.crc,stats[mode].crc);
  const {kernel,values,stores}=capture(d);
  assert.equal(d.status().cycles,stats[mode].cycles);
  assert.equal(kernel,stats[mode].kernel);
  if(ref)assert.deepEqual(values,ref);else ref=values;
  data[mode]={kernel,stores};
  console.log(mode,'first store',stores[0].at,'last',stores.at(-1).at,'kernel',data[mode].kernel);
}
if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(data)+'\n');
console.log('PASS 3072 timestamped B32 stores, all three output images match');
