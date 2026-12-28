const ISA={NOP:0,LDI:1,LDA:2,STA:3,LDX:4,STX:5,TAX:6,TXA:7,INX:8,DEX:9,
  ADDI:16,ADD:17,SUBI:18,SUB:19,ANDI:20,ORI:21,XORI:22,XOR:23,SHL:24,SHR:25,CMPI:26,CMP:27,
  JMP:32,JZ:33,JNZ:34,JC:35,JNC:36,SHOW:48,HLT:49};
const noArg=new Set('NOP TAX TXA INX DEX SHL SHR SHOW HLT'.split(' '));
const hex=(n,k=2)=>n.toString(16).toUpperCase().padStart(k,'0');
const sinROM=Uint8Array.from({length:256},(_,i)=>Math.round(127.5+127.5*Math.sin(i*Math.PI/128)));
function assemble(source){
  const symbols=new Map([['KEY',240],['AUTO',241],['SIN',242]]),list=[],rom=new Uint16Array(256);
  const fail=(i,why)=>{throw Error('第 '+i+' 行，'+why)};
  source.split(/\r?\n/).forEach((line,row)=>{
    let s=line.split(';')[0].trim().toUpperCase(); if(!s)return;
    const label=s.match(/^([A-Z_]\w*):/);
    if(label){
      if(symbols.has(label[1]))fail(row+1,'名称重复 '+label[1]);
      symbols.set(label[1],list.length);s=s.slice(label[0].length).trim();
    }
    if(!s)return;
    const [op,arg,extra]=s.split(/\s+/);
    if(!Object.hasOwn(ISA,op))fail(row+1,'未知指令 '+op);
    if(extra!==undefined || noArg.has(op)!==(arg===undefined))fail(row+1,'请检查 '+op+' 的参数');
    if(list.length>=256)fail(row+1,'程序超过 256 条指令');
    list.push({op,arg,row:row+1,text:s});
  });
  if(!list.length)throw Error('程序为空');
  list.forEach(({op,arg,row},i)=>{
    let n=0;
    if(arg!==undefined) {
      if(symbols.has(arg))n=symbols.get(arg);
      else if(/^\$[0-9A-F]+$/.test(arg))n=parseInt(arg.slice(1),16);
      else if(/^\d+$/.test(arg))n=Number(arg);
      else fail(row,'未定义的符号 '+arg);
      if(n>255)fail(row,'操作数超过 255');
    }
    rom[i]=(ISA[op]<<8)|n;
  });
  return {list,rom};
}
class Console8 {
  constructor(source) {
    Object.assign(this,assemble(source));
    this.cpu=new BFCore();this.ram=new Uint8Array(256);
    this.frame=0; this.auto=true; this.keys=0; this.last=0;this.wait=0;
    this.pendingKeys=0;this.keysSeen=0;
    this.read=p=>{
      if(p===240){this.keysSeen|=this.pendingKeys;return this.keys|this.pendingKeys}
      return p===241?Number(this.auto):p===242?sinROM[this.cpu.x]:this.ram[p]
    };
    this.latched=new Uint8Array(256);
    this.prev=new Uint8Array(256);
  }
  tick(){
    const c=this.cpu;
    this.last=c.pc;
    c.clock(this.rom[c.pc],this.read);
    if(c.we && (c.addr<240||c.addr>242))this.ram[c.addr]=c.dout;
    if(c.show){
      this.frame++;this.wait=0;
      this.pendingKeys&=~this.keysSeen;this.keysSeen=0;
      this.prev.set(this.latched);this.latched.set(this.ram);
    } else this.wait++;
    return c.show;
  }
}
