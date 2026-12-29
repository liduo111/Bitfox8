"""Independent, pure Python arithmetic and trace checks for the V6.9 data kit."""
from pathlib import Path
import csv
import hashlib
import json
import struct

base = Path(__file__).resolve().parent

def load(name):
    return (base / name).read_bytes()

def rows(name):
    return list(csv.DictReader(load(name).decode().splitlines()))

if not __debug__:
    raise SystemExit('Run without -O to enable all comparisons')
for entry in load('SHA256SUMS.txt').decode().splitlines():
    digest, name = entry.split('  ', 1)
    assert hashlib.sha256(load(name)).hexdigest() == digest, name
data = json.loads(load('fabric.json'))
assert data['version'] == '6.9.0'
for copy in data['copy']:
    for key in ('legacy', 'wide'):
        t = copy[key]
        assert sum(t[k] for k in ('input','run','collect','output')) == t['total']
    assert copy['engine'] == copy['bytes']//16 + 2

for test in data['contention']:
    pitch = test['pitch']
    seen, beats, waits = set(), [0]*4, [0]*8
    positions = [0]*8
    for row in rows(f'pitch-{pitch}.csv'):
        cycle, port, bank = (int(row[k]) for k in ('cycle','port','bank'))
        assert 0 <= cycle < test['cycles'] and 1 <= port <= 4
        address = int(row['address'])
        assert bank == (address >> 4) & 3
        expected = 0x20000000 + (port >= 3)*65536 + (port%2 == 0)*131072
        assert address == expected + pitch*positions[port]
        assert row['op'] == ('READ' if port%2 else 'WRITE')
        if row['accepted']=='1':
            assert (cycle, bank) not in seen
            seen.add((cycle, bank))
            beats[bank] += 1
            positions[port] += 1
        else:
            waits[port] += 1
    assert positions[1:5] == [128]*4
    assert beats == test['counts']['banks'] and sum(waits) == test['waits']
    assert waits == [p['wait'] for p in test['counts']['ports']]
for n in [1,2]:
    log = rows(f'tickets-{n}.csv')
    ids = [[int(r['ticket']) for r in log if r['port']==str(p)] for p in [6,7]]
    assert [len(line) for line in ids] == [32,32]
    if n==1:
        assert sorted(ids[0]+ids[1]) == list(range(64))
    else:
        assert ids[0] == ids[1] == list(range(32))
print('PASS copy accounting, all competing DMA addresses and bank conflicts, 128 ticket replies')

src = load('tile-input.bin')
assert len(src)==98308 and src[32768:]==bytes(65540)
ab = struct.unpack_from('<32768b',src)
out = struct.unpack('<16384i',load('tile-output.bin'))
for y in range(128):
    a = ab[128*y:128*(y+1)]
    for x in range(128):
        bt = 16384+128*x
        assert sum(v*ab[bt+i] for i,v in enumerate(a)) == out[y*128+x], (y,x)
times = rows('tile-times.csv')
assert len(times)==96
for m in data['tiles']:
    layout = '32x32x32' if m['quadrants'] else '16x32x128'
    selection = [r for r in times if r['layout']==layout and int(r['serial'])==m['serial']]
    assert len(selection)==m['tiles'] and m['corner']==out[0]
    sent = 0
    for i, row in enumerate(selection):
        assert int(row['tile'])==i and int(row['left'])==(i%4)*32
        assert int(row['top']) == (i//4)*(32 if m['quadrants'] else 16)
        sent += int(row['clocks']) + 1
        assert sent==int(row['cumulative'])
    assert sent < m['run'] and m['cpu'] + m['tiles'] + 1 == m['run']
    assert m['total']==m['input']+m['run']+m['output']
print('PASS 16384 independent INT32 products and 96 tile checkpoints')

batch = load('batch-input.bin')
assert struct.unpack_from('<II',batch)==(0x39465842,10)
weights = struct.unpack_from('<1776b',batch,16)
bias = struct.unpack_from('<34i',batch,1792)
result = load('batch-output.bin')
assert len(batch)==2688 and len(result)==480
for item in range(10):
    image = batch[2048+64*item:2048+64*(item+1)]
    hidden = []
    for j in range(24):
        dot = bias[j]+sum(x*weights[j*64+k] for k,x in enumerate(image))
        hidden.append(min(127,max(0,(dot+256)//512)))
    values = [bias[j+24]+sum(h*weights[1536+j*24+k] for k,h in enumerate(hidden)) for j in range(10)]
    expected = values+[values.index(max(values)),data['batch']['examples']['kernel']]
    assert struct.unpack_from('<12i',result,48*item) == tuple(expected)
    assert expected[10]==item
print('PASS 100 model scores, 10 classifications and the kernel cycle records')
