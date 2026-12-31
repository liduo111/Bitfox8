"""Machine-check M76 steering, arbitration, coherence and DMA control with native Yosys SAT."""
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse
import os
import subprocess

ROOT=Path(__file__).resolve().parents[1]
HARNESS='sim/m76_formal.sv'
SWITCH='rtl/bf_m76_switch.v'
BANK='rtl/bf_m76_bank.v'
CACHE='rtl/bf_m76_cache.v'
QUEUE='rtl/bf_m76_queue.v'
WALK='rtl/bf_m76_walk.v'
FIFO='rtl/bf_fifo4.v'
ROUTE=[SWITCH,BANK]
VERDICT='SUCCESS'
def solve(tool,sources,name,opts,title,expose='',expect=VERDICT):
    cmd='read_verilog -sv -Irtl '+' '.join(sources)+'; '
    if name=='walk':cmd+='chparam -set HEADER 1 bf_m76_walk; '
    if expose:cmd+='proc; expose '+expose+'; '
    cmd+=(f'read_verilog -sv {HARNESS}; prep -top m76_{name}_proof -flatten; '
          'memory_map; opt_clean; check -assert; sat '+opts)
    if name=='cdc':cmd=cmd.replace('; sat ','; clk2fflogic; opt_clean; sat ')
    # Keep the OSS CAD Suite DLLs local to Yosys. Prepending them to
    # system PATH can break an independent Icarus installation on Windows.
    env=os.environ.copy()
    suite=Path(tool).parent.parent
    if os.name=='nt' and Path(tool).is_absolute() and (suite/'lib').is_dir():
        env['PATH']=os.pathsep.join([str(suite/'lib'),str(Path(tool).parent),env['PATH']])
    r=subprocess.run([tool,'-p',cmd],cwd=ROOT,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,
                     encoding='utf8',errors='replace')
    if r.returncode or expect not in r.stdout:
        raise RuntimeError(f'{title} (Yosys exit {r.returncode})\n'+r.stdout[-1700:])
    print('PASS',title,flush=True)

def run(tool):
    def test(sources,name,goal,depth,title,options='',expose=''):
        cmd=f'-verify -seq {depth} -prove-skip {depth-1} -prove {goal} 1 '+options
        solve(tool,sources,name,cmd,title,expose)
    test([SWITCH],'steer','safe',1,'all bank windows, lane permutation inverse and 10-way mux')
    test(ROUTE,'pick','safe',1,'weighted arbiter exclusivity and work conservation')
    for n,goal in [(4,'scalar_progress'),(12,'progress')]:
        test(ROUTE,'pick',goal,n+2,f'progress within {n} primary opportunities',
             '-set reset 0 -set-at 1 reset 1')
    for n,goal,text in [
        (1,'safe','per-bank address, same-row exclusion, multicast, writer and atomic exclusivity'),
        (2,'transition','atomic reservation and pending-row exclusion'),
        (3,'read_progress','a continuously requested bank read advances in at most three ticks'),
        (4,'write_progress','a continuously requested bank write advances in at most four ticks')]:
        test(ROUTE,'bank',goal,n,text)
    solve(tool,ROUTE,'bank','-seq 1 -set witnessed 1 -show witnessed',
          'reachable simultaneous multicast and unrelated write',expect='model found')
    for name,title in [('l1','same-edge snoop, refill, eviction tag and cold lookup'),
                       ('l2','merged scalar responses and stale refill exclusion on L2 hit')]:
        test([SWITCH,CACHE],name,'safe',2,title)
    q=' '.join('bf_m76_queue/'+k for k in 'credits queued done push pop owned owner dirty'.split())
    solve(tool,[QUEUE,FIFO],'queue','-verify -tempinduct -seq 1 -maxsteps 5 -prove safe 1',
          'queue induction, four credits spanning queued, active and completed work',q,'Induction step proven')
    solve(tool,[QUEUE,FIFO],'queue','-seq 7 -set-at 7 full_and_done 1 -show full_and_done',
          'reachable full queue with active work and unread completions',q,'model found')
    test([WALK],'walk','safe',2,'4 KiB split, stable stalls and burst increment',expose='bf_m76_walk/left')
    cdc=['rtl/bf_m76_cdc.v']
    clocks=('-set-at 1 sclk 0 -set-at 1 mclk 0 -set-at 2 sclk 1 -set-at 2 mclk 1 '
            '-set reset 0 -set-at 1 reset 1 -set-at 2 reset 1 ')
    solve(tool,cdc,'cdc','-seq 25 -verify -prove safe 1 -prove-skip 2 '+clocks,
          '25-step CDC, independently scheduled clocks, no skipped or duplicated labels, stable backpressure')
    solve(tool,cdc,'cdc','-seq 25 -set-at 25 witnessed 1 -show witnessed '+clocks,
          'reachable CDC witness, stalled output plus eight pending labels',expect='model found')
    (ROOT/'generated').mkdir(exist_ok=True)
    with TemporaryDirectory(prefix='m76-proof-',dir=ROOT/'generated') as temp:
        for source,name,orig,replacement,goal,n,desc in [
            (BANK,'bank','row==dest','row!=dest','safe',1,'same-row collision disabled'),
            (CACHE,'l2','load && !killed','load','safe',2,'snoop ignored during refill'),
            (SWITCH,'steer','row[0]^row[2]','row[2]','safe',1,'bank bit omitted')]:
            text=(ROOT/source).read_text(encoding='utf8')
            assert text.count(orig)==1
            mutant=Path(temp)/'incorrect.v'
            mutant.write_text(text.replace(orig,replacement),encoding='utf8')
            files=([SWITCH] if source!=SWITCH else [])+[mutant.relative_to(ROOT).as_posix()]
            opts=f'-seq {n} -prove-skip {n-1} -prove {goal} 1 -show {goal}'
            solve(tool,files,name,opts,'negative control, '+desc,expect='model found: FAIL')

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--yosys',default='yosys')
    run(parser.parse_args().yosys)
