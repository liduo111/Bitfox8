// Portable Yosys model -> pin changes. This file does not read internal
// signals. nativem76.cpp derives each rising edge independently in Verilator.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const base=process.argv[2],wasm=fs.readFileSync(process.argv[3]),rows=Number(process.argv[4]);
const H=require('../site/m76-host.js'),M=require('../site/m76-runs.js');
const P=require('../site/m76-programs.js'),R=require('../site/n75-runs.js');
const C=require('../site/fox2.js'),B=require('../site/b32.js');
const model=require('../experiments/digits/model.json'),test=fs.readFileSync('experiments/digits/test.bin');
const {fields,all}=require('../site/m76-pins.js').open(wasm);
const drive=[],verify=[];
function condition(n){
  const when={
    npu_events:'npu_busy',npu_hidden:'npu_quant',g7_lanes:'g7_vwrite',g7_bytes:'g7_pack',
    g7_events:'g7_busy',s_axi_rdata:'s_axi_rvalid',s_axi_rresp:'s_axi_rvalid',
    s_axi_bresp:'s_axi_bvalid',s_mem_bid:'s_mem_bvalid',s_mem_bresp:'s_mem_bvalid',
    s_mem_rdata:'s_mem_rvalid',s_mem_rid:'s_mem_rvalid',s_mem_rlast:'s_mem_rvalid',
    s_mem_rresp:'s_mem_rvalid',local_wr:'local_take',scene_addr:'we',dout:'we',insn:'valid',
    reg_dst:'reg_we',reg_data:'reg_we',address:'req',lanes:'req',wr:'req',
    rdata:'ack&&!t.wr',wdata:'req&&t.wr',mesh_addr:'mesh_we',mesh_data:'mesh_we'
  };
  if(when[n])return 't.'+when[n];
  if(n.startsWith('dev_')&&n!=='dev_valid')return 't.dev_valid';
  if(n.startsWith('tx_')&&n!=='tx_valid')return 't.tx_valid';
  if(/^m_ddr_a[wr]/.test(n)&&!n.endsWith('valid'))return 't.'+n.slice(0,8)+'valid';
  if(/^m_ddr_w/.test(n)&&n!=='m_ddr_wvalid')return 't.m_ddr_wvalid';
  return '';
}
for(const [name,[off,width,out]] of Object.entries(fields)){
  assert.match(name,/^[a-zA-Z_][0-9a-zA-Z_]*$/);
  assert(Number.isSafeInteger(off)&&Number.isSafeInteger(width)&&off>=0&&width>0);
  const words=Math.ceil(width/32);
  if(!out)drive.push(`    setInput(t.${name}, f+${off}, ${words});`);
  else{
    const tests={
      tile_value:'tileValid>>(j/4)&1u',
      acc_dout:'t.acc_rvalid>>(j/4)&1u',
      peer_dout:'(t.peer_ready>>j&1u)&&((t.peer_op>>(2*j)&3u)!=1u)'
    };
    let mask='~0u';
    if(tests[name])mask='('+tests[name]+')?~0u:0u';
    if(name==='m_ddr_wdata')mask='strobe(uint32_t(t.m_ddr_wstrb>>(j*4)))';
    if(name==='m76_events')mask='eventMask(t,j)';
    if(name==='mem_addr')mask='ports(t.mem_req,j,16)';
    if(name==='mem_op')mask='ports(t.mem_req,j,2)';
    const cond=condition(name);
    verify.push(`    ${cond?'if('+cond+') ':''}for(unsigned j=0;j<${words};j++) match("${name}",j,getOutput(t.${name},j),f[${off}+j],${mask});`);
  }
}
fs.writeFileSync(path.join(base,'m76_pins.h'),[
  'constexpr size_t width='+all.length+';',
  'void drive(DUT& t,const uint32_t* f){',...drive,'}',
  'void verify(DUT& t,const uint32_t* f,unsigned tileValid){',...verify,'}',''
].join('\n'));
// Changes only. Emit a reset marker instead of four redundant reset cycles.
const fd=fs.openSync(path.join(base,'frames.bin'),'w');
const last=new Uint32Array(all.length),chunk=new Uint32Array(65536);
let pos=0,count=0;
function flush(){if(pos)fs.writeFileSync(fd,chunk.subarray(0,pos));pos=0}
function record({all},reset){
  if(pos+2*all.length+1>chunk.length)flush();
  if(reset){chunk[pos++]=0xffffffff;last.fill(0);return}
  const first=pos++;
  for(let i=0;i<all.length;i++)if(last[i]!==all[i]){
    chunk[pos++]=i;chunk[pos++]=last[i]=all[i];
  }
  chunk[first]=(pos-first-1)/2;count++;
}
const x=H.attach(wasm,record);
x.power();assert.equal(x.read(0x40006408)>>>24,rows);
const matrix=R.fixture('matrix',model,test),batch=R.fixture('2000',model,test);
M.pair(x,64);M.pair(x,112);M.full(x,8192);
M.pair(x,112,128,true);M.pair(x,256,128,true);
M.copy(x,32768);M.peers(x,16,160,true);M.peers(x,128,176);
M.ddr(x,21891,{stalls:36,latency:63});
M.neural(x,matrix,'axi');M.neural(x,matrix,'tile');
M.neural(x,batch,'flow',{stalls:27,latency:51});
P.gpu(x,R.fixture('10',model,test));
const K=require('../site/fox3.js');
if(rows===16){
  for(const file of ['panels','panels-m76','panels-once'])
    P.gpu(x,matrix,'tile',K.compile(fs.readFileSync('site/'+file+'.fox3','utf8')).gpu);
  P.gpu(x,batch);
}
M.neural(x,batch,'tile');M.neural(x,matrix,'flow');M.neural(x,batch,'flow');
P.pipeline(x,2,{peers:761,stalls:21,latency:45});
const rgb=require('../site/m76-fields.js').run(x,fs.readFileSync('site/fields.fox2','utf8'));
assert.equal(rgb.clocks,3044);assert.equal(rgb.parallel,683);assert.equal(rgb.bytes,45792);
console.log('PASS RGB888, 96 strided rows, 215 bursts, full XRAM and 1 MiB DDR image');
P.concurrent(x);
flush();fs.closeSync(fd);
console.log('Prepared',count,'edge samples,',fs.statSync(path.join(base,'frames.bin')).size,'bytes');
// Long runs have an independent native AXI driver. Include reference data
// for output checking only, never for circuit inputs.
for(const [f,program] of [[matrix,'tiles'],[batch,'batch']]){
  const cpu=C.compile(fs.readFileSync('site/'+program+'.fox2','utf8'));
  const parts=[B.pack(cpu),Uint32Array.of(f.input.length,f.d.y,f.d.words),f.input,f.out];
  fs.writeFileSync(path.join(base,program+'.bin'),Buffer.concat(parts.map(a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength))));
}
