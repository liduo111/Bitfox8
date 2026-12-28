// Interleave existing RGB565 backgrounds into four synchronous 32-bit banks.
// A single address selects eight neighbors. Small images remain half size.
const fs=require('node:fs');
const words=[];
for(const [file,count] of [['backdrops',76800],['moon',61440],['scenes',122880]]){
  const lines=fs.readFileSync('rtl/'+file+'.mem','utf8').trim().split(/\s+/);
  if(lines.length!==count||lines.some(l=>!/^[0-9a-fA-F]{4}$/.test(l)))throw Error('texture '+file);
  for(const word of lines)words.push(word);
}
for(let lane=0;lane<4;lane++){
  const pairs=[];
  for(let i=2*lane;i<words.length;i+=8)pairs.push(words[i+1]+words[i]);
  fs.writeFileSync('rtl/tex6_'+lane+'.mem',pairs.join('\n')+'\n');
}
