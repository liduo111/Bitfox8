// Independent direct loops for multi-launch tiles and spatial convolutions.
const fs=require('node:fs'),assert=require('node:assert/strict');
const H=require('../site/n75-host.js'),T=require('../site/n75-tensors.js');
const device=H.attach(new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))).exports);
const long=process.argv.includes('--stress');
let seed=751;
const random=()=>seed=(Math.imul(seed,1103515245)+12345)>>>0;
const tensor=n=>Int8Array.from({length:n},()=>random()>>>24);
const offsets=n=>Int32Array.from({length:n},()=>random()>>16);
function direct(m,k,h,n,shift){
  const a=tensor(m*k),w=tensor((h||n)*k),w2=tensor(n*h),bias=offsets(n+h);
  const ref=new Int32Array(m*n),hidden=new Uint8Array(m*h);
  for(let i=0;i<m;i++){
    for(let j=0;j<h;j++){
      let s=bias[j];
      for(let p=0;p<k;p++)s+=a[i*k+p]*w[j*k+p];
      hidden[i*h+j]=Math.min(127,Math.max(0,Math.floor(s/(2**shift)+.5)));
    }
    for(let j=0;j<n;j++){
      let value=bias[h+j];
      if(h)for(let p=0;p<h;p++)value+=hidden[i*h+p]*w2[j*h+p];
      else for(let p=0;p<k;p++)value+=a[i*k+p]*w[j*k+p];
      ref[i*n+j]=value;
    }
  }
  const q=T.linear(device,{m,k,h,n,shift,bias:true},{a,w,w2,bias},{capture:true,guard:true});
  assert.deepEqual(q.out,ref);
  if(long){
    const weights=T.linear(device,{m,k,h,n,shift,bias:true},{a,w,w2,bias},
                           {order:'weights',capture:true,guard:true});
    assert.deepEqual(weights.out,q.out);
    assert.deepEqual(weights.hidden,q.hidden);
    console.log('PASS linear',m,k,h,n,'weights ->',q.order,'bytes',weights.bytes,'->',q.bytes,
                'windows',weights.clocks,'->',q.clocks);
    const flow=T.linear(device,{m,k,h,n,shift,bias:true},{a,w,w2,bias},{stream:true,capture:true,guard:true});
    assert.deepEqual(flow.out,q.out);
    assert.deepEqual(flow.hidden,q.hidden);
    assert(flow.jobs.some(j=>j.stats.earlyBytes>0));
    assert.equal(flow.macs,q.macs);
    if(m===1281){
      assert.equal(q.order,'inputs');
      assert(q.bytes<weights.bytes&&q.clocks<weights.clocks&&flow.clocks<q.clocks);
    }
    console.log('PASS streamed linear',m,k,h,n,'summed device windows',q.clocks,'->',flow.clocks);
  }
  if(h)assert.deepEqual(q.hidden,hidden);
  assert(q.jobs.some(j=>j.col>0));
  assert.equal(device.read(4),0);
  assert.equal(q.issuedMacs,q.jobs.reduce((sum,j)=>sum+j.stats.macs,0));
  assert(q.issuedMacs>=q.macs);
  assert.equal(q.core,q.jobs.reduce((sum,j)=>sum+j.stats.cycles,0));
  let bytes=0;
  for(let i=0;i<q.jobs.length;i++){
    const j=q.jobs[i],prev=q.jobs[i-1];
    assert.equal(j.stats.reused,!!prev&&prev.col===j.col);
    assert.equal(j.reuseInput,!!prev&&prev.start===j.start);
    if(j.reuseInput)assert.equal(j.stats.retainedBytes,j.rows*Math.ceil(k/64)*64);
    bytes+=j.upload+16*j.stats.writes;
  }
  assert.equal(q.bytes,bytes);
  console.log('PASS N75 tensor',m,k,h,n,'jobs',q.jobs.length,'resident W',q.jobs.filter(j=>j.stats.reused).length,
              'resident A',q.jobs.filter(j=>j.reuseInput).length,
              'output words',q.out.length,'core',q.core,'sum of cold windows',q.clocks);
}
function conv(spec){
  const {batch,height,width,outputs,channels,pad,stride,dilation,kh,kw,relu}=spec;
  const x=tensor(batch*height*width*channels),bias=offsets(outputs),w=tensor(outputs*channels*kh*kw);
  const q=T.conv2d(device,spec,{a:x,w,bias},{guard:true});
  assert.equal(q.macs,q.out.length*kh*kw*channels);
  assert(q.issuedMacs>=q.macs);
  if(long){
    const single=T.conv2d(device,spec,{a:x,w,bias},{guard:true,tile:[1,1]});
    assert.deepEqual(single.out,q.out);
    assert.equal(single.macs,single.issuedMacs);
    assert.equal(single.macs,q.macs);
    console.log('PASS spatial',q.tile.join('x'),q.packedShape.join('x'),'bytes',single.bytes,'->',q.bytes,
                'windows',single.clocks,'->',q.clocks);
    const flow=T.conv2d(device,spec,{a:x,w,bias},{guard:true,stream:true});
    assert.deepEqual(flow.out,q.out);
    assert.equal(flow.macs,q.macs);
    console.log('PASS streamed conv2d',q.shape.join('x'),'summed device windows',q.clocks,'->',flow.clocks);
  }
  const [b,oh,ow,n]=q.shape;
  assert.equal(b,batch);assert.equal(n,outputs);
  let i=0,rows=0,cols=0;
  for(let s=0;s<batch;s++)for(let y=-pad;y+(kh-1)*dilation<height+pad;y+=stride){
    rows++;cols=0;
    for(let z=-pad;z+(kw-1)*dilation<width+pad;z+=stride){
      cols++;
      for(let f=0;f<outputs;f++){
        let sum=bias[f];
        for(let a=0;a<kh;a++)for(let c=0;c<kw;c++)for(let d=0;d<channels;d++){
          const u=y+a*dilation,v=z+c*dilation;
          if(u>=0&&v>=0&&u<height&&v<width)
            sum+=x[((s*height+u)*width+v)*channels+d]*w[((f*kh+a)*kw+c)*channels+d];
        }
        assert.equal(q.out[i++],relu?Math.max(0,sum):sum);
      }
    }
  }
  assert.equal(i,q.out.length);assert.equal(oh*batch,rows);assert.equal(ow,cols);
  assert(q.peakInputBytes<=262144&&q.loweredBytes===rows*cols*kh*kw*channels);
  if(batch===2&&height===32)assert(q.peakInputBytes<q.loweredBytes);
  console.log('PASS N75 conv2d',q.shape.join('x'),'core',q.core,'logical im2col bytes',q.loweredBytes,
              'largest A panel',q.peakInputBytes,'output words',i);
}
direct(513,17,0,129,0);
direct(541,11,7,127,7);
if(long){
  direct(1281,256,64,158,10);
  direct(1023,128,0,259,0);
}
conv({batch:2,height:11,width:13,channels:3,outputs:13,kh:3,kw:3,stride:1,dilation:1,pad:1,relu:true});
conv({batch:1,height:15,width:17,channels:5,outputs:9,kh:2,kw:3,stride:2,dilation:2,pad:2,relu:false});
if(long)conv({batch:2,height:32,width:32,channels:8,outputs:64,kh:3,kw:3,stride:1,dilation:1,pad:1,relu:true});
if(long)conv({batch:2,height:29,width:19,channels:4,outputs:133,kh:3,kw:5,stride:1,dilation:2,pad:4,relu:false});
if(long){
  // Odd output tails, asymmetric unions, non-overlapping samples and
  // dilation. None of these checks consult the lowered filter matrix.
  for(let i=0;i<14;i++)conv({batch:1+(i%2),height:7+i,width:9+i,channels:1+i%4,outputs:1+i%9,
    kh:1+i%3,kw:1+i%4,stride:1+i%2,dilation:1+i%3,pad:3,relu:!!(i%2)});
}
const sample={height:5,width:5,channels:3,outputs:8,kh:3,kw:3,pad:1};
assert.throws(()=>T.spatialPlan(sample,{tile:[1,0]}),/spatial tile/);
assert.throws(()=>T.spatialPlan({...sample,outputs:80},{tile:[2,1]}),/limits/);
assert.throws(()=>T.plan({m:32,k:257,n:1}),/K/);
assert.throws(()=>T.schedule({m:32,k:16,n:32},16,'other'),/order/);
assert.throws(()=>T.conv2d(device,{height:1,width:1,channels:3,outputs:7,kh:3,kw:3},{}),/empty/);
assert.throws(()=>T.linear(device,{m:1,k:1,n:1},{a:[1],w:[128]}),/INT8/);
