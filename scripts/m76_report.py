"""Build the bilingual, offline M76 measurement report from reviewed CSVs."""
import argparse
import csv
import io
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FILES = ('async', 'area', 'workloads', 'transfer', 'stride', 'cache', 'concurrent', 'cpu', 'ddr')


def build(publish=False):
    sources, tables = {}, {}
    for name in FILES:
        sources[name] = (ROOT / f'reports/m76-{name}.csv').read_text(encoding='utf8')
        rows = list(csv.DictReader(io.StringIO(sources[name])))
        if not rows or any(None in row or None in row.values() for row in rows):
            raise ValueError(f'Invalid table {name}')
        tables[name] = rows
    if len(tables['async']) != 16 or len(tables['cache']) != 12:
        raise ValueError('Expected both arrays, two bus modes and all cache controls')
    for row in tables['transfer']:
        if abs(float(row['tile_aggregate']) - 2 * int(row['bytes']) / int(row['tile_window'])) > 1e-6:
            raise ValueError('Directional byte count disagrees with the trace')
    payload = json.dumps({'csv':sources, 'rows':tables}, ensure_ascii=False, separators=(',', ':'))
    template = (ROOT / 'site/m76-report.html').read_text(encoding='utf8')
    if template.count('@@MEASUREMENTS@@') != 1:
        raise ValueError('Expected one data slot')
    buf = template.replace('@@MEASUREMENTS@@', payload.replace('<', r'\u003c')).encode()
    out = ROOT / 'generated/Bitfox8-V7.6-memory.html'
    out.parent.mkdir(exist_ok=True)
    out.write_bytes(buf)
    public = ROOT / 'docs/m76.html'
    if publish:
        public.write_bytes(buf)
    if not public.exists() or public.read_bytes() != buf:
        raise SystemExit('Review the M76 report and run python scripts/m76_report.py --publish-copy')
    print('PASS', out.name, len(sources), 'CSV files,', sum(map(len,tables.values())), 'measurements')


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--publish-copy', action='store_true')
    build(cli.parse_args().publish_copy)
