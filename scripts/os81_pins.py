"""Cross-check FoxOS and FoxRT on four-state full-system RTL."""
import json
from q8_pins import GEN, run, replay_pins
from q8_area import CONFIGS

if __name__ == '__main__':
    GEN.mkdir(exist_ok=True)
    run('node', 'sim/os81-pins.cjs')
    schema = json.loads((GEN/'os81-pins.json').read_bytes())
    top, sources, _ = CONFIGS['soc-4p']
    replay_pins(schema, 'os81', 'FoxOS + FoxRT 4P', top+' #(.SYSTEM(1),.ASYNC_DDR(0))', sources.split())
