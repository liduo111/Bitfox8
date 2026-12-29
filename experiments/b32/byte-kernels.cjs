// Two reproducible v6.5.0 baselines for the B32 race benchmark. Both
// run on the real 8-bit netlist, with their own weights and signed sums.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const P=require('../../site/program.js'),M=require('../../site/machine.js'),D=require('../../site/driver.js');
const weights=require('../driver/driver.json');
const game=require('../../site/fox.js').compile(fs.readFileSync(path.join(__dirname,'../../site/ridge.fox'),'utf8'));
assert.equal(P.image(game.words).crc,0xbd12);
const hex=(x,n=2)=>'$'+x.toString(16).toUpperCase().padStart(n,'0');
function make(kind){
  const stream=kind==='stream',source=[];
  const put=(...lines)=>source.push(...lines.flat());
  // Preserve the game's $00..$24. Keep its end state ($0E) clear.
  // $2F is a local pad, $30 inputs, $40 hidden, $50 signed results.
  // $60..$63 accumulator, $64..$6F temporaries.
  const label=i=>'GAME_'+i.toString(16).toUpperCase();
  const S=0x60,W=0x64,X=0x65,LO=0x66,HI=0x67,SIGN=0x68,ROW=0x69,BEST=0x6A,TMP=0x6B;
  put('; Bitfox 8 v6.5.0 CPU benchmark / '+kind,
      '; $2F local KEY bits, $30 inputs, $40 hidden, $50 four little-endian i32 logits.',
      '; $60 signed sum, $64..$6B scratch. Stream owns shared SRAM bytes 0..271.');
  if(stream){
    put('; Write the ordinary 272-byte model once via the CPU MMIO window.',
      'LDI 16','STA PTR3','LDI 0','STA PTR2','STA PTR1');
    const params=D.pack(weights);
    for(let a=0;a<272;a+=4){
      if(a===256)put('LDI 1','STA PTR1');
      put('LDI '+(a&255),'STA PTR0');
      for(let i=0;i<4;i++)put('LDI '+params.getUint8(a+i),'STA DATA'+i);
    }
  }
    // Rebind only the steering/boost controls. Keep the first update
  // at neutral and run one complete neural decision after each SHOW.
  let keys=0,pilots=0,loops=0;
  const labels=new Set();
  const lines=Array.from(game.words,(word,i)=>{
    let s=M.disassemble(word);
    if((word>>12)>=8){labels.add(word&4095);s=s.split(' ')[0]+' '+label(word&4095)}
    if(s==='LDA $F0'){keys++;s='LDF $2F'}
    if(s==='LDA $F1'){pilots++;s='LDI 0'}
    if(i>0&&game.words[i-1]===0x3000){loops++;s='CALL THINK\nRETURN_TO_GAME:\n'+s}
    return s;
  });
  assert.deepEqual([keys,pilots,loops],[4,1,1]);
  put('; Original compiled game with local pad input. The first update is neutral.');
  lines.forEach((s,i)=>{if(labels.has(i))put(label(i)+':');put(s)});
  put('THINK:','; Read the preceding frame, preserving signed INT8 features.',
      'LDF $02','LSL 1','STF $30','LDF $04','LSL 1','STF $31',
      'LDF $03','XORI 128','STF $32','LDF $08','LSL 3','STF $33',
      'LDF $07','SUBI 6','MULI 6','STF $34',
      'LDF $09','XORI 128','ASR 2','STF $35',
      'LDF $0A','SUBI 24','LSL 1','STF $36','LDF $06','LSL 1','STF $37');
  function activate(tag){
    // The accumulator already contains rounding +32. Clamp, then >>6.
    put('LDF $63','BITI 128','JNZ OFF_'+tag,'ORF $62','JNZ ON_'+tag,
      'LDF $61','CMPI 32','JC ON_'+tag,'LSL 2','STF '+TMP,
      'LDF $60','LSR 6','ORF '+TMP,'JMP HOLD_'+tag,
      'OFF_'+tag+':','LDI 0','JMP HOLD_'+tag,'ON_'+tag+':','LDI 127','HOLD_'+tag+':');
  }
  put('NETWORK:');
  if(stream){
    // Full dense model from shared SRAM. Never assume zeros or a sign.
    for(const layer of [1,2]){
      const first=layer===1,N=first?8:16;
      put('STZ '+ROW,'LAYER_'+layer+':','LDI '+(first?0:1),'STA PTR1',
        'LDF '+ROW,'LSL 2','ADDI '+(first?192:0),'STA PTR0');
      for(let j=0;j<4;j++)put('LDA DATA'+j,'STF '+(S+j));
      if(first)put('LDI 32','ADDTO 96','LDI 0','ADCTO 97','LDI 0','ADCTO 98','LDI 0','ADCTO 99');
      else put('LDI 0','STA PTR1');
      for(let i=0;i<N;i++){
        if(i%4===0)put('LDF '+ROW,'LSL '+(first?3:4),'ADDI '+((first?0:128)+i),'STA PTR0');
        put('LDA DATA'+i%4,'STF '+W,'LDF '+hex((first?48:64)+i),'CALL MAC');
      }
      if(first){
        activate('ROW');put('LXF '+ROW,'STFX $40');
      }else{
        put('LDF '+ROW,'LSL 2','TAX');
        for(let j=0;j<4;j++)put('LDF '+(S+j),'STFX '+hex(80+j));
      }
      put('INC '+ROW,'CMPI '+(first?16:4),'JNC LAYER_'+layer);
    }
  }else{
    // Fixed coefficients. Make products nonnegative by shifting signed
    // inputs and complementing bytes with negative weights. Account for
    // both changes in the bias. Every carry still propagates over 32 bits.
    for(let i=48;i<56;i++)put('LDF '+i,'XORI 128','STF '+i);
    for(const layer of [1,2]){
      const first=layer===1;
      weights['w'+layer].forEach((row,out)=>{
        const bias=weights['b'+layer][out]+(first?32:0)
          -row.reduce((v,w)=>v+(first?128*w:0)+(w<0?-255*w:0),0);
        put('; Layer '+layer+' row '+out);
        for(let j=0;j<4;j++)put('LDI '+((bias>>>(8*j))&255),'STF '+(S+j));
        row.forEach((w,i)=>{
          if(!w)return;
          put('LDF '+hex((first?48:64)+i));
          if(w<0)put('NOT');
          put(Math.abs(w)===1?'LIX 0':'MULI '+Math.abs(w),'ADDTO 96','TXA','ADCTO 97',
             'LDI 0','ADCTO 98','LDI 0','ADCTO 99');
        });
        if(first){activate('N'+out);put('STF '+hex(64+out))}
        else for(let j=0;j<4;j++)put('LDF '+(S+j),'STF '+hex(80+out*4+j));
      });
    }
  }
  put('POLICY:','; Maximum signed steering score, keeping first on ties.',
    'LDI 1','STF $2F','STZ '+BEST);
  for(const offset of [4,8]){
    put('LXF '+BEST);
    for(let i=3;i>=0;i--){
      if(i===3)put('LDFX $53','XORI 128','STF '+TMP,'LDF '+hex(83+offset),'XORI 128','CMPF '+TMP);
      else put('LDFX '+hex(80+i),'STF '+TMP,'LDF '+hex(80+offset+i),'CMPF '+TMP);
      put('JNC KEEP_'+offset,'JNZ PICK_'+offset);
    }
    put('JMP KEEP_'+offset,'PICK_'+offset+':','LDI '+offset,'STF '+BEST,
        'LDI '+(offset===4?0:2),'STF $2F','KEEP_'+offset+':');
  }
  put('; Signed score 4 must be strictly positive for boost.',
      'LDF $5F','BITI 128','JNZ DONE','ORF $5E','ORF $5D','ORF $5C','JZ DONE',
      'LDF $2F','ORI 4','STF $2F','DONE:','RET');
  if(stream)put('MAC:','; int8 x int8 -> signed high byte correction, then int32 carry chain.',
    'STF '+X,'MULF '+W,'STF '+LO,'SXF '+HI,
    'LDF '+X,'BITI 128','JZ X_OK','LDF '+W,'SUBFROM '+HI,
    'X_OK:','LDF '+W,'BITI 128','JZ W_OK','LDF '+X,'SUBFROM '+HI,
    'W_OK:','LDF '+HI,'ASR 7','STF '+SIGN,'LDF '+LO,'ADDTO 96',
    'LDF '+HI,'ADCTO 97','LDF '+SIGN,'ADCTO 98','LDF '+SIGN,'ADCTO 99','RET');
  const asm=source.join('\n')+'\n',build=M.assemble(asm,{wide:true}),pkg=P.image(build.words);
  return {asm,build,pkg};
}
module.exports=make;
