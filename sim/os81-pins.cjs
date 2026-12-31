// Four-state replay through configuration, reset, every execution cycle,
// transactional publication, DMA, and readback of the padded last block.
'use strict';
const assert=require('node:assert/strict');
const {resources,create}=require('./os81-fixture.cjs');
const m=require('../site/m76-pins.js').open(resources.circuit);
const always=('tile_rgrant tile_wgrant m76_busy m76_irq xbusy xirq g7_busy npu_busy npu_irq g7_irq '+
  'device_write rt_notify rt_hold rt_poison rt_published').split(' ');
let last=0,hidden=0,packed=0,rings=0,copy=0;
const {traced,finish}=require('./q8-pin-dump.cjs')(m,'generated/os81-pins',(p,select)=>{
  for(const key of always)select(key);
  for(let i=0;i<8;i++)if((last>>i)&1)select('tile_value',i*128,128);
  last=p.tile_rgrant;
  if(p.device_write){select('reg_offset');select('reg_value')}
  if(p.npu_busy){select('npu_quant');select('npu_events',63,1)}
  if(p.g7_busy){select('g7_pack');select('g7_mac')}
  if(p.npu_quant){select('npu_hidden');select('npu_events',96,16);hidden++}
  if(p.g7_pack){select('g7_bytes');select('g7_events',86,6);packed++}
  rings+=p.rt_notify;copy+=!!(p.m76_busy&4);
});
const rt=create({circuit:traced});
const a=rt.motion({count:17,batch:8,waves:1,snapshot:true,scene:'rain',guard:false});
const {clocks}=finish();
assert.equal(clocks,a.clocks.total+4+(1+Math.ceil(17*80/128))+24*352/128+3);
assert.equal(hidden,24*8);assert.equal(packed,24);
assert.equal(rings,3);assert(copy>0);
console.log('FoxRT',clocks,'clocks,',hidden+packed,'hidden packets,',copy,'DMA cycles');
