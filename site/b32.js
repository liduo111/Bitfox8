// Bitfox B32 v1. Absolute byte addresses at the assembler boundary.
// No eval or host code execution. The RTL opcodes are checked in sim/b32-check.cjs.
const B32=(()=>{
  function create(q8,system=false){
  const entries=[
    [0x00,'NOP HLT SHOW TRAP EI DI IRET'],
    [0x08,'IN OUT SIN CSRR CSRW'],
    [0x10,'ADD SUB AND OR XOR SHL SHR SAR ROR SLT SLTU MIN MAX MINU MAXU CLZ'],
    [0x20,'ADDI ANDI ORI XORI SHLI SHRI SARI RORI SLTI SLTIU LUI MOVI SEXTB SEXTH'],
    [0x30,'MUL MULH MULHU MAC DOT8 DIV DIVU REM REMU'],
    [0x40,'LB LBU LH LHU LW SB SH SW'],
    [0x50,'BEQ BNE BLT BGE BLTU BGEU JAL JALR']
  ];
  const ops=Object.create(null),names=[];
  for(const [base,group] of entries)group.split(' ').forEach((name,i)=>{ops[name]=base+i;names[base+i]=name});
  const csr=['CYCLES','RETIRED','STALLS','REDIRECTS','TIMER','STATUS','VECTOR','EPC','CAUSE','LIMIT'];
  if(q8){
    'BAR SEND WAIT FENCE QADD QSWAP QLW QSW VLX VLY VLX8 VLY8 VDOT VFIRST VSEED VREAD VOR CLIP PACK VST VBIAS VBASE VQ4'
      .split(' ').forEach((name,i)=>{ops[name]=0x58+i;names[0x58+i]=name});
    csr.push('HART','THREADS','WIDTHS','IPI');
  }
  if(system){
    for(const name of ['SVC','WFI']){ops[name]=names.length;names.push(name)}
    csr.push('SVCID','VACCESS');
  }
  const writable=id=>id===4||id===6||system&&(id===7||id===15);
  const ports=['KEY','EVENT','FRAME','HELD'];
  const alias={ZERO:0,SP:13,FP:14,LR:15};
  const hex=(n,d=8)=>'0x'+(n>>>0).toString(16).toUpperCase().padStart(d,'0');
  const literal=/^[+-]?(0x[\da-f]+|0b[01]+|\d+)$/i;
  function integer(s){
    if(!literal.test(s))return NaN;
    return (s[0]==='-'?-1:1)*Number(s.replace(/^[+-]/,''));
  }
  function assemble(source){
    if(typeof source!=='string'||source.length>1048576)throw Error('B32 源文件应小于 1 MiB');
    const symbols=new Map(),list=[];
    let line=0,entryRow=0,entryToken='0';
    function fail(why){
      const e=Error('第 '+line+' 行，'+why);e.line=line;throw e;
    }
    function check(v,min,max,msg){
      if(!Number.isSafeInteger(v)||v<min||v>max)fail(msg);
      return v;
    }
    function define(name,value){
      if(!/^[A-Z_]\w*$/.test(name)||symbols.has(name))fail('无效或重复的符号 '+name);
      symbols.set(name,value);
    }
    function count(args,n,op){if(args.length!==n)fail(op+' 需要 '+n+' 个操作数')}
    function emit(op,args,text){
      if(list.length===16384)fail('程序不能超过 16,384 个指令字');
      list.push({op,args,text,row:line,pc:list.length*4});
    }
    for(const raw of source.split(/\r?\n/)){
      line++;
      let s=raw.split(/;|#|\/\//)[0].trim().toUpperCase();
      const label=s.match(/^([A-Z_]\w*):/);
      if(label){define(label[1],list.length*4);s=s.slice(label[0].length).trim()}
      if(!s)continue;
      if(/(^,|,\s*,|,$)/.test(s))fail('空操作数');
      let [op,...args]=s.replace(/\s*,\s*/g,' ').split(/\s+/);
      if(op==='.ENTRY'){
        count(args,1,op);if(entryRow)fail('重复定义入口');
        entryRow=line;entryToken=args[0];continue;
      }
      if(op==='.EQU'){
        count(args,2,op);
        define(args[0],check(integer(args[1]),-2147483648,4294967295,'需要 32 位常量'));continue;
      }
      if(op==='LI'){
        count(args,2,op);
        const n=integer(args[1]);
        // A symbol always occupies two words, independent of forward references.
        if(Number.isInteger(n)&&n>=-524288&&n<=524287)emit('MOVI',args,s);
        else {emit('.HI',args,s);emit('.LO',args,s)}
        continue;
      }
      if(op==='MOV'){count(args,2,op);op='ADD';args.push('R0')}
      if(op==='J'||op==='CALL'){count(args,1,op);args.unshift(op==='J'?'R0':'LR');op='JAL'}
      if(op==='RET'){count(args,0,op);op='JALR';args=['R0','LR','0']}
      if(op!=='.WORD'&&!Object.hasOwn(ops,op))fail('未知的 B32 指令 '+op);
      emit(op,args,s);
    }
    if(!list.length)fail('缺少程序');
    function val(token){
      const v=symbols.has(token)?symbols.get(token):integer(token);
      if(!Number.isSafeInteger(v))fail('未知的标签或常量 '+token);return v;
    }
    function reg(s){
      if(Object.hasOwn(alias,s))return alias[s];
      if(!/^R([0-9]|1[0-5])$/.test(s))fail('需要 R0 到 R15，收到 '+s);
      return Number(s.slice(1));
    }
    const abs=s=>check(val(s),-2147483648,0xffffffff,'常量超出 32 位');
    const unsigned=(s,max)=>check(val(s),0,max,'无符号立即数超出 0 到 '+max);
    const signed=(s,bits)=>check(val(s),-(2**(bits-1)),2**(bits-1)-1,'超出有符号 '+bits+' 位')&(2**bits-1);
    function dest(s){
      const target=check(val(s),0,list.length*4-4,'目标地址不在程序内');
      if(target&3)fail('指令地址应为 4 的倍数');return target;
    }
    function encode({op,args:a,pc}){
      const [x,y,z]=a,k=ops[op],base=k<<24;
      const need=n=>count(a,n,op);
      if(op==='.WORD'){need(1);return abs(x)}
      if(op==='.HI')return (ops.LUI<<24)|(reg(x)<<20)|(abs(y)>>>16);
      if(op==='.LO')return (ops.ORI<<24)|(reg(x)<<20)|(reg(x)<<16)|(abs(y)&65535);
      if(k<=6){need(0);return base}
      const rr=()=>base|(reg(x)<<20)|(reg(y)<<16);
      if(q8&&k>=0x58){
        if(k===ops.SVC){need(1);return base|unsigned(x,255)}
        if(k===ops.WFI){need(0);return base}
        if(k===ops.BAR){need(1);return base|unsigned(x,65535)}
        if(k===ops.VQ4){
          const scale=system&&a.length===3?9-check(val(z),7,9,'VQ4 右移量应为 7..9'):0;
          need(system&&z!==undefined?3:2);const slot=unsigned(y,63);
          if(slot&3)fail('VQ4 应从四的倍数开始');
          return base|(reg(x)<<20)|(scale<<6)|slot;
        }
        if(k===ops.VST){
          need(3);const slot=unsigned(y,63),disp=val(z);
          if(disp%4)fail('VST 字节偏移应按 4 字节对齐');
          return base|((slot>>>2)<<20)|(reg(x)<<16)|((slot&3)<<14)|signed(String(disp/4),14);
        }
        if(k===ops.WAIT||k===ops.FENCE){need(0);return base}
        if(k===ops.SEND||k===ops.VOR){need(1);return base|(reg(x)<<20)}
        if(k===ops.VREAD||k===ops.VSEED||k===ops.VBIAS){need(2);return base|(reg(x)<<20)|unsigned(y,63)}
        need(3);
        if(k===ops.QLW||k===ops.QSW)return rr()|signed(z,16);
        if(k>=ops.VLX&&k<=ops.VLY8){
          const slot=unsigned(y,511),offset=val(z);
          if(offset%8)fail('向量偏移应按 8 字节对齐');
          return base|((slot>>>5)<<20)|(reg(x)<<16)|((slot&31)<<11)|signed(String(offset/8),11);
        }
        if(k===ops.VDOT||k===ops.VFIRST||k===ops.VBASE)return base|(unsigned(x,63)<<18)|(unsigned(y,511)<<9)|unsigned(z,511);
        return rr()|(reg(z)<<12);
      }
      if([ops.IN,ops.OUT,ops.CSRR,ops.CSRW].includes(k)){
        need(2);
        const options=k===ops.IN?ports:k===ops.OUT?[]:csr;
        const id=options.includes(y)?options.indexOf(y):unsigned(y,k===ops.OUT?255:options.length-1);
        if(k===ops.CSRW&&!writable(id))fail(system?'只可写 TIMER、VECTOR、EPC 和 VACCESS':'只有 TIMER 和 VECTOR 可写');
        return base|(reg(x)<<20)|id;
      }
      if([ops.CLZ,ops.SIN,ops.SEXTB,ops.SEXTH].includes(k)){need(2);return rr()}
      if(k===ops.LUI||k===ops.MOVI){need(2);return base|(reg(x)<<20)|(k===ops.LUI?unsigned(y,65535):signed(y,20))}
      if(k===ops.JAL){need(2);return base|(reg(x)<<20)|(((dest(y)-pc-4)/4)&0xfffff)}
      need(3);
      if(k>=ops.ADD&&k<ops.CLZ||k>=ops.MUL&&k<=ops.REMU)return rr()|(reg(z)<<12);
      if(k>=ops.BEQ&&k<=ops.BGEU)return rr()|(((dest(z)-pc-4)/4)&65535);
      if(k>=ops.ANDI&&k<=ops.XORI)return rr()|unsigned(z,65535);
      if(k>=ops.SHLI&&k<=ops.RORI)return rr()|unsigned(z,31);
      return rr()|signed(z,16);
    }
    const words=Uint32Array.from(list,row=>{line=row.row;return row.word=encode(row)>>>0});
    line=entryRow||1;
    return {words,entry:dest(entryToken),symbols,list};
  }
  function disassemble(word,pc=0,bytes=65536){
    const k=word>>>24,op=names[k],rd=word>>>20&15,a=word>>>16&15,b=word>>>12&15;
    const x='r'+rd,y='r'+a,z='r'+b,h=word&65535,s=word<<16>>16,t=word<<12>>12;
    const raw='.word '+hex(word);
    const jump=addr=>addr>=0&&addr<bytes?hex(addr,4):null;
    if(!op)return raw;
    if(k<=6)return (word&0xffffff)?raw:op;
    if(k===ops.IN)return (word&0xfffff)>3?raw:op+' '+x+', '+ports[h];
    if(k===ops.OUT)return (word&0xfffff)>255?raw:op+' '+x+', '+h;
    if(k===ops.CSRR||k===ops.CSRW){
      if((word&0xfffff)>=csr.length||k===ops.CSRW&&!writable(h))return raw;
      return op+' '+x+', '+csr[h];
    }
    if(k===ops.MOVI)return op+' '+x+', '+t;
    if(k===ops.LUI)return a?raw:op+' '+x+', '+hex(h,4);
    if(k===ops.JAL){
      const label=jump(pc+4+t*4);return label?op+' '+x+', '+label:raw;
    }
    const pair=op+' '+x+', '+y;
    if(q8&&k>=0x58){
      if(k===ops.SVC)return word&0xffff00?raw:op+' '+h;
      if(k===ops.WFI)return word&0xffffff?raw:op;
      if(k===ops.BAR)return word&0xff0000?raw:op+' '+h;
      if(k===ops.VQ4){
        const scale=(word>>>6)&3;
        if((word&0xfff03)||scale===3||(!system&&scale))return raw;
        return op+' '+x+', '+(h&63)+(scale?', '+(9-scale):'');
      }
      if(k===ops.VST)return op+' '+y+', '+((rd<<2)|(h>>>14))+', '+(word<<18>>16);
      if(k===ops.WAIT||k===ops.FENCE)return word&0xffffff?raw:op;
      if(k===ops.SEND||k===ops.VOR)return word&0xfffff?raw:op+' '+x;
      if(k===ops.VREAD||k===ops.VSEED||k===ops.VBIAS)return word&0xfffc0?raw:op+' '+x+', '+h;
      if(k===ops.QLW||k===ops.QSW)return pair+', '+s;
      if(k>=ops.VLX&&k<=ops.VLY8)return op+' '+y+', '+((rd<<5)|(h>>>11))+', '+(word<<21>>18);
      if(k===ops.VDOT||k===ops.VFIRST||k===ops.VBASE)return op+' '+(word>>>18&63)+', '+(word>>>9&511)+', '+(word&511);
      return word&4095?raw:pair+', '+z;
    }
    if([ops.CLZ,ops.SIN,ops.SEXTB,ops.SEXTH].includes(k))return h?raw:pair;
    if(k>=ops.ADD&&k<ops.CLZ||k>=ops.MUL&&k<=ops.REMU)return word&4095?raw:pair+', '+z;
    if(k>=ops.BEQ&&k<=ops.BGEU){
      const label=jump(pc+4+s*4);return label?pair+', '+label:raw;
    }
    if(k>=ops.ANDI&&k<=ops.XORI)return pair+', '+hex(h,4);
    if(k>=ops.SHLI&&k<=ops.RORI&&h>31)return raw;
    return pair+', '+s;
  }
  function listing({words,entry=0}){
    return ['.entry '+hex(entry,4),...Array.from(words,(w,i)=>disassemble(w,i*4,words.length*4))].join('\n');
  }

  const MAGIC=0x32584642,BASE=0x40005000;
  function crcStep(c,v){
    for(let j=31;j>=0;j--){
      const bit=(c>>>15)^(v>>>j&1);
      c=((c<<1)&65535)^(bit?0x1021:0);
    }
    return c;
  }
  function image({words,entry=0,crc,header}){
    if(!words||!Number.isInteger(words.length)||words.length<1||words.length>16384)
      throw Error('BFX2 程序长度必须在 1 至 16,384 个指令字之间');
    if(!Number.isInteger(entry)||entry<0||entry>=words.length*4||(entry&3))
      throw Error('BFX2 入口地址无效');
    const meta=((entry<<16)|words.length)>>>0;
    let check=crcStep(65535,meta);
    for(const word of words){
      if(!Number.isInteger(word)||word<0||word>0xffffffff)throw Error('BFX2 指令超出 32 位范围');
      check=crcStep(check,word);
    }
    if((crc!==undefined&&crc!==check)||(header!==undefined&&header!==meta))throw Error('BFX2 镜像校验失败');
    return {words:Uint32Array.from(words),entry,header:meta,crc:check};
  }
  function pack(program){
    const {words,header,crc}=image(program);
    const v=new DataView(new ArrayBuffer(12+words.length*4));
    v.setUint32(0,MAGIC,true);v.setUint32(4,header,true);v.setUint32(8,crc,true);
    words.forEach((w,i)=>v.setUint32(12+4*i,w,true));
    return new Uint8Array(v.buffer);
  }
  function unpack(bytes){
    const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    if(v.byteLength<16||v.getUint32(0,true)!==MAGIC)throw Error('请打开 B32 的 BFX2 程序');
    const header=v.getUint32(4,true),n=header&65535,crc=v.getUint32(8,true);
    if(n>16384||v.byteLength!==12+n*4)throw Error('BFX2 文件长度不正确');
    return image({words:Uint32Array.from({length:n},(_,i)=>v.getUint32(12+i*4,true)),entry:header>>>16,header,crc});
  }
  return {assemble,disassemble,listing,ops,names,hex,image,pack,unpack,BASE,MAGIC};
  }
  return {...create(false),quad:create(true),system:create(true,true)};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=B32;
