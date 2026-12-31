"""Force both worker completion orders before the independent N75 SDK replay."""
import contextlib
import io
from pathlib import Path
import sys
from threading import Event
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
import n75_batch as batch

sizes = [1, 10, 15, 16, 17, 21, 22, 32, 33, 64, 65, 128]
rows = {int(row.split(',')[0]): row for row in batch.REPORT.read_text(encoding='utf8').splitlines()[1:]}
expected = [batch.HEADER, *(rows[n] for n in sizes)]
reference = (ROOT / 'reports/n75-kit.log').read_text(encoding='utf8').splitlines()
messages = [line for line in reference if line.startswith('PASS B32, G7 × 4, N75 × 4,')]
assert len(messages) == 2


def replay(first):
    done = Event()
    completed = []
    sample = batch.sample

    def fixture(cmd, **kwargs):
        return '\n'.join([batch.HEADER, *(rows[int(n)] for n in cmd[2:])])

    def ordered(group):
        if sum(group) != first:
            assert done.wait(timeout=10), 'first worker did not finish'
        result = sample(group)
        completed.append(sum(group))
        done.set()
        return result

    output = io.StringIO()
    with patch.object(batch.subprocess, 'check_output', fixture), patch.object(batch, 'sample', ordered):
        with contextlib.redirect_stdout(output):
            assert batch.sweep(sizes, 2) == expected
    assert completed == [first, sum(sizes) - first]
    assert output.getvalue().splitlines() == messages, (completed, output.getvalue())


for count in (208, 216):
    replay(count)
print('PASS both N75 worker orders produce identical rows and progress logs')
