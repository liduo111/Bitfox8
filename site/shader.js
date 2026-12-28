// Bitfox fragment assembler. No pixel operations run in this file.
const ShaderISA=(()=>{
  const ops='NOP MOV ADD SUB MUL MAD MIX GAIN MIN MAX DIF XOR AND INV SWAP STEP'.split(' ');
  const sources='A B IN K X Y T WAVE LUMA LIGHT GRAIN WHITE BLACK RED GREEN BLUE'.split(' ');
  const tests='ALL FG BG ODD EVEN BRIGHT DARK CHECK'.split(' ');
  const presets=[
    ['identity','原色','; A 初值为原图，直接输出'],
    ['neon','霓虹夜航','MUL A LUMA #6447EB\nMAD A GREEN #04C9BA\nMAD A RED #E93484\n@FG MIX A A IN 176'],
    ['ember','琥珀余晖','MUL A LUMA #FFB452\nMAD A RED #A33810\n@DARK ADD A A #1C102F\n@FG MIX A A IN 150'],
    ['ice','冰蓝扫描','MUL A LUMA #42CFED\nADD A A #061933\n@BRIGHT GAIN A A #B2D6DC\n@ODD MUL A A #ACCDDE'],
    ['pulse','极光脉冲','MUL B WAVE #14794C\nMUL A IN #769BD9\nMAD A LUMA #06A9BE\n@BG ADD A A B\n@FG MIX A A IN 183\n@ODD MUL A A #A9B5D3\nGAIN A A LIGHT\nADD A A #070C1A'],
    ['film','旧胶片','MUL A LUMA #F4E1BE\nMUL B GRAIN #181514\nADD A A B\nGAIN A A LIGHT\nMIX A A IN 52\nADD A A #0E0B10'],
    ['mask','前景分层','@BG MOV A #102436\n@FG MOV A #79FAD3']
  ];
  function compile(text){
    const words=[],lines=[];
    if(text.length>4096)throw Error('程序文本过长');
    text.split(/\r?\n/).forEach((line,n)=>{
      const error=reason=>{throw Error('第 '+(n+1)+' 行 · '+reason)};
      const clean=line.split(';')[0].trim().toUpperCase();
      if(!clean)return;
      if(words.length>=8)error('最多 8 条指令');
      const args=clean.replaceAll(',',' ').split(/\s+/);
      const pred=args[0].startsWith('@')?tests.indexOf(args.shift().slice(1)):0;
      if(pred<0)error('未知条件，试试 @FG 或 @DARK');
      const op=ops.indexOf(args.shift());
      if(op<0)error('未知指令');
      const arity=op===0?0:[1,13,14].includes(op)?2:op===6?4:3;
      if(args.length!==arity)error(ops[op]+' 需要 '+arity+' 个参数');
      if(op&&!['A','B'].includes(args[0]))error('目标寄存器只能是 A 或 B');
      let literal;
      const src=s=>{
        if(/^#[0-9A-F]{6}$/.test(s)||/^0X[0-9A-F]{4}$/.test(s)){
          if(op===6)error('MIX 的立即数用于权重，请先用 MOV 装入颜色');
          const v=s[0]==='#'?parseInt(s.slice(1),16):parseInt(s,16);
          const k=s[0]==='#'?((v>>8)&0xf800)|((v>>5)&0x7e0)|((v>>3)&31):v;
          if(literal!==undefined&&k!==literal)error('每条指令最多一个颜色常量');
          literal=k;return 3;
        }
        const idx=sources.indexOf(s);
        if(idx<0||idx===3)error('未知数据源 '+s+'，颜色请用 #RRGGBB');
        return idx;
      };
      const l=arity?src(args[1]):0,r=arity>=3?src(args[2]):0;
      if(op===6){
        if(!/^\d{1,3}$/.test(args[3])||Number(args[3])>255)error('MIX 权重范围 0–255');
        literal=Number(args[3]);
      }
      words.push(((op<<28)|((args[0]==='B'?1:0)<<27)|(l<<23)|(r<<19)|(pred<<16)|(literal||0))>>>0);
      lines.push(clean);
    });
    return {words,lines};
  }
  return {ops,sources,tests,presets,compile};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=ShaderISA;
