// Offline asset conversion. Restrict the input to positions, optional
// normalized vertex RGB and convex faces. No material or texture files are
// loaded. The GPU receives object-space coordinates and flat face normals.
function meshFromOBJ(text){
  const vertices=[],faces=[];
  let lineNumber=0;
  const fail=msg=>{throw Error('OBJ 第 '+lineNumber+' 行 · '+msg)};
  if(text.length>1048576)throw Error('模型文件不能超过 1 MiB');
  for(const line of text.split(/\r?\n/)){
    lineNumber++;
    const [kind,...fields]=line.split('#',1)[0].trim().split(/\s+/);
    if(kind==='v'){
      if(vertices.length>=65536)fail('顶点数量过多');
      const p=fields.slice(0,3).map(Number);
      if(p.length!==3||p.some(x=>!Number.isFinite(x)||Math.abs(x)>1e12))fail('顶点坐标无效');
      const color=fields.length===6?fields.slice(3,6).map(Number):null;
      if(color&&color.some(x=>!Number.isFinite(x)||x<0||x>1))fail('顶点颜色范围是 0 到 1');
      vertices.push({p,color});
    }else if(kind==='f'){
      if(fields.length<3)fail('面至少需要三个顶点');
      if(faces.length+fields.length-2>255)fail('三角形数量超过 GPU 的 255 个槽位');
      const points=fields.map(token=>{
        const ref=token.split('/',1)[0];
        if(!/^-?\d+$/.test(ref)||Number(ref)===0)fail('顶点索引无效');
        const id=Number(ref);
        const index=id>0?id-1:vertices.length+id;
        if(!vertices[index])fail('顶点索引越界');
        return vertices[index];
      });
      for(let i=2;i<points.length;i++)faces.push([points[0],points[i-1],points[i]]);
    }
  }
  if(!faces.length)throw Error('OBJ 中没有可用的面，请提供 v 顶点和 f 面');
  const used=faces.flat();
  const center=[0,1,2].map(k=>{
    const axis=used.map(v=>v.p[k]);
    return (Math.min(...axis)+Math.max(...axis))/2;
  });
  const minus=(a,b)=>a.map((x,i)=>x-b[i]);
  const radius=Math.max(...used.map(v=>Math.hypot(...minus(v.p,center))));
  if(!radius)throw Error('模型顶点全部重合');
  const quant=v=>minus(v.p,center).map(x=>Math.round(x/radius*80));
  const words=[];
  let omitted=0;
  for(const face of faces){
    const pos=face.map(quant);
    const [a,b,c]=minus(pos[1],pos[0]),[x,y,z]=minus(pos[2],pos[0]);
    const n=[b*z-c*y,c*x-a*z,a*y-b*x],length=Math.hypot(...n);
    if(!length){omitted++;continue}
    const normal=n.map(v=>Math.round(v/length*126));
    pos.forEach(([u,v,w],i)=>{
      words.push(((u&255)|((v&255)<<8)|((w&255)<<16)|((normal[i]&255)<<24))>>>0);
    });
    let rgb=[255,156,70];
    if(face.every(v=>v.color))rgb=[0,1,2].map(k=>Math.round(85*face.reduce((s,v)=>s+v.color[k],0)));
    words.push(((rgb[0]>>3)<<11)|((rgb[1]>>2)<<5)|(rgb[2]>>3));
  }
  if(!words.length)throw Error('量化后的三角形面积全部为零');
  return {id:'local',name:'我的模型',yaw:14,pitch:9,scale:240,words,omitted};
}
if(typeof module!=='undefined'&&module.exports)module.exports=meshFromOBJ;
