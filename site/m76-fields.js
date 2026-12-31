// Deterministic camera stimulus. Two RGB888 fields are stored consecutively.
// Only their checked DDR readback is used for the output picture.
const M76Fields=(()=>{
  const web=typeof module==='undefined';
  const H=web?M76Host:require('./m76-host.js'),M=web?M76Runs:require('./m76-runs.js');
  const P=web?M76Programs:require('./m76-programs.js'),D=web?M76DDR:require('./m76-ddr.js');
  const width=159,height=96,row=width*3,base=3968,target=134912;
  const index=y=>(y>>1)+(y&1)*48;
  function picture(){
    const rgb=new Uint8Array(row*height);
    const mix=(a,b,n,d)=>a.map((v,j)=>Math.floor((v*(d-n)+b[j]*n)/d));
    const dot=(x,y,c)=>{if(x>=0&&x<width&&y>=0&&y<height)rgb.set(c,(y*width+x)*3)};
    const rnd=(x,y)=>((x*67223^y*38791)^((x*y+53)*913))>>>0;
    const ridge=(x,p)=>Math.floor((p[x>>4]*(16-x%16)+p[(x>>4)+1]*(x%16))/16);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const noise=rnd(x,y),off=x-96;
      let c=y<=29?mix([17,21,66],[129,62,147],y,29):mix([129,62,147],[255,152,96],Math.min(y,59)-29,30);
      if(y<29&&noise%113===0)c=[212,225,255];
      if(y>=29&&y<=53&&(noise>>6)%163===0)c=[255,163,166];
      if(off*off+(y-39)**2<=19*19&&(y<39||y%4!==0))c=mix([255,237,152],[255,87,80],y-20,38);
      if(y>=ridge(x,[47,41,49,36,48,55,54,52,42,46,39]))c=[99,52,118];
      if(y>=ridge(x,[39,51,43,52,54,59,61,58,55,47,52]))c=[53,40,96];
      if(y>=ridge(x,[47,55,51,58,61,62,63,61,59,55,50]))c=[23,30,66];
      if(y>=63){
        c=mix([112,73,146],[30,36,80],y-63,33);
        const sx=x>>1,shimmer=rnd(sx,y);
        if(shimmer%8<2)c=[78,71,144];
        if(Math.abs(off)<(y-63)/4+4+(shimmer%16)&&y%3!==1)c=[255,133,116];
        if(Math.abs(off)<(y-63)/8+2+(shimmer%9)&&y%3===0)c=[255,215,130];
        if(y>=ridge(x,[64,69,78,77,87,93,101,95,81,77,68]))c=[11,23,43];
      }
      dot(x,y,c);
    }
    for(const [x,y] of [[15,17],[54,12],[133,28],[67,24],[116,8]]){
      for(let i=-2;i<=2;i++)dot(x,y+i,[196,228,255]);
      for(let i=-1;i<=1;i++)dot(x+i,y,[240,246,255]);
    }
    for(const [x,y,h] of [[2,66,42],[12,72,29],[30,83,33],[43,83,21],[49,85,13],[73,94,20],
        [79,96,15],[144,80,31],[153,81,42],[136,84,18],[124,93,22],[117,98,16],[63,95,12]]){
      for(let k=0;k<h;k++){
        const radius=k>h-4?1:Math.floor(k/5)+Math.floor((k%7)/3);
        for(let i=-radius;i<=radius;i++)dot(x+i,y-h+k,i===radius&&k%2?[26,45,65]:[8,17,34]);
      }
    }
    return rgb;
  }
  function run(x,src,params={}){
    const input=picture(),fields=new Uint8Array(input.length),output=new Uint8Array(input.length);
    const mem=D.create(params),expected=new Uint8Array(mem.bytes.length).fill(0xad);
    const local=new Uint8Array(262144).fill(0xa5);
    x.power();
    const boot=P.boot(x,src);
    x.tileUpload(H.X,new Uint32Array(local.buffer));
    mem.bytes.fill(0xad);
    local.fill(0xcd,131072,131072+768*height);
    for(let y=0;y<height;y++){
      const pos=index(y),line=input.subarray(row*y,row*(y+1));
      fields.set(line,row*pos);
      mem.bytes.set(line,base+512*pos);
      expected.set(line,base+512*pos);
      expected.set(line,target+576*y);
      local.set(line,640*pos);local.set(line,131072+768*y);
    }
    x.target(mem);
    let parallel=0;
    const a=M.measure(x,()=>P.run(x,0,50000),{sample(p){if((p.m76_busy&5)===5)parallel++}});
    H.check(mem.idle()&&a.value.shows===1&&parallel>0,'field weave completion');
    x.target(null);
    const got=new Uint8Array(x.tileDownload(H.X,65536).words.buffer);
    for(let i=0;i<local.length;i++)if(got[i]!==local[i])throw Error('XRAM field byte '+i);
    for(let i=0;i<expected.length;i++)if(mem.bytes[i]!==expected[i])throw Error('DDR field byte '+i);
    for(let y=0;y<height;y++)output.set(mem.bytes.subarray(target+576*y,target+576*y+row),row*y);
    return {...a,fields,output,width,height,parallel,cpu:a.value,codeBytes:boot.codeBytes,boot:boot.boot,
       dram:mem.stats,bytes:output.length,base,target};
  }
  return {run,index};
})();
if(typeof module!=='undefined')module.exports=M76Fields;
