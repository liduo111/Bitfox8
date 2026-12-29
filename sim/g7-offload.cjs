// Compile the G7 loader into B32 machine code. The host supplies the
// workload, resumes the CPU and collects results at three SHOW boundaries.
// It never issues a G7 command or writes an instruction to GPU memory.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const G=require('../site/g7.js'),H=require('../site/g7-host.js'),X=require('../site/xmem.js');
const F=require('../site/fox2.js'),B=require('../site/b32.js'),R=require('../site/fabric-runs.js');
const model=require('../experiments/digits/model.json'),ref=require('../generated/g7.json');
const digits=fs.readFileSync('experiments/digits/test.bin');
const template=fs.readFileSync('experiments/g7/offload.fox2.in','utf8').replaceAll('\r','');
const rows=['kernel,size,waves,cpu_boot,first,repeat,gpu,input,output,cold,total,b32_cold,b32_total'];
const g=H.attach(new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports);
const {x}=g,{d}=x,M=X.BASE;
function dispatch(n,waves){
  const matrix=n===0,name=matrix?'panels':'digits',out=matrix?32768:131072,count=matrix?16384:12*n;
  const test=matrix?ref.matrix:ref.digits.find(v=>v.n===n);
  const baseline=(matrix?test.gpu.panels:test.gpu)[waves-1];
  const file='generated/g7-'+name+'.bfg7';
  const bitcode=G.unpack(fs.readFileSync(file));
  const loader=execFileSync(process.execPath,['tools/g7.cjs','fox',file,'--waves',String(waves)],
                            {encoding:'utf8'}).trim();
  const source=template.replace('// INSERT UPLOAD',loader),program=F.compile(source);
  const image=B.pack(program);
  assert.deepEqual(image,B.pack(B.assemble(program.asm)));
  g.power();
  const boot=x.measure(()=>{d.load(B.unpack(image));d.launch()},true);
  let original,first,repeat;
  for(let trial=0;trial<3;trial++){
    // Time A, B, A so both cold and repeated submissions use exactly
    // the CPU fixture. The intervening input catches stale completions.
    const change=trial&1;
    const pictures=matrix?null:n===2000?Array.from({length:n},(_,i)=>{
      const j=change?n-1-i:i;
      return digits.subarray(64*j,64*j+64);
    }):Array.from({length:n},(_,i)=>model.examples[(i+change)%10]);
    const ab=matrix?R.inputs(13+change):null;
    const input=matrix?new Uint32Array(ab.buffer):R.batchInput(model,pictures);
    x.upload(M+out,new Uint32Array(count+4).fill(0xdeadbeef));
    const upload=x.measure(()=>{x.upload(M,input);if(matrix)x.write(M+98304,0)},true);
    const run=x.measure(()=>d.run(),true);
    const down=x.download(M+out,count);
    assert.equal(run.value.rc,1);assert.equal(d.peek(8),trial+1);
    assert.equal(g.read(4)&31,16); // still owned by B32 and acknowledged
    assert.equal(g.read(5),bitcode.words.length);
    for(let k=0;k<bitcode.words.length;k++)assert.equal(g.read(256+k),bitcode.words[k]);
    assert.equal(g.read(7),waves);assert.equal(d.peek(0),baseline.cycles);
    assert.equal(upload.cycles,baseline.input);assert.equal(down.clocks,baseline.output);
    const result=new Int32Array(down.words.buffer);
    assert(x.download(M+out+4*count,4).words.every((v,i)=>v===(matrix&&!i?0:0xdeadbeef)));
    if(matrix)assert.deepEqual(result,R.matrix(ab));
    else for(const [i,pic] of pictures.entries()){
      const pred=R.infer(model,pic),k=i*12;
      assert.deepEqual([...result.subarray(k,k+11)],[...pred.scores,pred.prediction]);
      assert(result[k+11]>0&&result[k+11]<baseline.cycles);
    }
    if(trial===1){
      assert.notDeepEqual(result,original);repeat=run.cycles;
    }else if(trial===2){
      assert.deepEqual(result,original);assert.equal(run.cycles,repeat);
    }else{
      original=result;
      first=run.cycles;
    }
  }
  assert.equal(d.run().rc,2);assert.equal(g.read(4)&31,0);assert.equal(g.read(5),0);
  assert(first>repeat&&repeat>baseline.cycles);
  const io=baseline.input+baseline.output;
  rows.push([name,n||128,waves,boot.cycles,first,repeat,baseline.cycles,baseline.input,baseline.output,
             boot.cycles+first+io,repeat+io,test.cpu.cold,test.cpu.total].join(','));
  console.log('PASS',name,n||128,'W'+waves,'boot',boot.cycles,'first',first,'repeat',repeat,
              'G7',baseline.cycles,'I/O',io,'cold',boot.cycles+first+io,'repeat with I/O',repeat+io);
  if(waves===4){
    fs.writeFileSync('generated/offload-'+name+'.fox2',source);
    fs.writeFileSync('generated/offload-'+name+'.bfx2',image);
  }
}
dispatch(0,4);dispatch(1,1);dispatch(10,2);dispatch(2000,4);
const csv=rows.join('\n')+'\n';
fs.writeFileSync('generated/g7-offload.csv',csv);
if(!process.argv.includes('--write'))
  assert.equal(csv,fs.readFileSync('reports/g7-offload.csv','utf8').replaceAll('\r',''));
console.log('PASS twelve B32-owned jobs with four uploads, new inputs, guarded outputs and clean release');
