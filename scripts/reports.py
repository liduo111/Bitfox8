"""Publish curated local evidence after reviewing a complete RTL/browser run."""
from pathlib import Path
import re

root=Path(__file__).resolve().parents[1]
src=root/'generated'
dst=root/'reports'
names='isa program65 dashboard lab isa-check fox-check cli-check fox-stress fox-video fox-ui serial edges bus gameplay raster wide depth shader ridge course motor native-test shader-check mesh-check comparison race-regression ui ridge-ui dot-check inference duel'.split()

names.extend('b32 b32-stress b32-video b32-cli b32-capture native32-test b32-ui b32-vectors b32-cross'.split())
names.extend('fox2-check fox2-cli fox2-stress fox2-video fox2-vectors fox2-cross fox2-ui'.split())
names.extend('runtime-stress runtime-replay runtime-digits runtime-vectors runtime-cross runtime-ui'.split())
names.extend('banks fabric xmem-axi xmem-stress xmem-workloads nativemem-test soc-ui'.split())
names.extend('g7 g7-stress g7-cli g7-bench g7-offload nativeg7-test native32-g7 b32-g7 g7-ui'.split())

names.extend('n75-array nativen75-test n75-check n75-native n75-tensors n75-ui'.split())


def get(name):
    return (src/name).read_bytes().decode('utf8').replace('\r\r\n','\n').replace('\r\n','\n')

def write(name,text):
    if re.search(r'[A-Za-z]:[\\/]|/home/|/Users/|/tmp/|github_pat_|ghp_',text):
        raise ValueError('Review machine-specific lines in '+name)
    clean='\n'.join(line.rstrip() for line in text.strip().splitlines())+'\n'
    (dst/name).write_bytes(clean.encode('utf8'))

if __name__=='__main__':
    reports={n+'.log':get(n+'.log') for n in names}
    for name,res in reports.items():
        if 'PASS' not in res or 'FAIL' in res or 'FATAL' in res:raise ValueError(name)
    if '2400 PCM samples' not in reports['race-regression.log']:raise ValueError('native comparison')
    if '475 manual decisions' not in reports['ridge.log']:raise ValueError('manual inputs')
    if '475 inferences' not in reports['inference.log']:raise ValueError('host policy')
    if 'PASS host INT8 closed loop' not in reports['ridge-ui.log']:raise ValueError('browser pilot')
    if '921600 matching pixels' not in reports['native-test.log']:raise ValueError('top-level download')
    if '380800 PCM samples' not in reports['fox-video.log']:raise ValueError('Fox race A/B')
    if '476 race updates' not in reports['b32-cross.log']:raise ValueError('B32 RTL cross-check')
    if '29245440 pixels per mode' not in reports['b32-video.log']:raise ValueError('B32 GPU replay')
    if '29,245,440 RGB565 pixels and 380,800 PCM samples' not in reports['fox2-video.log']:raise ValueError('Fox 2 GPU replay')
    if '1024 full results' not in reports['fox2-video.log']:raise ValueError('Fox 2 matrix product')
    if '2048 seeded' not in reports['runtime-stress.log']:raise ValueError('Fox allocator coverage')
    if '2000 images through B32' not in reports['runtime-digits.log']:raise ValueError('Fox digit input coverage')
    if '214 full SRAM' not in reports['runtime-cross.log']:raise ValueError('Fox runtime RTL coverage')
    if 'zero page errors' not in reports['runtime-ui.log']:raise ValueError('Fox runtime browser coverage')
    for name,needle in [('banks','520 unique tickets'),('fabric','8-way contention'),
                         ('xmem-axi','65536 different 16-bit strobes'),
                         ('xmem-stress','2048 seeded'),('xmem-stress','CAUSE 2'),
                         ('nativemem-test','16384 INT32 results, 2431761 CPU clocks'),
                         ('nativemem-test','8 unique stripes, B32 4 + software peer ports 2 + 2'),
                         ('xmem-workloads','48000 activations, 20000 scores'),
                         ('native32-test','128 KiB DMA overlapped'),('soc-ui','zero page errors'),
                         ('g7-stress','all 66 ISA operations observed'),('g7-ui','zero page errors'),
                         ('nativeg7-test','24 independent AXI executions'),('g7-bench','24 native Verilator rows'),
                         ('g7-offload','twelve B32-owned jobs'),
                         ('native32-g7','131072 MAC beats'),('b32-g7','921600 pixels and 2400 samples')]:
        if needle not in reports[name+'.log']:raise ValueError(name+' coverage')
    if reports['nativen75-test.log'].count('16777216 signed INT8 triples')!=2:
        raise ValueError('N75 packed product coverage')
    if reports['n75-native.log'].count('PASS N75 pins job')!=19:
        raise ValueError('N75 native packet coverage')
    reports['n75.csv']=get('n75.csv')
    summaries=[]
    for n in 'bf_ppu bf_gpu bf_fragment bf_gpu6 bf_ride bf_motor6 bf_scan8 bf_scan bf_serial bf_soc bf_b32_soc bf_tmds bitfox_system bitfox_system_b32'.split():
        log=get(n+'.log')
        begin=log.rindex('Executing CHECK pass')
        end=log.index('Executing JSON backend.',begin)+len('Executing JSON backend.')
        if 'Found and reported 0 problems.' not in log[begin:end]:raise ValueError(n)
        summaries.append(n+'\n'+log[begin:end])
    reports['yosys-summary.txt']='\n\n'.join(summaries)
    reports['verilator.log']=get('verilator.log')
    if get('g7-timings.csv')!=get('g7-native.csv'):raise ValueError('G7 counter mismatch')
    reports['g7-timings.csv']=get('g7-timings.csv')
    reports['g7-offload.csv']=get('g7-offload.csv')
    for name,data in reports.items():write(name,data)
    print('Saved',len(reports),'reference reports. Regenerate optional XC7 and legacy comparisons separately.')
