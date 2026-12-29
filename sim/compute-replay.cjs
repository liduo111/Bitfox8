// Each row supplies the same memory, program, args, measured counters and
// independently checked results to the Verilator AXI host in nativeg7.cpp.
const fs=require('node:fs'),assert=require('node:assert/strict');
const G=require('../site/g7.js');
function replay(name){
  const rows=[];
  function add(k,args,input,offset,output,stats,fp,record){
    assert(!(offset%16||input.length%4||output.length%4));
    const bytes=G.pack({...k,waves:stats.waves});
    const code=new Uint32Array(bytes.buffer,bytes.byteOffset,bytes.length/4);
    const packs=record?.saved||new Uint8Array();
    const raw=record?.profile;
    assert(!record?.truncated&&packs.byteLength%72===0);
    const trace=new Uint32Array(packs.buffer,packs.byteOffset,packs.byteLength/4);
    const profile=raw?[raw.cycles,raw.width,...raw.pcs,...raw.bins]:[];
    const head=[code.length,args.length,input.length,offset,output.length,stats.cycles,stats.issued,stats.reads,
      stats.writes,fp.beats,fp.writes,fp.fmas,fp.mixed,fp.tiles,fp.overlap,trace.length,profile.length];
    rows.push(Buffer.from(new Uint32Array([...head,...code,...args,...input,...output,...trace,...profile]).buffer));
  }
  function save(){
    const dest='generated/'+name+'-native.bin';
    fs.writeFileSync(dest,Buffer.concat([Buffer.from(Uint32Array.of(0x32584346,rows.length).buffer),...rows]));
    console.log('Native AXI replay',name,rows.length,'jobs');
  }
  return {add,save};
}
module.exports={replay};
