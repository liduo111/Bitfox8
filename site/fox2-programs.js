// Independent controls. The baseline edits one assembly constant. The tuned
// control substitutes a separately authored layer implementation, retaining
// feature extraction, timer boundaries, gameplay and weights from V6.6.
const Fox2Programs=(()=>{
  const modes=['handScalar','hand','tuned','plain','scalar','compact','fast'];
  const options={plain:{optimize:false},scalar:{vector:false},compact:{compact:true},fast:{}};
  function assembly(name,mode,files){
    if(!modes.includes(mode)||Object.hasOwn(options,mode))throw Error('Unknown control '+mode);
    if(name==='matrix')return files['matrix-'+({handScalar:'mac',hand:'dot8',tuned:'tiled'})[mode]+'.b32'];
    const original=files['ridge.b32'];
    if(mode==='handScalar')return original.replace('USE_DOT, 1','USE_DOT, 0');
    if(mode==='hand')return original;
    const start=original.indexOf('    LBU r12, zero, 24'),end=original.indexOf('    RET',start);
    if(start<0||end<0||!files['network.inc'])throw Error('Missing hand layer boundary');
    return original.slice(0,start)+files['network.inc'].trimEnd()+original.slice(end+7);
  }
  return {modes,options,assembly};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Fox2Programs;
