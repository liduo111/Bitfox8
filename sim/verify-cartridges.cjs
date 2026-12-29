// Unpack this cartridge collection, then invoke this file from the root
// of the matching Bitfox8-V7.0 source checkout using Node.js 20+.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const base=path.resolve(process.argv[2]||__dirname);
const root=process.cwd(),P=require(root+'/site/program.js'),M=require(root+'/site/machine.js');
const Fox=require(root+'/site/fox.js');
function program(number){
  const name=fs.readdirSync(base).find(f=>f.endsWith('.bfx')&&f.startsWith(String(number).padStart(2,'0')+'-'));
  assert(name,'missing cartridge '+number);
  return P.unpack(fs.readFileSync(path.join(base,name)));
}
const model=new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'));
function attach(){
 const chip=new WebAssembly.Instance(model).exports;chip.power();
 const d=P.attach(chip);
 assert.equal(d.run().cart,3);
 return d;
}
const uploaded=attach(),classic=attach();
classic.select(0);
const games=['road','orbit','bloom','sky','guard','ridge'];
let checks=0;
for(let i=0;i<6;i++){
 const game=games[i],target=i>=3?i+1:i;
 const asm=fs.readFileSync(path.join(base,'source',game+'.asm'),'utf8');
 const b=M.assemble(asm,{wide:true});
 const image=program(i+1);
 assert.deepEqual(image,P.image(b.words,{target}));
 const tx=uploaded.load(image);
 assert.equal(tx.generation,i+1);
 assert.equal(uploaded.read(16),image.header);
 if(i)classic.run({edges:2});
 assert.equal(classic.ram[0],i);
 const sync=(a,b)=>{
   assert.equal(a.rc,b.rc);
   assert.equal(a.cart,target);
   assert.equal(b.cart,target);
   assert.equal(a.fault,0);assert.equal(b.fault,0);
   assert.equal(a.extended,0);assert.equal(b.extended,1);
   assert.equal(a.instructions,b.instructions);
   assert.equal(a.clocks,b.clocks);
   assert.deepEqual([a.pc,a.a,a.x,a.flags],[b.pc,b.a,b.x,b.flags]);
   assert.deepEqual([...classic.ram],[...uploaded.ram]);
   checks++;
 };
 uploaded.launch();
 sync(classic.run({edges:4}),uploaded.run());
 const step=opts=>sync(classic.run(opts),uploaded.run(opts));
 let frames=1;
 while(!classic.ram[14]&&frames<3000){step();frames++}
 assert.equal(classic.ram[14],1);
 step({edges:4});assert.equal(classic.ram[14],0);
 step({edges:1,held:1});
 let loses=1;
 while(!classic.ram[14]&&loses<3000){step({held:1});loses++}
 assert.equal(classic.ram[14],2);
 assert.equal(classic.run({edges:8}).cart,3);
 assert.equal(uploaded.run({edges:8}).cart,3);
 console.log('PASS',game,'words',b.words.length,'generation',tx.generation,'win',frames,'manual loss',loses,'return to launcher');
}
console.log('PASS six consecutive same-chip BFX1 uploads of the six original game sources, PC/A/X/flags, all RAM, instruction and cycle counts over',checks,'dispatches');
for(const [number,file,frames] of [[7,'ridge.fox',476],[8,'ridge-turbo.fox',426],[9,'dot.fox',0]]){
 const image=program(number);
 const compiled=Fox.compile(fs.readFileSync(path.join(base,'source',file),'utf8'));
 assert.deepEqual(image,P.image(compiled.words));
 const tx=uploaded.load(image);
 assert.equal(tx.generation,number);
 uploaded.launch();
 if(!frames){
    assert.equal(uploaded.run().rc,2);
    assert.equal(uploaded.ram[48]+uploaded.ram[49]*256,1756);
    assert.equal(uploaded.run({edges:8}).cart,3);
    console.log('PASS dot, 1756');
 }else{
    for(let step=1;step<=frames;step++){
       assert.equal(uploaded.run().rc,1);
       assert.equal(uploaded.ram[14],step===frames?1:0);
    }
    assert.equal(uploaded.ram[13],3);
    assert.equal(uploaded.ram[5],8);
    assert.equal(uploaded.run({edges:8}).cart,3);
    console.log('PASS',file,frames,'updates, first place with 3 HP');
 }
}
console.log('PASS 9 BFX1 files match their sources and execute on one B8 model');
// Boot the 32-bit cartridges in order without resetting between uploads.
const B=require(root+'/site/b32.js'),X=require(root+'/site/xmem.js'),R=require(root+'/site/fabric-runs.js');
const x=X.attach(new WebAssembly.Instance(model).exports),lab=x.d;
const samples=['ridge','scalar','packed','stack','interrupt','copy'];
const expected=[0,0,16150,3628800,141093474,0x11223344];
lab.power();
for(const [i,name] of samples.entries()){
  const file=path.join(base,(10+i)+'-b32-'+name+'.bfx2');
  const code=fs.readFileSync(path.join(base,'source',name+'.b32'),'utf8');
  const raw=fs.readFileSync(file),image=B.unpack(raw);
  assert.deepEqual(raw,Buffer.from(B.pack(B.assemble(code))));
  assert.deepEqual(raw,Buffer.from(B.pack(B.assemble(B.listing(image)))));
  const tx=lab.load(image);
  assert.equal(tx.generation,i+1);
  lab.launch();
  if(i<2){
    for(let j=0;j<476;j++){
      assert.equal(lab.run().rc,1);
      if(j===30)assert.equal(lab.peek(564)|0,-32812);
      assert.equal(lab.scene[14],+(j===475));
    }
    assert.equal(lab.status().cycles,i?779407:332907);
    assert.equal(lab.scene[5],8);assert.equal(lab.scene[13],3);
  }
  assert.equal(lab.run().rc,2);
  if(i>=2)assert.equal(lab.peek(0),expected[i]);
  console.log('PASS B32',name,'generation',tx.generation,'words',image.words.length);
}
const Fox2=require(root+'/site/fox2.js'),Inspect=require(root+'/site/fox2-inspect.js');
for(const name of ['memory','math','tensor','tasks','fabric']){
  const file='lib/'+name+'.fox2';
  assert.deepEqual(fs.readFileSync(path.join(base,'source',file)),fs.readFileSync(root+'/site/'+file));
}
const keys=fs.readFileSync(path.join(base,'digit-3.bin'));
assert.equal(keys.length,65);
for(const [i,name] of ['ridge','matrix','dot','stack','heap','buffers','signal','digits','tiles','batch','dispatch'].entries()){
  const raw=fs.readFileSync(path.join(base,(16+i)+'-fox2-'+name+'.bfx2'));
  const code=fs.readFileSync(path.join(base,'source',name+'.fox2'),'utf8');
  const image=B.unpack(raw),build=Fox2.compile(code);
  assert.deepEqual(raw,Buffer.from(B.pack(build)));
  assert.deepEqual(raw,Buffer.from(B.pack(B.assemble(build.asm))));
  assert.deepEqual(raw,Buffer.from(B.pack(B.assemble(B.listing(image)))));
  const tx=lab.load(image);
  assert.equal(tx.generation,i+7);
  lab.launch();
  if(i===0){
    for(let j=0;j<476;j++){
      assert.equal(lab.run().rc,1);
      assert.equal(lab.scene[14],+(j===475));
    }
    assert.equal(lab.status().cycles,268718);
    assert.equal(lab.scene[5],8);assert.equal(lab.scene[13],3);
  }
  if(name==='tiles'){
    for(let j=0;j<32;j++)assert.equal(lab.run({clocks:4194304,budget:4194304}).rc,1);
    const words=x.download(X.BASE+32768,16384).words;
    assert.deepEqual(new Int32Array(words.buffer),R.matrix(R.inputs()));
  }
  if(name==='batch'){
    const bytes=fs.readFileSync(path.join(base,'batch-input.bin'));
    const m=require(root+'/experiments/digits/model.json');
    const words=R.batchInput(m,m.examples);
    assert.deepEqual(Buffer.from(words.buffer),bytes);
    x.upload(X.BASE,new Uint32Array(Uint8Array.from(bytes).buffer));
    for(let j=0;j<10;j++)assert.equal(lab.run().rc,1);
    const raw=new Int32Array(x.download(X.BASE+131072,120).words.buffer);
    for(let j=0;j<10;j++){
      const ref=R.infer(m,m.examples[j]);
      assert.deepEqual([...raw.slice(j*12,j*12+11)],[...ref.scores,j]);
    }
  }
  if(i>=4&&i<8){
    const view=Inspect.attach(lab,build);
    const count={heap:10,buffers:6,signal:129,digits:65}[name];
    for(let j=0;j<count;j++){
      assert.equal(lab.run({edges:name==='digits'?keys[j]:0}).rc,1);
      if(name==='heap'&&j===4)assert.equal(view.snapshot().heap.reason,'FULL');
    }
    if(name==='buffers')assert.equal(view.first('elapsed'),43219);
    if(name==='signal')assert.equal(view.first('peak'),18547);
    if(name==='digits')assert.equal(view.first('prediction'),3);
  }
  assert.equal(lab.run().rc,2);
  if(i>=4&&i<7)assert.equal(Inspect.attach(lab,build).snapshot().heap.live,0);
  if(i>0&&i<4)assert.equal(lab.peek(0),[0,43890,16108,3628800][i]);
  if(i===1)assert.equal(lab.peek(6144),40161);
  if(i===3)assert.equal(lab.peek(4),10);
  if(name==='dispatch'){
    assert.deepEqual([lab.peek(0),lab.peek(4),lab.peek(8)],[256,124,1240]);
    for(let k=0;k<256;k++)assert.equal(lab.peek(1040+k*4),Math.max(0,(3*(k*17-1275)+7)^(k&63)));
  }
  console.log('PASS Fox 2',name,'generation',tx.generation,'words',image.words.length);
}
console.log('PASS 17 BFX2 files match sources and disassembly and execute on one B32 model');
