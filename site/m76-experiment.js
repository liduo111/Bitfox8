// The web worker and the command line use identical pin drivers, event
// formats and validation. One experiment gets one isolated circuit.
const M76Experiment=(()=>{
  const defaults={rows:16,task:'2000',route:'flow',latency:24,stalls:0,duplex:false,
      path:'wide',bytes:131072,paired:true,pitch:64,cache:true,lines:128,traffic:true,
      program:'gemm',jobs:8,peers:1024,kernel:'panels-m76'};
  function keys(page,c){
    return {joint:['rows'],copy:['path','bytes'],stride:['pitch','paired'],
      cache:['cache','lines','traffic'],ddr:['duplex','latency','stalls'],
      flow:['task','rows','route',...(['flow','ddr'].includes(c.route)?['duplex','latency','stalls']:[])],
      gpu:['task',...(c.task==='matrix'?['kernel']:[])],boot:c.program==='fields'?['program','latency','stalls']:['program','rows','jobs','peers']}[page];
  }
  function settings(page,c){
    return Object.fromEntries(keys(page,c).map(k=>[k,c[k]]));
  }
  function variant(page,c){
    return page==='cache'&&!c.cache?'m76-uncached':
      ['joint','flow','boot'].includes(page)&&!(page==='boot'&&c.program==='fields')&&c.rows===32?'m76-r32':'m76';
  }
  function run(kind,config,bytes,model,test,file){
    const c={...defaults,...settings(kind,config)};
    const H=typeof module==='undefined'?M76Host:require('./m76-host.js');
    const x=H.attach(bytes);
    const web=typeof module==='undefined';
    const M=web?M76Runs:require('./m76-runs.js'),P=web?M76Programs:require('./m76-programs.js');
    const R=web?N75Runs:require('./n75-runs.js'),K=web?Fox3:require('./fox3.js');
    const params={latency:c.latency,duplex:c.duplex,stalls:c.stalls};
    let a;
    switch(kind){
      case 'joint':a=P.concurrent(x);break;
      case 'boot':
        a=c.program==='fields'?(web?M76Fields:require('./m76-fields.js')).run(x,file('fields.fox2'),params)
          :P.pipeline(x,c.jobs,{...params,peers:c.peers});
        break;
      case 'copy':
        a=c.path==='tile'||c.path==='axi'?M.full(x,c.bytes,c.path==='tile'):M.copy(x,c.bytes,c.path==='wide');
        break;
      case 'stride':a=M.pair(x,c.pitch,128,c.paired);break;
      case 'cache':a=M.peers(x,c.lines,1024,c.traffic);break;
      case 'ddr':a=M.ddr(x,65536,params);break;
      case 'flow':{
        const f=R.fixture(c.task,model,test);
        a=M.neural(x,f,c.route,params);
        if(c.route==='flow'||c.route==='ddr')
          a.other=M.neural(x,f,c.route==='flow'?'ddr':'flow',params).clocks;
        break;
      }
      case 'gpu':{
        const f=R.fixture(c.task,model,test);
        const kernel=c.task==='matrix'?K.compile(file(c.kernel+'.fox3')).gpu:undefined;
        a=P.gpu(x,f,'tile',kernel);
        break;
      }
      default:throw Error('unknown workload');
    }
    if(!a.trace.length||a.dropped)throw Error('采样记录超过上限，请减少任务数');
    return a;
  }
  function csv(result){
    const rows=[['clock','bank_r','bank_w','atomic_lock','multicast','l1','l2','activity',
      'bank','scalar','narrow','vector','tile','n75_rows','ddr_rows','wide_rows']];
    const hex=v=>'0x'+v.toString(16).padStart(8,'0');
    for(let i=0;i<result.clocks;i++){
      const ev=result.trace.subarray(i*8,i*8+8),[m,h]=ev;
      rows.push([i,m&255,m>>8&255,m>>16&255,m>>>24,h&15,h>>4&15,hex(result.activity[i]),...[...ev].map(hex)]);
    }
    return rows.map(row=>row.join(',')).join('\r\n')+'\r\n';
  }
  function record(page,c,result,version){
    const summary={...result};
    for(const k of ['raw','trace','activity','hidden','value','fields'])delete summary[k];
    if(result.fields)delete summary.output;
    return {version,page,model:variant(page,c),settings:settings(page,c),summary};
  }
  return {defaults,keys,settings,variant,run,csv,record};
})();
if(typeof module!=='undefined')module.exports=M76Experiment;
