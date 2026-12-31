// Rebuild only the bundled experiments from their measured parameters.
// Never rewrite a user's own program or assume a schedule scales across team sizes.
const Q8Plan=(()=>{
  const R=typeof module==='undefined'?Q8Runs:require('./q8-runs.js');
  const methods={
    matrix:['cyclic:64x2','cyclic:64x4','cyclic:64x8','cyclic:64x16','cyclic:32x8','cyclic:16x8',
      'cyclic:8x8','weighted:8x8','dynamic1:16x8','dynamic1:8x8','dynamic1:4x8',
      'stripe:7-2','stripe:4-1','stripe:3-1'],
    digits:['cyclic','block','weighted','dynamic1','dynamic4','dynamic16','dynamic32'],
    fractal:['dynamic16','block','weighted','cyclic','dynamic4','dynamic32','dynamic64']
  };
  function source(file,task,desc){
    if(!Object.hasOwn(R.programs,task))throw Error('Unknown workload');
    if(!desc||desc==='source'||desc===methods[task]?.[0])return file(R.programs[task]+'.fox4');
    if(!methods[task]?.includes(desc))throw Error('Unknown schedule '+desc);
    const [mode,rows]=desc.split(':');
    if(mode==='stripe'){
      const [p,e]=rows.split('-');
      return file('stripes.fox4').replace('weight = 2;', 'weight = '+e+';').replace('weight = 7;', 'weight = '+p+';');
    }
    const strategy=mode==='cyclic'?'':mode.startsWith('dynamic')?'dynamic(262128, '+mode.slice(7)+') ':mode+' ';
    let text=file(R.programs[task]+'.fox4').replace(/parallel (?:dynamic\([^)]+\) |block |weighted )?for/,'parallel '+strategy+'for');
    if(rows){
      const [height,width]=rows.split('x').map(Number);
      text=text.replace('ROWS = 64;', 'ROWS = '+height+';')
        .replace('H = 32;', 'H = '+Math.min(64/width,height)+';')
        .replace('W = 2;', 'W = '+width+';');
    }
    return text;
  }
  function parse(csv){
    const [header,...rows]=csv.trim().split(/\r?\n/).map(line=>line.split(','));
    return rows.map(row=>Object.fromEntries(header.map((k,i)=>[k,['task','schedule','workload','model','design','core','compiler'].includes(k)?row[i]:Number(row[i])])));
  }
  function best(rows,task,wide,metric='clocks',physical=4){
    if(!['clocks','cold'].includes(metric))throw Error('Unknown metric');
    return rows.filter(r=>r.task===task&&r.wide===wide&&r.narrow+wide===physical).sort((a,b)=>a[metric]-b[metric])[0];
  }
  // Resource limits cover the CPU cluster including code and private
  // memories. Never mix an inclusive whole-SoC count into the comparison.
  function designs(rows,area,task,metric='clocks',limits={}){
    const score=metric==='source'?'clocks':metric;
    if(!Object.hasOwn(methods,task)||!['cold','clocks'].includes(score))throw Error('Unknown experiment');
    const items=R.targets.map(({name,wide,physical,key})=>{
      const id=physical===4?'cluster-'+wide+'p':'cluster-h'+physical;
      const cost=area.find(r=>r.design===id);
      const common=rows.find(r=>r.task===task&&r.common&&r.wide===wide&&r.narrow+wide===physical);
      const tuned=metric==='source'?common:best(rows,task,wide,score,physical);
      if(!cost||!common||!tuned)throw Error('Incomplete hardware table for '+id);
      const fits=cost.estimated_lc<=(limits.lc??Infinity)&&cost.dsp48<=(limits.dsp??Infinity)&&
        cost.ramb36<=(limits.bram??Infinity);
      return {name,key,wide,physical,area:cost,common,tuned,fits};
    });
    const winner=items.filter(x=>x.fits).sort((x,y)=>x.tuned[score]-y.tuned[score]||
      x.area.estimated_lc-y.area.estimated_lc||x.area.dsp48-y.area.dsp48)[0];
    return {items,winner};
  }
  return {methods,source,parse,best,designs};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=Q8Plan;
