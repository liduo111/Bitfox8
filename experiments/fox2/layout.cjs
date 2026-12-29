// Measure the same 31 x 31 product with two storage layouts. Keep
// every input byte and the original generator order, even across rows.
const {assert,read,start,F,B,host}=require('../../sim/fox2-helper.cjs');

function measure(emit){
  const dense=read('site/matrix.fox2').replace('N = 32;','N = 31;');
  const pad=read('experiments/fox2/pad31.fox2');
  emit('layout/dense31.fox2',dense);
  emit('layout/pad31.fox2',pad);
  const rows=['seed,stride,code_bytes,kernel,total,other_clocks,dot8,loads'];
  for(const seed of [13,0,1,2,3,7,17,57,99,256,291,4096,8191,13107,16213,32767]){
    let state=BigInt(seed);
    const input=Array.from({length:1922},()=>{
      state=BigInt.asUintN(32,state*1664525n+1013904223n);
      return BigInt.asIntN(8,state>>24n);
    });
    const expected=Array.from({length:961},(_,i)=>{
      let sum=0n;
      for(let k=0;k<31;k++)sum+=input[Math.floor(i/31)*31+k]*input[961+(i%31)*31+k];
      return Number(sum);
    });
    for(const [n,src] of [[31,dense],[32,pad]]){
      assert(src.includes('seed = 13;'));
      const f=F.compile(src.replace('seed = 13;','seed = '+seed+';'));
      assert.deepEqual(B.pack(f),B.pack(B.assemble(f.asm)));
      const {d,trace}=start(host(),f);
      const status=trace.run();
      assert.equal(status.rc,2);
      const cost=d.peek(6144);
      assert.equal(trace.profile.cyclesReads.length,2);
      const [first,last]=trace.profile.cyclesReads;
      assert.equal(cost,last.cycle-first.cycle-1);
      for(let i=0;i<n*n;i++){
        const r=Math.floor(i/n),c=i%n;
        const ok=r<31&&c<31,j=r*31+c;
        assert.equal(d.peek(i*4)|0,ok?expected[j]:0);
        for(let t=0;t<2;t++){
          const byte=(d.peek(4096+1024*t+(i&~3))>>>(8*(i%4)))<<24>>24;
          assert.equal(byte,ok?Number(input[961*t+j]):0);
        }
      }
      const {dot8,loads}=trace.profile;
      const metrics=[cost,status.cycles,dot8,loads];
      assert.deepEqual(metrics,n===31?[191335,206729,0,59582]:[40161,59998,8192,10240]);
      rows.push([seed,n,f.words.byteLength,cost,status.cycles,status.cycles-cost,dot8,loads].join(','));
    }
  }
  emit('layout/costs.csv',rows.join('\n')+'\n');
  console.log('PASS 16 seeds for 31x31, 1922 signed inputs and 961 outputs per pair, explicit padding and clocks');
}

if(require.main===module)measure((file,data)=>{
  if(file.endsWith('.csv'))process.stdout.write(data);
});
module.exports={measure};
