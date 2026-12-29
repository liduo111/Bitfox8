// N75 tensor runtime. Tiling, packing and im2col run on the host.
// Every dot, bias addition, requantization and ReLU runs on the chip.
// Split output channels and samples only. Never split a reduction across
// the host, and never require an output partial sum in shared memory.
const N75Tensors=(()=>{
  const D=typeof module==='undefined'?N75:require('./n75.js');
  const check=(ok,why)=>{if(!ok)throw RangeError('N75 tensors · '+why)};
  const dim=x=>Number.isSafeInteger(x)&&x>0;
  function tensor(v,length,bits=8){
    const limit=2**(bits-1);
    check((Array.isArray(v)||ArrayBuffer.isView(v))&&v.length===length&&
          v.every(x=>Number.isInteger(x)&&x>=-limit&&x<limit),'INT'+bits+' tensor of length '+length);
    return v;
  }
  function plan(shape,rows=16){
    const {m,n,k,h=0}=shape;
    check(dim(m)&&dim(n)&&Number.isSafeInteger(m*n)&&[4,8,16,32].includes(rows),'shape');
    check(dim(k)&&k<=256&&Number.isInteger(h)&&h>=0&&h<=64,'K or H');
    const width=128-Math.ceil(h/8)*8,panels=[];
    for(let col=0;col<n;col+=width){
      const count=Math.min(width,n-col);
      const options={...shape,h,n:count,digit:false,irq:false};
      const one=D.layout({...options,m:1});
      const fixed=one.inputBytes-one.kp,cost=one.kp+4*one.pitch;
      const capacity=rows*Math.floor(Math.min(4096,(262144-fixed)/cost)/rows);
      const d=D.layout({...options,m:Math.min(m,capacity)});
      panels.push({col,d,batches:Math.ceil(m/d.m)});
    }
    return panels;
  }
  // Model residence carries W across row blocks. Input residence keeps A
  // while changing output channels. Reverse the panel order on alternating
  // blocks so the model at either turn can survive the A replacement too.
  // Compare traffic costs before dispatch. Only the measured RTL counters
  // below are used for reporting, never this scheduling heuristic.
  function schedule(shape,rows=16,order='auto'){
    check(['auto','weights','inputs'].includes(order),'tensor order');
    const panels=plan(shape,rows),{m}=shape;
    const height=Math.min(...panels.map(p=>p.d.m));
    function route(inputs){
      const tasks=[];
      let traffic=0,loads=0;
      function add(p,start,size,reuse,reuseInput){
        const count=Math.min(size,m-start);
        let d=p.d;
        if(reuse){
          // A short final block must preserve the previous model's offsets.
          const prev=tasks[tasks.length-1].d;
          const regs=prev.regs.slice();regs[1]=65536*d.k+count;
          d={...prev,regs,m:count,words:count*d.pitch,inputBytes:count*d.kp,macs:d.macs/d.m*count};
        }else if(count!==d.m)d=D.layout({...d,m:count});
        const upload=d.inputBytes-(reuseInput?count*d.kp:0);
        traffic+=upload+4*d.words;
        if(!reuse)loads+=d.inputBytes-count*d.kp;
        tasks.push({d,col:p.col,start,reuse,reuseInput,upload});
      }
      if(inputs){
        // Start on the possibly narrow tail so the first turn reuses
        // a full panel of weights. Keep two wide panels on the ends.
        const sequence=panels.slice();
        if(sequence.length>1)sequence.push(sequence.shift());
        for(let start=0;start<m;start+=height){
          for(let j=0;j<sequence.length;j++)add(sequence[j],start,height,j===0&&start>0,j>0);
          sequence.reverse();
        }
      }else for(const p of panels){
        for(let start=0;start<m;start+=p.d.m)add(p,start,p.d.m,start>0,false);
      }
      // Host link 16 B/clock, device preload up to 64 B/clock.
      // Allow 64 clocks of setup and drain per submission.
      const score=traffic/16+loads/64+64*tasks.length;
      return {order:inputs?'inputs':'weights',tasks,traffic,score};
    }
    if(order==='inputs')return route(true);
    const weights=route(false);
    if(order==='weights'||panels.length===1)return weights;
    const inputs=route(true);
    return inputs.score<weights.score?inputs:weights;
  }
  function linear(device,shape,tensors,opts){
    const {m,k}=shape,a=tensor(tensors.a,m*k);
    return dispatch(device,shape,tensors,(dest,start,count,pitch)=>{
      if(k===pitch&&a.subarray){dest.set(a.subarray(start*k,(start+count)*k));return}
      for(let i=0;i<count;i++){
        const offset=(start+i)*k;
        for(let j=0;j<k;j++)dest[i*pitch+j]=a[offset+j];
      }
    },opts);
  }
  function dispatch(device,shape,tensors,stage,{capture=false,guard=false,stream=false,order='auto'}={},rows=device.power().rows){
    const {m,n,k,h=0,bias=h>0}=shape;
    const w=tensor(tensors.w,(h||n)*k);
    const w2=h?tensor(tensors.w2,n*h):null,b=bias?tensor(tensors.bias,h+n,32):null;
    const route=schedule(shape,rows,order);
    const out=new Int32Array(m*n),jobs=[];
    const hidden=capture&&h?new Uint8Array(m*h):null;
    let core=0,clocks=0,bytes=0,issuedMacs=0,peakInputBytes=0,filled=0;
    let retainedInputBytes=0;
    try{
      for(const {d,col,start,reuse,reuseInput,upload} of route.tasks){
        const count=d.m;
        let input;
        if(reuse)input=new Uint32Array(d.inputBytes/4);
        else{
          const weights=h?w:w.slice(col*k,(col+d.n)*k);
          const second=h?w2.slice(col*h,(col+d.n)*h):null;
          const biasSlice=bias?[...b.slice(0,h),...b.slice(h+col,h+col+d.n)]:null;
          input=D.packModel(d,{w:weights,w2:second,bias:biasSlice});
        }
        if(!reuseInput){
          peakInputBytes=Math.max(peakInputBytes,count*d.kp);
          stage(new Int8Array(input.buffer,0,count*d.kp),start,count,d.kp);
        }else retainedInputBytes+=count*d.kp;
        const q=device.run(d,input,{capture:capture?2:0,guard,reuse,reuseInput,stream,resetDevice:false});
        for(let r=0;r<count;r++){
          out.set(q.raw.subarray(r*d.pitch,r*d.pitch+d.n),(start+r)*n+col);
        }
        if(hidden){
          if(start===filled){hidden.set(q.hidden,start*h);filled+=count}
          else check(q.hidden.every((v,i)=>v===hidden[start*h+i]),'hidden panel mismatch');
        }
        jobs.push({start,col,rows:count,columns:d.n,upload,reuseInput,stats:q.stats});
        issuedMacs+=q.stats.macs;core+=q.stats.cycles;clocks+=q.stats.cold;
        bytes+=upload+q.raw.byteLength;
      }
    }finally{
      const s=device.read(4);
      if(s&1)device.command(D.command.abort);
      if(s&16)device.command(D.command.release);
    }
    check(bytes===route.traffic&&(!hidden||filled===m),'incomplete schedule');
    return {out,hidden,shape:[m,n],jobs,core,clocks,bytes,issuedMacs,peakInputBytes,
            order:route.order,retainedInputBytes,macs:m*(h?h*k+n*h:k*n)};
  }
  // A spatial tile is a group of adjacent output points. Store the union
  // of their input coordinates once and embed shifted filter rows in W.
  // This trades zero coefficients for fewer 64-byte A and Y lines. For
  // large filters, many channels or short tails, ordinary im2col can win.
  function axis(points,kernel,stride,dilation){
    const offsets=new Set();
    for(let i=0;i<points;i++)for(let j=0;j<kernel;j++)offsets.add(i*stride+j*dilation);
    return [...offsets].sort((a,b)=>a-b);
  }
  function spatialPlan(spec,options={},rows=16){
    const {batch=1,height,width,channels,outputs,kh,kw,pad=0,stride=1,dilation=1}=spec;
    check([batch,height,width,channels,outputs,kh,kw,stride,dilation].every(dim)&&
          Number.isSafeInteger(pad)&&pad>=0,'convolution dimensions');
    const oh=Math.floor((height+2*pad-dilation*(kh-1)-1)/stride)+1;
    const ow=Math.floor((width+2*pad-dilation*(kw-1)-1)/stride)+1;
    const k=kh*kw*channels,m=batch*oh*ow;
    check(dim(oh)&&dim(ow)&&dim(m)&&dim(m*outputs)&&k<=256,'empty convolution or reduction above 256');
    const {tile='auto',stream=false,order,bias=false}=options;
    let best;
    function candidate(th,tw){
      if(th*tw>1&&th*tw*outputs>128)return;
      const ys=axis(th,kh,stride,dilation),xs=axis(tw,kw,stride,dilation);
      const tk=ys.length*xs.length*channels;
      if(tk>256)return;
      const ny=Math.ceil(oh/th),nx=Math.ceil(ow/tw);
      const shape={m:batch*ny*nx,k:tk,n:th*tw*outputs,bias,relu:!!spec.relu};
      const path=schedule(shape,rows,order);
      // Estimate bounds on array issues, fabric beats and AXI service.
      // This selects a layout only. All public cycle counts come from RTL.
      let score=0;
      for(const {d,reuse,upload} of path.tasks){
        const e=D.estimate(d,rows,reuse),load=e.busReads-d.m*d.kp/64;
        const readback=d.words/4;
        const overlap=stream&&d.words>256;
        score+=64+upload/16+load+Math.max(e.issues,
          e.busReads+e.busWrites-load+(overlap?readback/4:0),overlap?readback:0)+
          (overlap?0:readback);
      }
      const work=shape.m*tk*shape.n;
      if(!best||score<best.score||(score===best.score&&work<best.work)){
        best={oh,ow,ny,nx,th,tw,ys,xs,shape,work,score};
      }
    }
    if(tile==='auto'){
      for(let th=1;th<=Math.min(8,oh);th++)for(let tw=1;tw<=Math.min(8,ow);tw++){
        if(th*tw<=16)candidate(th,tw);
      }
    }else{
      check(Array.isArray(tile)&&tile.length===2&&tile.every(d=>dim(d)&&d<=8)&&
            tile[0]*tile[1]<=16&&tile[0]<=oh&&tile[1]<=ow,'spatial tile');
      candidate(...tile);
    }
    check(best,'spatial tile exceeds N75 limits');
    return best;
  }
  // x is NHWC, w is [output, filter_row, filter_col, input]. No kernel
  // reversal. Symmetric zero padding and integer stride/dilation.
  function conv2d(device,spec,tensors,opts={}){
    const {batch=1,height,width,channels,outputs,kh,kw,pad=0,stride=1,dilation=1}=spec;
    const bias=tensors.bias!=null;
    const {rows}=device.power();
    const {oh,ow,ny,nx,th,tw,ys,xs,shape}=spatialPlan(spec,{...opts,bias},rows);
    const x=tensor(tensors.a,batch*height*width*channels);
    const filters=tensor(tensors.w,outputs*kh*kw*channels);
    if(bias)tensor(tensors.bias,outputs,32);
    const grouped=th*tw>1;
    const model=grouped?{w:new Int8Array(shape.n*shape.k),bias:bias?new Int32Array(shape.n):null}:tensors;
    if(grouped)for(let dy=0;dy<th;dy++)for(let dx=0;dx<tw;dx++){
      const base=(dy*tw+dx)*outputs;
      if(bias)model.bias.set(tensors.bias,base);
      for(let h=0;h<kh;h++)for(let w=0;w<kw;w++){
        const y=ys.indexOf(dy*stride+h*dilation),z=xs.indexOf(dx*stride+w*dilation);
        for(let f=0;f<outputs;f++){
          const dst=(base+f)*shape.k+(y*xs.length+z)*channels;
          const src=((f*kh+h)*kw+w)*channels;
          for(let c=0;c<channels;c++)model.w[dst+c]=filters[src+c];
        }
      }
    }
    function windowRows(dest,start,count,pitch){
      for(let i=0;i<count;i++){
        const sample=start+i,b=Math.floor(sample/(ny*nx));
        const y=Math.floor(sample/nx)%ny*th*stride-pad,z=sample%nx*tw*stride-pad;
        for(let h=0;h<ys.length;h++){
          const row=y+ys[h];
          if(row<0||row>=height)continue;
          for(let w=0;w<xs.length;w++){
            const col=z+xs[w];
            if(col<0||col>=width)continue;
            const p=((b*height+row)*width+col)*channels;
            const at=i*pitch+(h*xs.length+w)*channels;
            for(let c=0;c<channels;c++)dest[at+c]=x[p+c];
          }
        }
      }
    }
    const q=dispatch(device,shape,model,windowRows,opts,rows);
    const logical=batch*oh*ow,loweredBytes=logical*kh*kw*channels;
    let out=q.out;
    if(grouped){
      out=new Int32Array(logical*outputs);
      for(let b=0;b<batch;b++)for(let y=0;y<oh;y++)for(let z=0;z<ow;z+=tw){
        const row=(b*ny+Math.floor(y/th))*nx+z/tw;
        const index=row*shape.n+y%th*tw*outputs;
        out.set(q.out.subarray(index,index+Math.min(ow-z,tw)*outputs),((b*oh+y)*ow+z)*outputs);
      }
    }
    return {...q,out,shape:[batch,oh,ow,outputs],tile:[th,tw],packedShape:[shape.m,shape.k,shape.n],
            loweredBytes,macs:loweredBytes*outputs};
  }
  return {plan,schedule,spatialPlan,linear,conv2d};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=N75Tensors;
