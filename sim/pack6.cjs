// Interleave existing RGB565 backgrounds into four synchronous 32-bit banks.
// A single address selects eight neighbors. Small images remain half size.
const fs=require('node:fs');
const words=[];
for(const [file,count] of [['backdrops',76800],['moon',61440],['scenes',122880]]){
  const lines=fs.readFileSync('rtl/'+file+'.mem','utf8').trim().split(/\s+/);
  if(lines.length!==count||lines.some(l=>!/^[0-9a-fA-F]{4}$/.test(l)))throw Error('texture '+file);
  for(const word of lines)words.push(word);
}
// Model-independent studio backdrop. Half-resolution texture in the same
// banks as the cartridge backgrounds. No model silhouette is baked in.
function pack(r,g,b){
  const c=v=>Math.max(0,Math.min(255,Math.round(v)));
  return ((c(r)>>3)*2048+(c(g)>>2)*32+(c(b)>>3)).toString(16).padStart(4,'0');
}
for(let y=0;y<96;y++)for(let x=0;x<160;x++){
  const dx=x-80,dy=y-48;
  const a=Math.exp(-(dx*dx/2600+dy*dy/1800));
  let r=10+17*a,g=18+48*a,b=32+67*a;
  if(y<73){
    const star=(Math.imul(x+181*y,2654435761)>>>23);
    if(star===87||star===302){r+=60;g+=75;b+=90;}
    if(Math.abs(dx)%12===0&&Math.abs(dy)%12===0){r+=18;g+=21;b+=23;}
  }else{
    const d=y-73;
    const line=(d===0||d===3||d===8||d===15||d===22||Math.abs(dx/(.75+d*.05)-Math.round(dx/(.75+d*.05)/13)*13)<.65);
    const shadow=Math.exp(-(dx*dx/800+(y-86)**2/13));
    r=10+(line?6:0);g=23+14*a+(line?18:0);b=39+20*a+(line?27:0);
    r*=1-shadow*.9;g*=1-shadow*.85;b*=1-shadow*.8;
  }
  words.push(pack(r,g,b));
}
function table(file,count,width,fn){
  const values=Array.from({length:count},(_,i)=>fn(i).toString(16).padStart(width,'0'));
  fs.writeFileSync('rtl/'+file+'.mem',values.join('\n')+'\n');
}
table('rot6',256,3,i=>Math.round(Math.sin(i*2*Math.PI/256)*256)&1023);
table('inv6',512,4,i=>Math.min(65535,Math.round(65536/(512-i))));
function interleave(name,data){
  for(let lane=0;lane<4;lane++){
    const pairs=[];
    for(let i=2*lane;i<data.length;i+=8)pairs.push(data[i+1]+data[i]);
    fs.writeFileSync('rtl/'+name+'_'+lane+'.mem',pairs.join('\n')+'\n');
  }
}
for(const [r,g,b] of require('./horizon.cjs')())words.push(pack(r,g,b));
interleave('tex6',words);
const sprites=fs.readFileSync('rtl/sprites.mem','utf8').trim().split(/\s+/);
if(sprites.length!==16384||sprites.some(v=>!/^[0-9a-fA-F]{4}$/.test(v)))throw Error('sprite data');
interleave('spr6',sprites);
