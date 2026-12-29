// Dense and two-layer inference plans. All linear layers, bias operations,
// activations and quantization execute in the compiled Fox program.
const FoxNN=(()=>{
  const web=typeof module==='undefined',B=web?FoxBLAS:require('./fox-blas.js'),F=web?Fox3:require('./fox3.js');
  const Z=web?G7Runs:require('./g7-runs.js'),P=web?FoxProfile:require('./fox-profile.js');
  const H=web?Half:require('./half.js');
  const align=n=>Math.ceil(n/8)*8;
  function check(ok,msg){if(!ok)throw RangeError('FoxNN · '+msg)}
  function dim(n,max,name){check(Number.isInteger(n)&&n>0&&n<=max,name+' 超出 1..'+max);return n}
  function dense({samples,inputs,outputs,...opts}={}){
    return B.gemm({bias:true,activation:'relu',...opts,m:samples,n:outputs,k:inputs,transposeB:true});
  }
  function mlp(opts={}){
    const type=opts.type??'i8',fp=type!=='i8',bf=type==='bf16',size=fp?2:1;
    check(!fp||bf||type==='fp16','仅支持 i8、fp16 或 bf16');
    check(!fp||opts.shift===undefined,'shift 仅用于 INT8 量化');
    const m=dim(opts.samples,2048,'samples'),k=dim(opts.inputs,128/size,'inputs');
    const h=dim(opts.hidden,64,'hidden'),n=dim(opts.outputs,128-align(h),'outputs');
    const shift=opts.shift??9,fused=opts.fused??true;
    check(Number.isInteger(shift)&&shift>=0&&shift<=30,'shift 需要 0..30');
    check(typeof fused==='boolean','fused 需要布尔值');
    const mp=align(m),kp=align(k),hp=align(h),np=align(n),blocks=hp/8;
    const waves=dim(opts.waves??Math.min(4,mp/8),4,'waves');
    const w1At=mp*kp*size,w2At=w1At+hp*kp*size,b1At=w2At+np*hp*size,b2At=b1At+hp*4;
    const scratch=b2At+np*4,at=scratch+(fused?0:waves*hp*32),count=mp*np;
    check(at+4*count+16<=262144,'输入、参数和结果超出共享内存');
    function pack({x,w1,w2,b1,b2}){
      const words=new Uint32Array(scratch/4),bytes=fp?new Uint16Array(words.buffer):new Int8Array(words.buffer);
      function rows(a,r,c,stride,offset,label){
        check(a?.length===r*c,label+' 形状错误');
        for(let i=0;i<r;i++)for(let j=0;j<c;j++){
          const v=a[i*c+j];
          check(fp?typeof v==='number':Number.isInteger(v)&&v>=-128&&v<=127,label+' 数据类型或范围错误');
          bytes[offset/size+i*stride+j]=fp?H.from(v,bf):v;
        }
      }
      function bias(a,len,offset){
        check(a?.length===len,'偏置形状错误');
        for(let i=0;i<len;i++){
          const v=a[i];
          check(fp?typeof v==='number':Number.isInteger(v)&&v>=-2147483648&&v<=2147483647,'偏置错误');
          words[offset/4+i]=fp?H.bits(v):v;
        }
      }
      rows(x,m,k,kp,0,'x');rows(w1,h,k,kp,w1At,'w1');rows(w2,n,h,hp,w2At,'w2');
      bias(b1,h,b1At);bias(b2,n,b2At);
      return words;
    }
    function unpack(words){
      check(words.length===count,'输出长度错误');
      const out=fp?new Float32Array(m*n):new Int32Array(m*n);
      for(let i=0;i<m;i++)for(let j=0;j<n;j++)out[i*n+j]=fp?H.value(words[i*np+j]):words[i*np+j];
      return out;
    }
    if(fp)return mixedMLP({type,m,k,h,n,mp,kp,hp,np,blocks,waves,w1At,w2At,b1At,b2At,
      scratch,at,count,fused,pack,unpack});
    const src=[
      '// '+m+' samples, '+k+' -> '+h+' -> '+n+'. Row-major signed INT8 weights.',
      '// Quantize once after the first bias. Keep second-layer scores in INT32.',
      'kernel void mlp(buffer mem) @ '+waves+', 1000000 {',
      '    i32 id = wave_id();',
      '    if (!id) {',
      '        tile_b(mem + '+w1At+', '+hp+', 0, '+kp+');',
      '        tile_b(mem + '+w2At+', '+np+', '+blocks+', '+hp+');',
      '    }',
      '    barrier();'
    ];
    for(let j=0;j<blocks;j++)src.push('    v32 b'+j+' = load8(mem + '+(b1At+32*j)+');');
    const cache=blocks+np/8<=10;
    if(cache)for(let j=0;j<np/8;j++)src.push('    v32 c'+j+' = load8(mem + '+(b2At+32*j)+');');
    src.push('    i32 i = id;','    i32 hidden = 15 - id;');
    if(!fused)src.push('    i32 tmp = mem + '+scratch+' + id * '+hp*32+';');
    src.push('    while (i < '+mp/8+') {','        tile_a(mem + i * '+kp*8+', 8, id, '+kp+');');
    for(let j=0;j<blocks;j++){
      const dot='mm(id, '+j+', '+kp+') + b'+j;
      const q='relu8('+(shift?'(('+dot+' + '+2**(shift-1)+') >> '+shift+')':dot)+')';
      src.push(fused?'        pack_a('+q+', hidden, '+j+');':'        store64(tmp + '+256*j+', '+q+');');
    }
    if(!fused){
      src.push('        fence();');
      for(let j=0;j<blocks;j++)src.push('        pack_a(load64(tmp + '+256*j+'), hidden, '+j+');');
    }
    if(cache){
      src.push('        i32 out = mem + '+at+' + i * '+32*np+';');
      for(let j=0;j<np/8;j++)src.push('        store64(out + '+32*j+', mm(hidden, '+(blocks+j)+', '+hp+') + c'+j+', '+np*4+');');
    }else src.push('        i32 j = 0;','        while (j < '+np/8+') {',
      '            v32 score = mm(hidden, '+blocks+' + j, '+hp+') + load8(mem + '+b2At+' + j * 32);',
      '            store64(mem + '+at+' + i * '+32*np+' + j * 32, score, '+np*4+');',
      '            j++;','        }');
    src.push('        i += '+waves+';','    }','}');
    const source=src.join('\n')+'\n',kernel=F.compile(source).gpu;
    return Object.freeze({kind:'mlp',type:'i8',m,k,h,n,shift,waves,at,count,fused,pack,unpack,
      mp,kp,hp,np,source,kernel,bytes:at+4*count});
  }
  // Rotate the three lane-index bits within each output row. After
  // rotation adjacent lanes hold columns j and j+4. Two byte stores
  // recover the eight consecutive 16-bit features of that row.
  function mixedMLP(spec){
    const {type,m,k,h,n,mp,kp,hp,np,blocks,waves,w1At,w2At,b1At,b2At,scratch,at,count,fused}=spec;
    const mm=type==='bf16'?'bmm':'hmm',pack=type==='bf16'?'pack_bf16':'pack_f16';
    const src=[
      '// '+m+' samples · '+k+' -> '+h+' -> '+n+' · '+type+' data, FP32 bias and accumulation',
      'kernel void mlp(buffer mem) @ '+waves+', 2000000 {',
      '    i32 id = wave_id();',
      '    if (!id) {',
      '        tile_b(mem + '+w1At+', '+hp+', 0, '+kp*2+');',
      '        tile_b(mem + '+w2At+', '+np+', '+blocks+', '+hp*2+');',
      '    }',
      '    barrier();',
      '    v32 lane = lane_id();',
      '    v32 swap = lane ^ (lane >> 1);',
      '    v32 upper = swap & 2;',
      '    v32 lower = swap & 1;',
      '    v32 odd = lane & 1;',
      '    i32 hidden = 15 - id;',
      '    i32 i = id;'
    ];
    if(!fused)src.push('    i32 tmp = mem + '+scratch+' + id * '+hp*32+';');
    if(blocks<=6)for(let j=0;j<blocks;j++)src.push('    f32 b'+j+' = from_bits(load8(mem + '+(b1At+j*32)+'));');
    src.push('    while (i < '+mp/8+') {','        tile_a(mem + i * '+kp*16+', 8, id, '+kp*2+');');
    function emitPack(j,expr){
      src.push('        f32 y'+j+' = '+expr+';',
        '        v32 u'+j+' = '+pack+'(y'+j+', y'+j+');',
        '        u'+j+' = upper != 0 ? shuffle(shuffle(u'+j+', 2), 4) : u'+j+';',
        '        u'+j+' = lower != 0 ? shuffle(shuffle(u'+j+', 1), 2) : u'+j+';',
        '        v32 t'+j+' = shuffle(u'+j+', 1);',
        '        pack_a(odd != 0 ? t'+j+' >> 8 : u'+j+', hidden, '+2*j+');',
        '        pack_a(odd != 0 ? u'+j+' >> 8 : t'+j+', hidden, '+(2*j+1)+');');
    }
    if(!fused&&blocks>=7){
      src.push('        i32 part = 0;','        while (part < '+blocks+') {',
        '            f32 b = from_bits(load8(mem + '+b1At+' + part * 32));',
        '            storef(tmp + part * 256, fmax('+mm+'(id, part, '+k+') + b, 0.0));',
        '            part++;','        }');
    }else for(let j=0;j<blocks;j++){
      const bias=blocks<=6?'b'+j:'from_bits(load8(mem + '+(b1At+j*32)+'))';
      const expr='fmax('+mm+'(id, '+j+', '+k+') + '+bias+', 0.0)';
      if(fused)emitPack(j,expr);else src.push('        storef(tmp + '+j*256+', '+expr+');');
    }
    if(!fused){
      src.push('        fence();');
      for(let j=0;j<blocks;j++)emitPack(j,'loadf(tmp + '+j*256+')');
    }
    src.push('        i32 j = 0;','        while (j < '+np/8+') {',
      '            f32 score = '+mm+'(hidden, '+blocks+' + j, '+h+') + from_bits(load8(mem + '+b2At+' + j * 32));',
      '            storef(mem + '+at+' + i * '+32*np+' + j * 32, score, '+np*4+');',
      '            j++;','        }','        i += '+waves+';','    }','}');
    const source=src.join('\n')+'\n',kernel=F.compile(source).gpu;
    return Object.freeze({kind:'mlp',...spec,source,kernel,bytes:at+4*count});
  }
  function tuneMLP(g,opts,input,{objective='total',waves=[1,2,3,4],onTrial}={}){
    check(Array.isArray(waves)&&waves.length>0&&waves.length<=4,'候选集错误');
    const plans=Array.from(new Set(waves),w=>mlp({...opts,waves:w}));
    return B.tunePlans(g,plans,input,{objective,onTrial});
  }
  // The fast path proves full groups inside the kernel before removing
  // per-row masks. The generic path handles all 1..2000 image counts.
  function classifier({fused=true,waves=4,aligned=false}={}){
    check(typeof fused==='boolean'&&typeof aligned==='boolean','fused 和 aligned 需要布尔值');dim(waves,4,'waves');
    const source=`// 64 -> 24 -> 10. ${aligned?'Eight valid samples per wave.':'Masked final batch.'}
// ${fused?'Feed activations into the next tile directly.':'Use an explicit INT32 activation write and reload.'}
v32 dense(i32 row, i32 group, v32 bias, v32 pixels) {
    v32 linear = mm(row, group, 64) + bias;
    return pixels == 0 ? 0 : relu8((linear + 256) >> 9);
}

kernel void classify() @ ${waves}, 400000 {
    i32 wave = wave_id();
    if (load(0) != 0x39465842) trap();
    i32 count = load(4);
    if (count < 1 || count > 2000${aligned?' || (count & 7)':''}) trap();
    if (!wave) {
        tile_b(16, 24, 0, 64);
        tile_b(1552, 10, 3, 24);
    }
    barrier();
    count -= wave * 8;
    if (count <= 0) return;
    i32 step = wave_count() * 8;
    v32 b0 = load8(1792);
    v32 b1 = load8(1824);
    v32 b2 = load8(1856);
    v32 b3 = load8(1888);
    v32 b4 = load8(1920);
    i32 image = 2048 + wave * 512;
    i32 output = 131072 + (wave * 8) * 48;
    i32 hidden = 15 - wave;
    i32 outstep = step * 48;
${aligned?'':'    v32 row = lane_id() >> 3;\n'}    v32 col = lane_id() & 7;
    while (count > 0) {
        i32 n = 8;
${aligned?'':'        if (count < 8) n = count;\n'}        tile_a(image, n, wave, 64);
        v32 p = row_or_a(wave);
        if (any(p >> 6)) trap();
${fused?`        pack_a(dense(wave, 0, b0, p), hidden, 0);
        pack_a(dense(wave, 1, b1, p), hidden, 1);
        pack_a(dense(wave, 2, b2, p), hidden, 2);
`:`        // Store all 24 activation values for each of the eight samples.
        i32 tmp = 229376 + wave * 768;
        store64(tmp, dense(wave, 0, b0, p));
        store64(tmp + 256, dense(wave, 1, b1, p));
        store64(tmp + 512, dense(wave, 2, b2, p));
        fence();
        pack_a(load64(tmp), hidden, 0);
        pack_a(load64(tmp + 256), hidden, 1);
        pack_a(load64(tmp + 512), hidden, 2);
`}        v32 first = p == 0 ? 0 : mm(hidden, 3, 24) + b3;
        v32 tail = p == 0 ? 0 : mm(hidden, 4, 24) + b4;
        ${aligned?'store64(output, first, 48);':'store_if(output, first, 48, row < n);'}

        // A maximum reduction followed by minimum-ID tie breaking.
        v32 valid = col < 2 ? tail : 0x80000000;
        v32 peak = max(first, valid);
        peak = max(peak, shuffle(peak, 1));
        peak = max(peak, shuffle(peak, 2));
        peak = max(peak, shuffle(peak, 4));
        v32 id = valid == peak ? col + 8 : 15;
        id = first == peak ? col : id;
        id = min(id, shuffle(id, 1));
        id = min(id, shuffle(id, 2));
        id = min(id, shuffle(id, 4));
        id = p == 0 ? 10 : id;
        v32 stamp = p == 0 ? 0 : clock();
        tail = col == 2 ? id : tail;
        tail = col == 3 ? stamp : tail;
        v32 width = ${aligned?'4':'row < n ? 4 : 0'};
        store_if(output + 32, tail, 48, col < width);
        image += step * 64;
        output += outstep;
        count -= step;
    }
}
`;
    const kernel=F.compile(source).gpu;
    return {kind:'digits',source,kernel,waves,fused,aligned};
  }
  function classify(g,plan,model,images,{capture=20}={}){
    const q=Z.digits(g,plan.kernel,model,images,{capture:capture|4});
    if(capture&16)q.profile=P.analyze(plan.kernel,q.stats,q.record.profile);
    return q;
  }
  return {dense,mlp,tuneMLP,classifier,classify,bind:B.bind,measure:B.measure};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=FoxNN;
