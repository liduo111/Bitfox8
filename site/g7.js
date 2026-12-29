// Bitfox G7 assembler. All entries are single hardware instructions.
// sim/g7-check.cjs verifies the complete table against rtl/g7_isa.vh.
const G7=(()=>{
  const ops=new Map(),codes=new Map();
  for(const row of `END 00
BAR 01
FENCE 02
TRAP 03
JMP 04 pc
BZ 05 sa pc
BNZ 06 sa pc
BLT 07 sa sb pc
BGE 08 sa sb pc
NOP 09
LI 10 sd lit
ADDI 11 sd sa simm
ADD 12 sd sa sb
SUB 13 sd sa sb
MUL 14 sd sa sb
AND 15 sd sa sb
OR 16 sd sa sb
XOR 17 sd sa sb
SHL 18 sd sa shift
SHR 19 sd sa shift
SAR 1a sd sa shift
ARG 1b sd arg
WID 1c sd
NWAVE 1d sd
CLOCK 1e sd
ANY 1f sd
VID 20 vd
SPLAT 21 vd sa
VADDI 22 vd va simm
VADD 23 vd va vb
VSUB 24 vd va vb
VMUL 25 vd va vb
VMAX 26 vd va vb
VMIN 27 vd va vb
VAND 28 vd va vb
VOR 29 vd va vb
VXOR 2a vd va vb
VSHL 2b vd va shift
VSHR 2c vd va shift
VSAR 2d vd va shift
VSHX 2e vd va xor
VSEL 2f vd va vb
PEQ 30 va vb
PLT 31 va vb
PNE 32 va vb
PLE 33 va vb
VANDI 34 vd va bits
VXORI 35 vd va bits
VDOT 36 vd va vb
VRELU 37 vd va
ROA 38 vd sa
ROB 39 vd sa
LD 40 sd sa
ST 41 sd sa
ATADD 42 sd sa sb
SWAP 43 sd sa sb
VLD 44 vd sa
VLD8 45 vd sa
STV 46 vd sa sb
STP 47 vd sa sb
LDA 48 sa sb sd pitch
LDB 49 sa sb sd pitch
RDA 4a vd sa part
RDB 4b vd sa part
PACKA 4c vd sa part
PACKB 4d vd sa part
MM 4e vd sa sb width
MMA 4f vd sa sb width
VFADD 50 vd va vb
VFSUB 51 vd va vb
VFMUL 52 vd va vb
VFMA 53 vd va vb
VFMIN 54 vd va vb
VFMAX 55 vd va vb
VFEQ 56 vd va vb
VFLT 57 vd va vb
VFLE 58 vd va vb
VITOF 59 vd va
VFTOI 5a vd va
VPKH 60 vd va vb
VPKB 61 vd va vb
VLOH 62 vd va
VHIH 63 vd va
VLOB 64 vd va
VHIB 65 vd va
HMM 68 vd sa sb halfk
HMMA 69 vd sa sb halfk
BMM 6a vd sa sb halfk
BMMA 6b vd sa sb halfk`.split('\n')){
    const [name,hex,...fields]=row.split(' ');
    const item={name,opcode:parseInt(hex,16),fields};
    ops.set(name,item);codes.set(item.opcode,item);
  }
  const MAGIC=0x37474642,BASE=0x40006800;
  const hex=n=>'0x'+(n>>>0).toString(16).toUpperCase().padStart(8,'0');
  const offset={d:20,a:16,b:12};
  const validName=/^[A-Za-z_]\w*$/;
  const fault=['正常','取指越界','未知指令','无效立即数','地址或行距未对齐','共享内存越界',
               '分块尺寸或状态无效','程序执行 TRAP','超过周期预算','已中止'];
  function reject(line,why){
    const error=Error((line?'第 '+line+' 行 · ':'')+why);
    error.line=line;throw error;
  }
  function bounded(line,v,min,max,field){
    if(!Number.isSafeInteger(v)||v<min||v>max)reject(line,field+' 应在 '+min+' 到 '+max+' 之间');
    return v;
  }
  const limits={lit:[0,1048575],shift:[0,31],simm:[-2048,2047],arg:[0,7],bits:[0,4095],
                pitch:[8,128],part:[0,15],halfk:[1,64],width:[4,128],xor:[1,32]};
  function assemble(source){
    if(typeof source!=='string'||source.length>65536)reject(0,'G7 源程序上限为 64 KiB 字符');
    const labels=new Map(),defs=new Map(),records=[];
    let waves=1,budget=16777215;
    const defined=new Set();
    function number(token,line){
      if(defs.has(token))return defs.get(token);
      if(!/^-?(?:0x[\da-f]+|0b[01]+|\d+)$/i.test(token))reject(line,'无法识别常数 '+token);
      const n=token.startsWith('-')?-Number(token.slice(1)):Number(token);
      if(!Number.isSafeInteger(n))reject(line,'整数过大');
      return n;
    }
    function claim(name,line){
      if(!validName.test(name)||defined.has(name)||/^[vs]\d+$/i.test(name))
        reject(line,'无效或重复的符号 '+name);
      defined.add(name);
    }
    source.split(/\r?\n/).forEach((raw,index)=>{
      const line=index+1;
      let s=raw.split(/;|#|\/\//)[0].trim();
      if(!s)return;
      const label=s.match(/^([A-Za-z_]\w*):/);
      if(label){
        claim(label[1],line);labels.set(label[1],records.length);
        s=s.slice(label[0].length).trim();
        if(!s)return;
      }
      const m=s.match(/^(\S+)(?:\s+(.*))?$/);
      const name=m[1].toUpperCase(),args=m[2]?m[2].split(',').map(t=>t.trim()):[];
      if(name==='.CONST'){
        if(args.length!==2)reject(line,'请使用 .const NAME, VALUE');
        claim(args[0],line);defs.set(args[0],number(args[1],line));return;
      }
      if(name==='.WAVES'||name==='.BUDGET'){
        if(defined.has(name)||args.length!==1)reject(line,'无效或重复的 '+name);
        defined.add(name);
        if(name==='.WAVES')waves=bounded(line,number(args[0],line),1,4,name);
        else budget=bounded(line,number(args[0],line),1,16777215,name);
        return;
      }
      const info=ops.get(name);
      if(!info)reject(line,'未知的 G7 指令 '+name);
      if(info.fields.length!==args.length||args.some(t=>!t))
        reject(line,name+' 需要 '+info.fields.length+' 个操作数');
      if(records.length===256)reject(line,'指令存储上限为 256 个字');
      records.push({line,pc:records.length,text:s,args,info});
    });
    if(!records.length)reject(0,'没有可执行的 G7 指令');
    const words=Uint32Array.from(records,({line,args,info})=>{
      let word=info.opcode<<24;
      info.fields.forEach((field,j)=>{
        const t=args[j];
        if(/^[sv][dab]$/.test(field)){
          const m=t.match(/^([sv])(\d{1,2})$/i);
          if(!m||m[1].toLowerCase()!==field[0])reject(line,'需要 '+field[0]+'0 至 '+field[0]+'15 寄存器');
          const id=bounded(line,Number(m[2]),0,15,'寄存器编号');
          const source=['ST','STV','STP','PACKA','PACKB','LDA','LDB'].includes(info.name);
          if(field[1]==='d'&&!source&&!id)reject(line,'零寄存器只读');
          word|=id<<offset[field[1]];
        }else if(field==='pc'){
          const n=labels.has(t)?labels.get(t):number(t,line);
          word|=bounded(line,n,0,records.length-1,'跳转目标');
        }else{
          const value=bounded(line,number(t,line),...limits[field],field);
          if(field==='pitch'&&value%8)reject(line,'分块行宽需要为 8 的倍数');
          if(field==='width'&&value%4)reject(line,'点积长度需要为 4 的倍数');
          if(field==='xor'&&(value&(value-1)))reject(line,'交换间距应为 1、2、4、8、16 或 32');
          word|=value&(field==='lit'?0xfffff:0xfff);
        }
      });
      return word>>>0;
    });
    return {source,waves,budget,words,records};
  }
  function disassemble(word){
    const info=codes.get(word>>>24);
    if(!info)throw Error('未知 G7 机器码 '+hex(word));
    const values=info.fields.map(f=>{
      if(/^[sv][dab]$/.test(f))return f[0]+(word>>>offset[f[1]]&15);
      if(f==='lit')return word&1048575;
      return f==='simm'?word<<20>>20:word&4095;
    });
    return info.name+(values.length?' '+values.join(', '):'');
  }
  function listing({words,waves,budget}){
    return ['.waves '+waves,'.budget '+budget,...Array.from(words,disassemble)].join('\n');
  }
  // Little-endian image. The CRC is a host-side transport check. The
  // hardware exposes a separate readback window for all loaded words.
  function crc(data){
    let v=65535;
    for(const n of data){
      v^=n<<8;
      for(let i=0;i<8;i++)v=((v<<1)^((v&32768)?0x1021:0))&65535;
    }
    return v;
  }
  function pack({words,waves=1,budget=16777215}){
    bounded(0,waves,1,4,'waves');bounded(0,budget,1,16777215,'budget');
    const n=bounded(0,words.length,1,256,'length');
    const out=new Uint8Array(16+n*4),v=new DataView(out.buffer);
    v.setUint32(0,MAGIC,true);v.setUint16(4,n,true);v.setUint8(6,waves);v.setUint8(7,1);
    v.setUint32(8,budget,true);
    words.forEach((x,i)=>v.setUint32(12+i*4,bounded(0,x,0,0xffffffff,'word'),true));
    v.setUint32(out.length-4,crc(out.subarray(0,-4)),true);
    return out;
  }
  function unpack(bytes){
    const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    if(view.byteLength<20||view.getUint32(0,true)!==MAGIC||view.getUint8(7)!==1)
      throw Error('需要有效的 BFG7 v1 程序');
    const n=view.getUint16(4,true),waves=view.getUint8(6),budget=view.getUint32(8,true);
    if(n<1||n>256||bytes.length!==16+n*4)throw Error('BFG7 程序长度无效');
    if(view.getUint32(bytes.length-4,true)!==crc(bytes.subarray(0,-4)))throw Error('BFG7 校验失败');
    const words=Uint32Array.from({length:n},(_,i)=>view.getUint32(12+i*4,true));
    const result=assemble(listing({words,waves,budget}));
    if(!words.every((x,i)=>x===result.words[i]))throw Error('BFG7 含保留位或非标准编码');
    return result;
  }
  return {BASE,MAGIC,ops,codes,hex,fault,assemble,disassemble,listing,pack,unpack};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=G7;
