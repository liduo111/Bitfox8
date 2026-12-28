// Measure the two actual trajectories. With an output directory, also stream
// both scanout planes and signed mono PCM tracks for ridge-duel.py.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const driver = require('../site/driver.js');
const model = require('../experiments/driver/driver.json');
const module8 = new WebAssembly.Module(fs.readFileSync(path.join(__dirname, '../generated/bitfox.wasm')));
const destination = process.argv[2];
const count = 476;

function race(neural) {
    const chip = new WebAssembly.Instance(module8).exports;
    const ram = new Uint8Array(chip.memory.buffer, chip.ram(), 256);
    const s = new Uint32Array(chip.memory.buffer, chip.state(), 32);
    const gpu = new Uint32Array(chip.memory.buffer, chip.v6_stats(), 32);
    const image = Buffer.from(chip.memory.buffer, chip.v6_image() + 48 * 640 * 2, 640 * 384 * 2);
    const name = neural ? 'host' : 'cpu';
    const open = ext => destination && fs.openSync(path.join(destination, name + ext), 'wx');
    const video = open('.rgb565'), audio = open('.s16');
    chip.scan_mode(1);
    chip.power();
    // Disable AUTO through the launcher only for the software network.
    for (const k of (neural ? [0,1,4,4,8,1,4] : [0,1,1,4])) assert.equal(chip.step(k,0,0), 1);
    const port = neural ? driver.attach(chip, model) : null;
    const frames = [];
    let held = 0;
    try {
        for (let i = 0; i < count; i++) {
            if (i) {
                assert.equal(s[16], 0);
                const key = neural ? port.decide(ram).level : 0;
                assert.equal(chip.step(key & ~held, key, 0), 1);
                held = key;
            }
            assert.equal(s[0], 6);
            assert.equal(s[5], neural ? 0 : 1);
            const start = chip.motor_pcm(800);
            if (destination) {
                fs.writeFileSync(video, image);
                fs.writeFileSync(audio, Buffer.from(chip.memory.buffer, start, 1600));
            }
            frames.push({
                update:i + 1, x:ram[2] - 128, speed:ram[7], rank:9 - ram[5], hp:ram[13],
                distance:ram[0] + 256 * ram[1], instructions:s[8], triangles:gpu[15], clocks:gpu[0]
            });
        }
        assert.equal(s[16], 1);
    } finally {
        if (destination) { fs.closeSync(video); fs.closeSync(audio); }
    }
    const last = frames.at(-1);
    assert.equal(last.rank, 1);
    assert.equal(last.hp, 3);
    const sum = k => frames.reduce((n, f) => n + f[k], 0);
    console.log(name, frames.length, 'updates, P1, 3 HP,', sum('triangles'), 'triangles,', sum('clocks'), 'GPU clocks');
    return frames;
}

const cpu = race(false), host = race(true);
const dx = cpu.map((a, i) => {
    for (const k of ['update', 'speed', 'distance', 'rank', 'hp']) assert.equal(a[k], host[i][k]);
    return a.x - host[i].x;
});
const different = dx.filter(Boolean).length;
const max = Math.max(...dx.map(Math.abs));
assert.equal(different, 275);
assert.equal(max, 8);
console.log('PASS equal speeds, distances, ranks and HP. Different lateral positions on', different,
    'updates. Max absolute difference', max, 'game units, first at update', dx.findIndex(v => Math.abs(v) === max) + 1);
if (destination) fs.writeFileSync(path.join(destination, 'race.json'), JSON.stringify({cpu, host}), {flag:'wx'});
