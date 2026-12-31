// Idle-time transport on the Q8 configuration port and the eight
// independent M76 stripes. Each stripe may grant on a different clock.
// Read replies correspond to the previous grant, even on a boundary.
const FoxTransport=(()=>{
  const isa=(typeof module==='undefined'?FoxOS:require('./foxos.js')).isa;
  function attach(device){
    const {p,step}=device;
    function check(ok,m){if(!ok)throw Error('FoxRT · '+m)}
    function tile(offset,words,write,program=null){
      check(Number.isInteger(offset)&&offset>=0&&!(offset&15)&&words instanceof Uint32Array&&
        !(words.length&3)&&offset+words.byteLength<=262144,'aligned XRAM lines');
      const q=program&&isa.image(program);
      const load=q?q.words.length+2:0,start=offset>>>4,end=start+words.length/4;
      let cursor=start,ticks=0,pending=0,owed=0,back=0,upload=0;
      p.tile_be.fill(0xffffffff);
      while(ticks<load||cursor<end||owed){
        check(ticks<load+words.length*8+16,'tile timeout');
        p.cfg_valid=+(ticks<load);
        if(p.cfg_valid){
          const last=ticks===load-1;
          p.cfg_op=!ticks?1:last?3:2;
          p.cfg_data=!ticks?q.header:last?0xb1660000|q.crc:q.words[ticks-1];
        }
        const row=cursor>>>3,base=row*8;
        if(cursor<end&&!pending){
          const next=Math.min(end,base+8);
          pending=((1<<(next-base))-1)&(255<<(cursor-base));
          if(write){
            p.tile_wa=row;
            p.tile_data.set(words.subarray(4*(cursor-start),4*(next-start)),4*(cursor-base));
          }else p.tile_ra=row;
        }
        if(write)p.tile_wr=pending;
        else p.tile_rd=pending;
        step();
        if(p.cfg_valid)check(!p.cfg_error,'concurrent image loading');
        if(owed)for(let i=0;i<8;i++)if((owed>>i)&1)
          words.set(p.tile_value.subarray(i*4,i*4+4),4*(back+i-start));
        const grants=write?p.tile_wgrant:p.tile_rgrant;
        check(!(grants&~pending),'unexpected stripe grant');
        owed=write?0:grants;back=base;
        if(pending){
          pending&=~grants;
          if(!pending)cursor=Math.min(end,base+8);
        }
        ticks++;
        if(grants||owed)upload=ticks;
      }
      p.tile_wr=0;p.tile_rd=0;p.cfg_valid=0;
      return {words,ticks,load,upload};
    }
    function upload(offset,words){return tile(offset,words,true).ticks}
    function read(offset,length){return tile(offset,new Uint32Array(length),false)}
    // Keep the measured clocks of both ports, and subtract only the
    // overlap actually driven on the same edges of the common clock.
    function submit(program,words,port,residentFrom){
      const wide=port!=='line',send=wide?upload:device.upload;
      let load=0,input=0,overlap=0;
      if(residentFrom){
        input=send(0,words.subarray(0,32))+send(residentFrom,words.subarray(residentFrom/4));
      }else if(port==='dual'){
        const boot=tile(0,words,true,program);
        load=boot.load;input=boot.upload;overlap=load+input-boot.ticks;
      }else{
        load=device.load(program);input=send(0,words);
      }
      return {load,upload:input,overlap,read:wide?read:device.read};
    }
    return {upload,read,submit};
  }
  return {attach};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=FoxTransport;
