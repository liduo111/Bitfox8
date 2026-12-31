// Each experiment starts a new, isolated B32/G7/N75 RTL instance.
// Tasks run off the UI thread. Only checked data leaves the worker.
let files;
self.onmessage=({data})=>{
  try{
    const {kind,source,config:c,model,test}=data;
    files=data.files;
    const bytes=Uint8Array.from(atob(source),v=>v.charCodeAt(0));
    const a=M76Experiment.run(kind,c,bytes,model,test,n=>files[n]);
    self.postMessage({data:a},[a.trace.buffer,a.activity.buffer]);
  }catch(e){
    self.postMessage({error:String(e.message||e)});
  }
};
