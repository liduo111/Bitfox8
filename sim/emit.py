"""Compile the flattened Yosys word netlists to a small two-state C simulator.

Supported subset: one rising clock, unsigned bit vectors up to 64 bits per scalar,
wider ports, DFFs and ordinary muxes split into 32-bit words, RAM with
disjoint write enables and asynchronous reads. DFF and memory
updates are committed together. Unknown don't-care bits map to 0. Reject
unexpected cells and clocks. This translator contains no artwork or shaders.
"""
import hashlib
import json
from pathlib import Path
from collections import defaultdict
def mask(n):
    assert 0<n<=32,n
    return hex((1<<n)-1)+'u'
def take(a,p,n):return a[p*n:p*n+n]
def num(k):return int(k.replace('x','0').replace('z','0'),2)
ops={'add':'+','sub':'-','mul':'*','and':'&','or':'|','xor':'^','div':'/','mod':'%',
     'logic_and':'&&','logic_or':'||','lt':'<','gt':'>','ge':'>=','le':'<=','eq':'==','ne':'!='}
def emit(top,tag,source=None):
    design=json.loads(Path('generated/'+(source or top)+'.json').read_text())['modules'][top]
    wires={}; defs=[]; body=[]; nexts=[]; writes=[]; comb=[]; dff=[]; mems=[]
    def reg(v,bits):
        assert len(bits)<=32
        for i,bit in enumerate(bits):
            if type(bit)==int:
                assert bit not in wires,(bit,wires[bit])
                wires[bit]=(v,i,len(bits))
    def val(bits):
        assert 0<len(bits)<=32
        parts=[];v=0;i=0
        while i<len(bits):
            bit=bits[i]
            if type(bit)!=int:
                v|=(bit=='1')<<i
                i+=1;continue
            t,j,w=wires[bit]
            k=i+1
            while k<len(bits)and wires.get(bits[k])==(t,j+k-i,w):k+=1
            exp=t if j==0 else f'({t}>>{j})'
            if k-i+j!=w:exp=f'({exp}&{mask(k-i)})'
            if i:exp=f'({exp}<<{i})'
            parts.append(exp);i=k
        if v or not parts:parts.append(hex(v)+'u')
        return '('+'|'.join(parts)+')'
    def wide_cell(kind,co,p):
        # Preserve the exact Yosys widths. In particular the FP datapath
        # exposes 24 x 24 -> 48 multiplies and 52-bit align/add operations.
        # No host floating-point arithmetic participates in the model.
        def wide(port):
            bits=co[port]
            assert len(bits)<=64 and not num(p.get(port+'_SIGNED','0'))
            parts=[f'((unsigned long long){val(bits[j:j+32])}<<{j})' for j in range(0,len(bits),32)]
            return '('+'|'.join(parts)+')'
        a=wide('A')
        if kind=='not':return '(~'+a+')'
        b=wide('B')
        if kind in ('shl','shr'):
            op='<<' if kind=='shl' else '>>'
            return f'({b}<64u?({a}{op}{b}):0ull)'
        assert kind in ('mul','and','or','xor','add','sub','eq','lt','le','ge','gt','ne'),kind
        return f'({a}{ops[kind]}{b})'
    def cell(kind,co,p):
        def arg(n):
            raw=val(co[n])
            if num(p.get(n+'_SIGNED','0')):return f'sx({raw},{len(co[n])})'
            return raw
        if kind in ('reduce_or','reduce_bool') and len(co['A'])>32:
            # Large decoder terms are one Boolean result, not a wide scalar.
            words=[val(co['A'][j:j+32]) for j in range(0,len(co['A']),32)]
            return '(!!('+'|'.join(words)+'))'
        a=arg('A')
        if kind=='mulhi':
            assert not num(p['A_SIGNED']) and not num(p['B_SIGNED'])
            return f'(((unsigned long long){a}*{arg("B")})>>32)'
        if kind=='sshr':
            b=arg('B')
            assert num(p['A_SIGNED']) and not num(p['B_SIGNED'])
            return f'({a}>>({b}<32?{b}:31))'
        if kind in ops:return f'({a}{ops[kind]}{arg("B")})'
        if kind=='neg':return '(-'+a+')'
        if kind in ('reduce_or','reduce_bool'):return '(!!'+a+')'
        if kind=='reduce_and':return f'({a}=={mask(len(co["A"]))})'
        if kind=='logic_not':return '(!'+a+')'
        if kind=='not':return '(~'+a+')'
        if kind=='shl':
            b=arg('B')
            return f'({b}<32?((u32){a}<<{b}):0u)'
        if kind=='shiftx':
            # Exact, in-range bit selects such as cache-valid[index].
            assert len(co['Y'])==1 and len(co['A'])==1<<len(co['B']) and not num(p['B_SIGNED'])
            return f'({a}>>{val(co["B"])})'
        if kind=='shr':
            b=arg('B')
            return f'({b}<32?({a}>>{b}):0u)'
        if kind=='mux':return f'({val(co["S"])}?{val(co["B"])}:{a})'
        if kind=='pmux':
            for i,b in enumerate(co['S']):
                a=f'({val([b])}?{val(take(co["B"],i,len(co["Y"])))}:{a})'
            return a
        raise ValueError(kind)
    ports=design['ports']
    def field(name,port):
        n=(len(port['bits'])+31)//32
        return name if n==1 else f'{name}[{n}]'
    def chunks(name,port):
        bits=port['bits']
        for i in range(0,len(bits),32):
            yield tag+'.'+name+('' if len(bits)<=32 else f'[{i//32}]'),bits[i:i+32]
    defs.append('static struct { u32 '+','.join(field(n,c) for n,c in ports.items())+'; } '+tag+';')
    for n,c in ports.items():
        if c['direction']=='input':
            for word,bits in chunks(n,c):reg(word,bits)
    for i,(name,cellinfo) in enumerate(design['cells'].items()):
        kind=cellinfo['type'][1:]; co=cellinfo['connections'];p=cellinfo['parameters']
        ident=f'{tag}{i}'
        if kind=='scopeinfo':continue
        if kind=='dff':
            assert co['CLK']==ports['clk']['bits']and num(p['CLK_POLARITY'])
            # Split packed state only at word boundaries. All new words
            # still commit together below after evaluating every D input.
            assert len(co['Q'])==len(co['D'])
            for j in range(0,len(co['Q']),32):
                name=ident if not j else f'{ident}_word{j//32}'
                defs.append(f'static u32 {name};')
                reg(name,co['Q'][j:j+32])
                dff.append((name,co['D'][j:j+32]))
        elif kind=='mul' and len(co['Y'])==64:
            # Split a full unsigned product before binding either half to
            # a 32-bit net. All other arithmetic remains at its own width.
            assert len(co['A'])==len(co['B'])==32
            comb.append((ident,kind,{**co,'Y':co['Y'][:32]},p))
            comb.append((ident+'_hi','mulhi',{**co,'Y':co['Y'][32:]},p))
        elif kind=='mux' and len(co['Y'])>32:
            assert len(co['S'])==1 and len(co['Y'])==len(co['A'])==len(co['B'])
            for j in range(0,len(co['Y']),32):
                part={k:co[k][j:j+32] for k in ('A','B','Y')}
                part['S']=co['S']
                comb.append((f'{ident}_word{j//32}',kind,part,p))
        elif kind=='pmux' and len(co['Y'])>32:
            # Preserve the select order, slicing every alternative at
            # identical bit positions (e.g. the 48-byte record coalescer).
            width=len(co['Y'])
            assert len(co['A'])==width and len(co['B'])==width*len(co['S'])
            for j in range(0,width,32):
                part={k:co[k][j:j+32] for k in ('A','Y')}
                part['B']=[bit for i in range(len(co['S'])) for bit in take(co['B'],i,width)[j:j+32]]
                part['S']=co['S']
                comb.append((f'{ident}_word{j//32}',kind,part,p))
        elif kind=='mem_v2':
            w,depth,aw,rn,wn=[num(p[k]) for k in ['WIDTH','SIZE','ABITS','RD_PORTS','WR_PORTS']]
            assert not num(p['OFFSET']) and not num(p['RD_CLK_ENABLE'])
            init=p['INIT'][::-1]
            assert len(init)==depth*w
            if wn:
                assert set(init)<=set('x0')
                assert co['WR_CLK']==ports['clk']['bits']*wn
                assert num(p['WR_CLK_POLARITY'])==num(p['WR_CLK_ENABLE'])==(1<<wn)-1
            # Write ports must have statically disjoint write masks.
            # Several such writes to one row merge on the same edge.
            for first in range(0,w,32):
                end=min(w,first+32)
                width=end-first
                array=f'm{ident}'+(f'_w{first//32}' if first else '')
                mems.append((name,array))
                ty='u8' if width<=8 else 'u16' if width<=16 else 'u32'
                values=','.join(str(num(init[j+first:j+end][::-1])) for j in range(0,len(init),w)) if not wn else '0'
                defs.append(f'static {"const " if not wn else ""}{ty} {array}[{depth}]={{{values}}};')
                for j in range(rn):
                    y=take(co['RD_DATA'],j,w)[first:end]
                    comb.append((array+'_'+str(j),'read',{'A':take(co['RD_ADDR'],j,aw),'Y':y},(array,depth)))
                used=0
                for j in range(wn):
                    enables=take(co['WR_EN'],j,w)[first:end]
                    active=set(enables)-{'0'}
                    if not active:continue
                    assert len(active)==1, name
                    m=sum(1<<i for i,b in enumerate(enables) if b!='0')
                    assert not used&m,name
                    used|=m
                    writes.append((array,take(co['WR_ADDR'],j,aw),
                                   take(co['WR_DATA'],j,w)[first:end],list(active),depth,m,width))
        else:
            comb.append((ident,kind,co,p))
    while comb:
        wait=[]
        for name,kind,co,p in comb:
            if any(type(b)==int and b not in wires for k,bits in co.items() if k!='Y' for b in bits):
                wait.append((name,kind,co,p));continue
            if kind=='read':
                addr=val(co['A']);array,depth=p
                ex=f'({addr}<{depth}u?{array}[{addr}]:0u)'
            elif kind not in ('reduce_or','reduce_bool','pmux','mux') and any(
                    len(co.get(k,[]))>32 for k in ('A','B','Y')):
                assert len(co['Y'])<=64
                body.append(f'const unsigned long long {name}_wide={wide_cell(kind,co,p)};')
                for j in range(0,len(co['Y']),32):
                    part=co['Y'][j:j+32]
                    word=name+'_part'+str(j)
                    body.append(f'const u32 {word}=(u32)({name}_wide>>{j})&{mask(len(part))};')
                    reg(word,part)
                continue
            else:ex=cell(kind,co,p)
            body.append(f'const u32 {name}=((u32){ex})&{mask(len(co["Y"]))};')
            reg(name,co['Y'])
        assert len(wait)<len(comb),str(wait[0])[:300]
        comb=wait
    # Only materialize the wide debugger payloads of a specialized
    # transfer when its RTL valid strobe is asserted. Every clock and
    # architectural register, including the strobe itself, is evaluated.
    gates={}
    if tag=='b32':
        for n,strobe in [('g7_lanes','g7_vwrite'),('g7_bytes','g7_pack'),('g7_events','g7_busy'),
                         ('npu_events','npu_busy'),('npu_hidden','npu_quant')]:
            gates[n]=val(ports[strobe]['bits'])
    if tag=='ride':
        for strobe,names in [('issue','command xy0 xy1 xy2 guard_bits'),
                             ('valid','rgb0 rgb1 rgb2 rgb3 out_x out_y'),
                             ('fetch','fx fy overlay raw0 raw1 raw2 raw3')]:
            for n in names.split():gates[n]=val(ports[strobe]['bits'])
    for n,c in ports.items():
        if c['direction']=='output':
            gate='if('+gates[n]+')' if n in gates else ''
            for word,bits in chunks(n,c):body.append(f'{gate}{word}={val(bits)};')
    # The debugger samples architectural outputs between clocks. A peek
    # recomputes only combinational logic, before any memory or DFF updates.
    if tag=='cpu':body.append('if(!advance)return;')
    if tag=='b32':
        # Debugger stop policy runs after the current outputs are visible
        # but before the edge. Evaluate the hardware once per step.
        defs.append('static u32 b32_stop;')
        body.append('if(!advance || (advance==2 && (!b32.running || b32.fault || '
                    '(b32.valid && !b32.waiting && !b32.irq_take && b32.pc==b32_stop))))return;')
    for name,bits in dff:
        body.append(f'const u32 d{name}={val(bits)};')
        nexts.append(f'{name}=d{name};')
    for array,address,bits,enables,depth,m,width in writes:
        a=val(address);data=val(bits);en=val(enables)
        if m!=(1<<width)-1:
            data=f'({array}[{a}]&~{m}u)|({data}&{m}u)'
        body.append(f'if({en} && {a}<{depth}u) {array}[{a}]={data};')
    if tag=='ride':
        # Constant-fold the same synchronous netlist, guarded by the
        # actual current registers. Any unrecognized state falls through
        # to the complete evaluator. A specialization never skips a clock.
        def state_reg(key):
            bits=design['netnames'][key]['bits']
            name=wires[bits[0]][0]
            assert all(wires[b]==(name,i,len(bits)) for i,b in enumerate(bits)),key
            return name
        phase=state_reg('phase')
        geo=state_reg('gpu.geometry.state')
        op=state_reg('gpu.engine.op')
        pipe=[state_reg(n) for n in ['fetch','valid']+[f'gpu.shader.active[{i}]' for i in range(1,5)]]
        empty=dict.fromkeys(pipe,0)
        defs.append('static inline __attribute__((always_inline)) void ride_eval(void){')
        defs.extend(body+nexts+['}'])
        variants={
            'wait':{phase:2,geo:8,op:7,**empty},
            'draw':{phase:2,op:7,**empty},
            'divide':{phase:0,geo:7,**empty},
            'setup':{phase:0,**empty},
            'resolve':{phase:3,geo:0},
            'clear':{phase:1,**empty}
        }
        branches=[]
        for label,constants in variants.items():
            test=' && '.join(f'{r}=={v}' for r,v in constants.items())
            assign=''.join(f'{r}={v};' for r,v in constants.items())
            defs.append(f'static __attribute__((noinline)) void ride_{label}(void){{')
            defs.append(assign+'ride.reset=ride.start=ride.we=0;ride_eval();}')
            branches.append(f'if({test}){{ride_{label}();return;}}')
        defs.append('static inline void ride_tick(void){')
        defs.append('if(!(ride.reset|ride.we|ride.start)){')
        defs.extend(branches+['}','ride_eval();}'])
        return '\n'.join(defs)
    if tag in ('panel','second','third'):
        # Only skip idle scan coordinates. The normal RTL still validates
        # every write, handles the boundary and swaps the page selectors.
        def counter(k):
            bits=design['netnames'][k]['bits']
            name=wires[bits[0]][0]
            assert len(bits)==10 and all(wires[b]==(name,i,10) for i,b in enumerate(bits))
            return name
        defs.append('static inline void '+tag+'_skip(void){'+counter('h')+'=799;'+counter('v')+'=524;}')
    if tag=='b32':
        # Read-only probes on architectural state. Never substitute values
        # for CPU inputs, SRAM writes, instruction fetches or host transfers.
        defs.append('#define B32_REGS '+dict(mems)['core.regs'])
        lanes=[dict(mems)[f'ram.store.lane[{i}].words'] for i in range(4)]
        defs.append('static const u32 *const B32_RAM[4]={'+','.join(lanes)+'};')
        # Specialize only on the real busy DFFs. Both register ports still
        # decode every clock, including START and concurrent commands.
        busy,offset,width=wires[ports['g7_busy']['bits'][0]]
        assert offset==0 and width==1
        npu,offset,width=wires[ports['npu_busy']['bits'][0]]
        assert offset==0 and width==1
        return '\n'.join(defs+['static inline __attribute__((always_inline)) void b32_logic(int advance){']+
            body+nexts+['}',
            'static __attribute__((noinline)) void b32_idle(int a){'+npu+'='+busy+'=0;b32_logic(a);}',
            'static __attribute__((noinline)) void b32_compute(int a){b32_logic(a);}',
            'static inline void b32_eval(int a){if('+busy+'||'+npu+')b32_compute(a);else b32_idle(a);}',
            'static inline void b32_tick(void){b32_eval(1);}'])
    if tag=='cpu':
        defs.append('#define CPU_RAM '+dict(mems)['mem'])
        return '\n'.join(defs+['static inline void cpu_eval(int advance){']+body+nexts+
                         ['}', 'static inline void cpu_tick(void){cpu_eval(1);}'])
    if tag=='second':defs.append('#define GPU_PAGES '+dict(mems)['pages'])
    if tag=='third':
        for i in range(8):
            defs.append(f'#define V6_BANK{i} '+dict(mems)[f'lane[{i}].pages'])
    if tag=='panel':defs.append('#define PAGES '+dict(mems)['pages'])
    return '\n'.join(defs+[f'static inline void {tag}_tick(void){{']+body+nexts+['}'])
header='''typedef unsigned int u32;
typedef unsigned short u16;
typedef unsigned char u8;
static inline int sx(u32 n,int w){return (int)(n<<(32-w))>>(32-w);}
'''
# Include the bridge revision in the translation unit itself. A cached
# wasm compile must not retain the previous trace ABI after a nested
# include changes while an earlier build is still in progress.
bridge_files=sorted(p for p in Path('sim').iterdir() if p.suffix in ('.c','.h'))
stamp=hashlib.sha256(b''.join(p.name.encode()+b'\0'+p.read_bytes() for p in bridge_files)).hexdigest()
header='// Bridge sources '+stamp+'\n'+header
def pins(top, name, source):
    """A standalone pin-level model. Embed the layout in the same binary."""
    modules=json.loads(Path('generated/'+source+'.json').read_text())['modules']
    if top not in modules:
        # Some frontends retain the parameterized top name after flatten.
        assert len(modules)==1 and top in next(iter(modules))
        top=next(iter(modules))
    ports=modules[top]['ports']
    del modules
    layout={}
    offset=0
    for key,desc in ports.items():
        bits=len(desc['bits'])
        layout[key]=[offset,bits,desc['direction']=='output']
        offset+=(bits+31)//32
    schema=json.dumps(json.dumps(layout,separators=(',',':')))
    code=header+emit(top, name, source)+f"""
__attribute__((visibility("default"))) const char *layout(void){{return {schema};}}
__attribute__((visibility("default"))) void *pins(void){{return &{name};}}
__attribute__((visibility("default"))) void step(void){{{name}_tick();}}
"""
    Path('generated/'+source+'.c').write_bytes(code.encode())

if __name__=='__main__':
    import sys
    if len(sys.argv)==4:
        pins(*sys.argv[1:])
    elif len(sys.argv)!=1:
        raise SystemExit("emit.py [top tag source]")
    else:
        modules=[('bf_soc','cpu'),('bf_b32_soc','b32'),('bf_ppu','ppu'),('bf_scan','panel'),('bf_scan','second'),('bf_gpu','gpu'),('bf_tmds','link'),
                 ('bf_fragment','frag'),('bf_gpu6','v6'),('bf_ride','ride'),('bf_motor6','motor'),('bf_scan8','third')]
        Path('generated/engine.c').write_text(header+'\n'.join(emit(name,tag) for name,tag in modules)+'\n'+Path('sim/bridge.c').read_text(encoding='utf8').replace('/*SIMD*/',Path('sim/vector.c').read_text(encoding='utf8')+'\n'+Path('sim/scan_cache.c').read_text(encoding='utf8')),encoding='utf8')
