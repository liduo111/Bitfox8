"""Read back the VCDs independently and reconcile counters and live signals."""
import argparse
import base64
import csv
import hashlib
import json
import zipfile
from pathlib import Path
import os
import struct


os.chdir(Path(__file__).resolve().parents[1])
WAVES = Path('generated/waves')


def states(path):
    names = {}
    v = {}
    tick = None
    with open(path, encoding='ascii') as stream:
        for line in stream:
            line = line.strip()
            if line.startswith('$var'):
                fields = line.split()
                names[fields[3]] = fields[4]
            if line.startswith('#'):
                if tick is not None:
                    yield tick, v.copy()
                tick = int(line[1:])
            elif tick is not None and line and line[0] in 'b01xz':
                bits,code = line[1:].split() if line[0]=='b' else (line[0],line[1:])
                v[names[code]]=None if 'x' in bits or 'z' in bits else int(bits,2)
        if tick is not None:
            yield tick, v


def crosscheck(t,v,event):
    clk,a,b,c=event
    assert clk==t
    def eq(w,lo,bits,key):
        assert ((w>>lo)&((1<<bits)-1))==v[key],(t,key,v[key],w,lo,bits)
    for lo,key in [(31,'issue'),(28,'tile'),(27,'waiting'),(26,'blocked'),(24,'preload')]:
        eq(a,lo,1,key)
    if v['issue']:
        eq(a,30,1,'hidden_layer')
        eq(a,29,1,'second')
        eq(a,17,5,'k_index')
        eq(a,13,4,'group_index')
        eq(a,0,13,'first_row')
    eq(b,30,1,'rfire')
    eq(b,29,1,'wfire')
    eq(b,23,5,'credits')
    eq(b,16,4,'grant')
    eq(b,12,4,'request')
    if v['request']:
        eq(b,28,1,'store')
        eq(b,0,12,'address')
    eq(c,31,1,'quant')
    eq(c,30,1,'valid')
    eq(c,27,1,'finished')
    if v['quant']:
        eq(c,13,3,'quant_group')
        eq(c,0,13,'quant_row')


def verify(rows,table,sample):
    path = WAVES / ('R%d.vcd'%rows)
    windows = []
    old = {}
    active = None
    for tick, v in states(path):
        if v['busy'] and not old.get('busy'):
            assert active is None and v['clocks']==0
            start=tick
            task={128:'matrix',2000:'2000'}[v['rows']]
            reuse=v['reused']
            key=(task,rows,reuse)
            reference=table[key]
            trace=bytearray()
            events=None
            if rows==16:
                data=(WAVES/(task+'-'+str(reuse)+'.events')).read_bytes()
                events=list(struct.iter_unpack('<4I',data))
                assert len(events)==int(reference['cycles'])
            active=dict(cycles=0,steps=0,reads=0,writes=0,quantized=0)
        if old.get('busy') and not old['clk'] and v['clk']:
            assert old['clocks']==active['cycles']
            assert tick-start==(active['cycles']+1)*10000
            if events is not None:
                crosscheck(active['cycles'],old,events[active['cycles']])
            # In both full benchmarks all rows are full and unstalled.
            # The separate randomized tests allow arbitrary partial grants.
            assert old['grant'] in (0,15) and old['request']==old['grant']
            assert old['rfire']+old['wfire']==bool(old['grant'])
            assert old['issue'] or not old['tile']
            keys=('issue','rfire','wfire','quant','second','blocked','waiting','tile')
            trace.append(sum(old[k]<<i for i,k in enumerate(keys)))
            active['cycles']+=1
            active['steps']+=old['issue']
            active['quantized']+=old['quant']
            if old['grant']:
                active['writes' if old['store'] else 'reads']+=old['grant'].bit_count()
            assert old['finished']==(not v['busy'])
        if old.get('busy') and not v['busy']:
            assert v['irq'] and v['done'] and v['resident'] and v['fault']==0
            for field,probe in [('cycles','clocks'),('steps','issues'),('reads','reads'),('writes','writes')]:
                assert active[field]==v[probe]==int(reference[field]),(key,field,active[field],v[probe])
            assert active['quantized']==v['quantized']==(0 if task=='matrix' else ((2000+rows-1)//rows)*rows*3//4)
            name=f'{task}-{reuse}-{rows}'
            assert name not in sample
            sample[name]=base64.b64encode(trace).decode('ascii')
            windows.append([path.name,task,reuse,start,tick,*active.values()])
            active=None
        old=v
    assert active is None
    assert [(r[1],r[2]) for r in windows]==[('matrix',0),('matrix',1),('2000',0),('2000',1)]
    print('PASS',path.name,sum(w[5] for w in windows),'busy cycles, all counters'+
          (' and issue, transfer, quantization and completion events vs WebAssembly' if rows==16 else ''))
    return windows


def package():
    name='Bitfox8-V8.1-waves'
    info=Path('scripts/n75-waves.md').read_bytes()
    files={'README.md':info}
    paths=['sim/n75.sv','sim/n75_scope.sv','scripts/n75_report.py','scripts/n75_waves.py',
           'reports/n75-scale.csv','reports/n75-waves.json','generated/n75-vectors.txt',
           'generated/waves/windows.csv']
    paths += [f'rtl/bf_n75{tail}.v' for tail in ('','_array','_core','_hidden','_ports','_sink','_store')]
    paths += [f'generated/waves/R{r}.vcd' for r in (4,8,16,32)]
    paths += [f'generated/waves/{task}-{reuse}.events' for task in ('matrix','2000') for reuse in (0,1)]
    for path in paths:
        files[path]=Path(path).read_bytes()
    files['SHA256SUMS']=''.join(f'{hashlib.sha256(v).hexdigest()}  {k}\n'
                              for k,v in sorted(files.items())).encode()
    archive=Path('generated')/(name+'.zip')
    with zipfile.ZipFile(archive, 'w') as z:
        for k,v in sorted(files.items()):
            zi=zipfile.ZipInfo(name+'/'+k, (2026,12,30,0,0,0))
            zi.create_system=3
            zi.external_attr=0o100644<<16
            z.writestr(zi,v,compress_type=zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None
        for k,v in files.items():
            assert z.read(name+'/'+k)==v
    print('PASS',archive.name,len(files),'files, sources, VCDs, events and checksums')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--record',action='store_true',help='rerun Icarus using the existing full vectors')
    parser.add_argument('--pack',action='store_true',help='package reviewed traces in the source tree')
    args=parser.parse_args()
    if args.record:
        from n75_report import run
        for lg in range(2,6):
            run(lg,waves=True)
    with open('reports/n75-scale.csv',encoding='utf8') as f:
        table={(r['task'],int(r['rows']),int(r['reuse'])):r for r in csv.DictReader(f)}
    checked=[]
    sample={}
    for rows in [4,8,16,32]:
        checked.extend(verify(rows,table,sample))
    assert len(sample)==len(checked)==len(table)==16
    with (WAVES/'windows.csv').open('w',encoding='utf8',newline='') as f:
        w=csv.writer(f,lineterminator='\n')
        w.writerow('file,task,reuse,begin_ps,end_ps,cycles,issues,reads_16B,writes_16B,quantized_groups'.split(','))
        w.writerows(checked)
    # Each entry is one byte per core clock, never interpolated.
    data=(json.dumps(sample,sort_keys=True,indent=2)+'\n').encode()
    Path('generated/n75-waves.json').write_bytes(data)
    print('PASS',sum(r[5] for r in checked),'observed clocks across 16 N75 runs')
    if data != Path('reports/n75-waves.json').read_bytes():
        raise ValueError('Sampled clocks disagree with the published trace')
    if args.pack:
        package()


if __name__=='__main__':
    main()
