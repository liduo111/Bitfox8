// Word addresses, not byte addresses. The default assembler remains the
// 256-word tool for the original seven cartridges and compatibility tests.
const BFMachine=(()=>{
  const classic={
    NOP:0,LDI:1,LDA:2,STA:3,LDX:4,STX:5,TAX:6,TXA:7,INX:8,DEX:9,
    ADDI:16,ADD:17,SUBI:18,SUB:19,ANDI:20,ORI:21,XORI:22,XOR:23,SHL:24,SHR:25,CMPI:26,CMP:27,
    JMP:32,JZ:33,JNZ:34,JC:35,JNC:36,SHOW:48,HLT:49
  };
  const extended={
    ...classic,LIX:10,XCHG:11,ADDX:12,SUBX:13,CMPX:14,MULX:15,
    ADCI:28,SBCI:29,MULI:30,NEG:31,
    LSL:37,LSR:38,ASR:39,MINI:40,MAXI:41,NOT:42,CLC:43,SEC:44,ROLC:45,RORC:46,BITI:47,
    RET:50,TRAP:51,LDF:64,STF:65,ADDF:66,SUBF:67,CMPF:68,ANDF:69,ORF:70,XORF:71,
    ADCF:72,SBCF:73,MULF:74,MINF:75,MAXF:76,RSUBF:77,INC:78,DEC:79,
    LDFX:80,STFX:81,ADDTO:82,SUBFROM:83,STZ:84,LXF:85,SXF:86,ADCTO:87,BITF:88,CHECK:89,
    SET:96,BUMP:112,JMP:128,JZ:144,JNZ:160,JC:176,JNC:192,CALL:208,JHI:224,JLS:240
  };
  const noArg=new Set(('NOP TAX TXA INX DEX SHL SHR SHOW HLT XCHG ADDX SUBX CMPX MULX '+
                       'NEG NOT CLC SEC ROLC RORC RET TRAP').split(' '));
  const io={KEY:240,AUTO:241,SIN:242,BANK:243,PREF:244,EVENT:245,LAST:246,DRAW:247,
            PTR0:248,PTR1:249,PTR2:250,PTR3:251,DATA0:252,DATA1:253,DATA2:254,DATA3:255};
  const sinROM=Uint8Array.from({length:256},(_,i)=>Math.round(127.5+127.5*Math.sin(i*Math.PI/128)));
  function assemble(source,{wide=false}={}){
    const ops=wide?extended:classic,size=wide?4096:256;
    const symbols=new Map(Object.entries(io)),list=[],rom=new Uint16Array(size);
    const fail=(i,why)=>{
      const error=Error('第 '+i+' 行，'+why);
      error.line=i;
      throw error;
    };
    if(source.length>262144)fail(1,'汇编源码太长');
    source.split(/\r?\n/).forEach((line,row)=>{
      let s=line.split(';')[0].trim().toUpperCase();
      const label=s.match(/^([A-Z_]\w*):/);
      if(label){
        if(symbols.has(label[1]))fail(row+1,'名称重复 '+label[1]);
        symbols.set(label[1],list.length);s=s.slice(label[0].length).trim();
      }
      if(!s)return;
      const [op,...args]=s.replace(/\s*,\s*/g,' ').split(/\s+/);
      if(!Object.hasOwn(ops,op))fail(row+1,'未知指令 '+op);
      const count=noArg.has(op)?0:op==='SET'||op==='BUMP'?2:1;
      if(args.length!==count)fail(row+1,'请检查 '+op+' 的参数');
      if(list.length>=size)fail(row+1,'程序超过 '+size+' 条指令');
      list.push({op,arg:args[0],args,row:row+1,text:s});
    });
    if(!list.length)fail(1,'程序为空');
    list.forEach(({op,args,row},i)=>{
      function resolve(s,max){
        let n;
        if(symbols.has(s))n=symbols.get(s);
        else if(/^\$[0-9A-F]+$/.test(s))n=parseInt(s.slice(1),16);
        else if(/^(\d+|0X[0-9A-F]+|0B[01]+)$/.test(s))n=Number(s);
        else return fail(row,'未定义的符号 '+s);
        if(n>max)fail(row,'参数 '+s+' 超过上限 '+max);
        return n;
      }
      const code=ops[op];
      let arg=0;
      if(code>=128)arg=resolve(args[0],list.length-1);
      else if(args.length===2)arg=(resolve(args[0],15)<<8)|resolve(args[1],255);
      else if(args.length)arg=resolve(args[0],code>=64&&code<=88?239:code>=37&&code<=39?7:255);
      rom[i]=(code<<8)|arg;
    });
    return {list,rom,symbols,words:rom.slice(0,list.length)};
  }
  const inverse=new Map([...Object.entries(classic),...Object.entries(extended)].map(([k,v])=>[v,k]));
  function disassemble(word){
    const code=word>>>8,k=word&255;
    const hex=(v,n=2)=>'$'+v.toString(16).padStart(n,'0').toUpperCase();
    if(code>=128)return inverse.get(code&240)+' '+hex(word&4095,3);
    if(code>=96)return inverse.get(code&240)+' '+hex(code&15)+', '+hex(k);
    const op=inverse.get(code);
    if(!op)return '??? '+hex(word,4);
    return noArg.has(op)?op:op+' '+hex(k);
  }
  return {assemble,sinROM,io,classic,extended,disassemble};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=BFMachine;
