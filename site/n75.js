// N75 ABI 1. Pure descriptor construction, tensor packing and a scalar
// oracle. No timing model here. The accelerator is rtl/bf_n75*.v.
const N75=(()=>{
  const BASE=0x40006400,ID=0x4e373501;
  const command={start:1,ack:2,abort:4,claim:8,release:16,reuse:32};
  const fields='cycles issues tiles reads writes waits overlap preload starved blocked second quantized highWater busReads busWrites'.split(' ');
  const ceil=(n,q)=>Math.ceil(n/q)*q;
  function check(ok,text){if(!ok)throw Error('N75 · '+text)}
  const integer=(x,min,max)=>Number.isInteger(x)&&x>=min&&x<=max;
  // B is output-major. A dense row and a first-layer weight row have
  // the same 64-byte pitch. Padded hidden channels precede layer two.
  function layout({m,k,n,h=0,shift=0,bias=h>0,relu=false,irq=false,digit=false,budget=0xffffff}){
    check(integer(m,1,4096)&&integer(k,1,256)&&integer(n,1,128)&&integer(h,0,64),'shape');
    check(integer(shift,0,h?30:0)&&integer(budget,1,0xffffff),'shift / budget');
    const hp=ceil(h,8),kp=ceil(k,64),pitch=digit?12:ceil(n,16);
    check(hp+ceil(n,8)<=128,'weight groups');
    if(digit)check(m<=2000&&k===64&&n===10&&h===24&&shift===9&&bias&&!relu,'BXF9 layout');
    const a=digit?2048:0,w=digit?0:m*kp,w2=digit?1552:w+hp*kp;
    const b=digit?1792:w+(h?hp*kp+n*64:n*kp);
    const y=digit?131072:b+(bias?ceil(hp+n,16)*4:0);
    const inputBytes=digit?2048+m*64:y,words=m*pitch;
    check(inputBytes<=y&&y+4*words<=262144,'XMEM capacity');
    const flags=+digit+2*(!!bias)+4*(!!relu)+8*(!!irq)+256*shift;
    const regs=[flags,k*65536+m,h*65536+n,a,w,bias?b:0,y,budget];
    const macs=m*(h?k*h+h*n:k*n);
    return {m,k,n,h,shift,bias,relu,digit,irq,a,w,w2,b,y,kp,hp,pitch,flags,regs,
            inputBytes,words,macs,budget};
  }
  const digits=(m,options={})=>layout({...options,m,k:64,n:10,h:24,shift:9,bias:true,relu:false,digit:true});
  const matrix=(options={})=>layout({...options,m:128,k:128,n:128,h:0,shift:0,bias:false,relu:false,digit:false});
  function copyRows(bytes,data,offset,height,width,pitch){
    check(data?.length===height*width&&data.every(v=>integer(v,-128,127)),'INT8 tensor');
    if(width===pitch){bytes.set(data,offset);return}
    for(let i=0;i<height;i++){
      const start=i*width,end=start+width;
      bytes.set(data.subarray?data.subarray(start,end):data.slice(start,end),offset+i*pitch);
    }
  }
  // Leave A zeroed so the tensor planner can write convolution windows
  // directly into their DMA layout without a second, full im2col buffer.
  function packModel(d,{w,w2,bias}){
    check(!d.digit,'use FabricRuns.batchInput for BXF9');
    const words=new Uint32Array(d.inputBytes/4),bytes=new Int8Array(words.buffer);
    copyRows(bytes,w,d.w,d.h||d.n,d.k,d.kp);
    if(d.h)copyRows(bytes,w2,d.w2,d.n,d.h,64);
    if(d.bias){
      check(bias?.length===d.h+d.n&&bias.every(v=>integer(v,-2147483648,2147483647)),'INT32 bias');
      words.set(bias.slice(0,d.h),d.b/4);
      words.set(bias.slice(d.h),d.b/4+d.hp);
    }
    return words;
  }
  function pack(d,tensors){
    const words=packModel(d,tensors);
    copyRows(new Int8Array(words.buffer),tensors.a,d.a,d.m,d.k,d.kp);
    return words;
  }
  function reference(d,words){
    check(!d.digit&&words.byteLength===d.inputBytes,'input length');
    const bytes=new Int8Array(words.buffer,words.byteOffset,words.byteLength);
    const hidden=new Uint8Array(d.m*d.h),out=new Int32Array(d.words);
    const bias=i=>d.bias?words[d.b/4+i]|0:0;
    for(let row=0;row<d.m;row++){
      const sample=bytes.subarray(d.a+row*d.kp,d.a+row*d.kp+d.k);
      for(let j=0;j<d.h;j++){
        let s=bias(j);
        for(let i=0;i<d.k;i++)s+=sample[i]*bytes[d.w+j*d.kp+i];
        hidden[row*d.h+j]=Math.max(0,Math.min(127,(s+(d.shift?2**(d.shift-1):0)|0)>>d.shift));
      }
      for(let j=0;j<d.n;j++){
        let s=bias(d.hp+j);
        if(d.h)for(let i=0;i<d.h;i++)s+=hidden[row*d.h+i]*bytes[d.w2+64*j+i];
        else for(let i=0;i<d.k;i++)s+=sample[i]*bytes[d.w+j*d.kp+i];
        out[row*d.pitch+j]=d.relu?Math.max(0,s|0):s;
      }
    }
    return {out,hidden};
  }
  function estimate(d,rows=16,warm=false){
    const blocks=Math.ceil(d.m/rows),ng=Math.ceil(d.n/8),hg=d.hp/8;
    const issues=blocks*(Math.ceil(d.k/8)*(hg||ng)+hg*ng);
    const tiles=blocks*(ng+hg),second=blocks*hg*ng,quantized=blocks*hg*rows/4;
    const input=d.m*d.kp+(warm?(d.digit?64:0):d.inputBytes-d.m*d.kp-(d.digit?64:0));
    const reads=input/16,writes=d.words/4;
    return {issues,tiles,second,quantized,reads,writes,busReads:reads/4,busWrites:Math.ceil(writes/4)};
  }
  // A plain Fox 2 host. Upload the input to XMEM before calling main.
  // Keep the CPU in polling mode. No interrupt handler is installed.
  function host(d){
    return ['// N75 ABI 1. Upload '+d.inputBytes+' bytes at XMEM offset 0.',
      '// Read back '+d.words+' words at byte offset '+d.y+'.','use fabric;',
      'u32 elapsed @ 0;','void main() {','    npu_begin('+(d.flags&~8)+', '+d.budget+');',
      '    npu_shape('+[d.m,d.k,d.h,d.n].join(', ')+');',
      '    npu_buffers('+d.regs.slice(3,7).join(', ')+');',
      '    npu_launch();','    elapsed = npu_wait();','    npu_release();','}',''].join('\n');
  }
  return {BASE,ID,command,fields,layout,matrix,digits,pack,packModel,reference,estimate,host};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=N75;
