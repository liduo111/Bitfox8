# Verification and development

[Home](../README.md) · [Hardware](architecture.md) · [中文说明](hardware.zh-CN.md)

## Choose a test

| Change | Local command | Evidence |
|---|---|---|
| Documentation or release packaging | `python scripts/check.py` | Local links, cartridge contents, reference images and the deployed HTML copy |
| Browser controls | `python reproduce.py --browser` | Chrome input, pause, preferences, probe and assembly history |
| RTL or assembly | `python reproduce.py --rebuild --rtl --browser` | Fresh netlists, WebAssembly, Verilator output, Icarus edge cases and browser checks |
| Web layout after the model is current | `python scripts/check.py --publish-copy` | Refreshes the copy in docs locally. Inspect the diff before committing. |

The first command uses Python 3 and Node.js. It runs the assembler and rebuilds the offline file, so use a clean checkout if diagnosing a mismatch. A failing check may leave changed files for inspection. Rebuilding a model before testing changed firmware avoids comparing a stale binary to its own old reference.

## Full rebuild

The original toolchain used Python 3.13, Node.js 24, Zig 0.14.1, Verilator 5.054, Icarus Verilog 13, Playwright and Chrome on Windows. Put node, zig, iverilog, vvp and verilator_bin on PATH. Set VERILATOR_ROOT to the Verilator share directory that contains include/verilated.cpp. Install Python Playwright and a local Chrome browser for the UI suite.

~~~sh
npm ci --ignore-scripts
python reproduce.py --rebuild --rtl --browser
python scripts/check.py --publish-copy
git diff --stat
~~~

ROM files are supplied. The main assembler also runs [the display-list builder](../site/draw.cjs) and [GPU art generator](../sim/gpu-art.cjs), [V6 texture interleaver](../sim/pack6.cjs) and [mesh builder](../sim/meshes.cjs). These Node programs run at build time. Read the [V5 guide](gpu.md) for display-list commands and the [V6 guide](gpu6.md) for shader instructions, signed geometry and memory layout. The optional `python sim/menu-art.py` command uses local Chrome and fonts to rebuild launcher textures. It can change rasterization and reference pixels. The optional `python sim/record.py` command uses Python imageio-ffmpeg and Playwright to record a silent, fixed-step tour. To regenerate the new backgrounds and actor sprites run `node sim/arcade-art.cjs` before rebuilding. With the new model in place, `node sim/arcade-covers.cjs` captures the Sky Courier and Aurora Guard tiles. The older V3 module is needed only for the original three tiles in `sim/covers.cjs`. After changing covers, run `python sim/menu-art.py` and repeat the full rebuild.

## V6 verification layers

1. Run `node sim/carts.cjs` from the repository root to assemble production ROM and the two test-only programs. Run `node sim/fragment-ref.cjs` to create the deterministic test vectors before invoking the shader bench from rtl/.
2. [wide.sv](../sim/wide.sv) compares scalar and banked rasterizers, including backpressure and nonaligned sprites. [depth.sv](../sim/depth.sv) checks signed slopes, stale Z, the final row, equal depth and the last bank. [shader.sv](../sim/shader.sv) feeds 103 programs and inserts input bubbles, stalls and changes to inactive configuration pins.
3. [The native harness](../sim/native.cpp) drives all three display paths. It checks baseline colors and clocks, switches output only at raster boundaries, commits a new program during an eight-slot frame, then tests coordinated page flips across a missed boundary. It regenerates the two historical captures and golden.csv.
4. [The browser-model replay](../sim/compare.cjs) checks each legacy path against its own captures and V6 identity against V5. Fast scanout uses a tagged image from the clocked scanner to identify output coordinates, replication, blanking and sync. Each position on all three outputs is compared with full scanout. Use `?scan=full` to exercise the clocked browser scanner.
5. [Shader](../sim/shader-check.cjs) and [geometry](../sim/mesh-check.cjs) compare the compiled hardware with separate integer oracles. These oracles are test code. Browser color output comes from the WebAssembly chip. [Chrome tests](../sim/ui.py) also cover uploads, local OBJ import, PNG and program export, register trace, input isolation and mobile widths.

For optional resource estimates run `python scripts/area.py` with a native Yosys installation and working ABC9. Set `--yosys` to an explicit executable if needed. The [reference report](../reports/xc7-blocks.txt) contains independent Xilinx 7-series mappings of four blocks. The script confirms the final checks and writes `generated/xc7-blocks.txt`. The npm Yosys dependency used for browser conversion emits word netlists and does not perform this optional step. Neither flow includes device placement, routing or physical timing.

## What an automated pass covers

- [Replay](../scripts/check.py) reassembles five games and the launcher, repackages the included WebAssembly and compares it to 40 pairs of raw captures. It checks local Markdown links and the published copy.
- [The bus bench](../sim/bus.sv) drives the public interface, overlaps all three initiators and boots [DMA](../site/dma.asm) and [shader upload](../site/pixel.asm) test firmware. Run `node sim/carts.cjs` before a standalone Icarus run from rtl/. [The WASM host replay](../sim/lab.cjs) runs as part of sim/compare.cjs. See [bus acceptance criteria](bus.md).
- [CI](../.github/workflows/verify.yml) also builds a fresh Verilator model on Linux. It runs the top level, compares the resulting state and pixels with the shipped model, and checks for changes in the captured files. It runs [whole-game CPU tests](../sim/gameplay.sv) through a win, retry and loss in each game. Icarus tests [rasterization](../sim/raster.sv) against analytical pixel expectations. It also covers the serializer and the button / display boundary tests.
- The [Verilator control file](../sim/verilator.vlt) tells older versions to track individual TMDS bits and shader stage indices separately. Shader feedback goes from stage 4 registers to the stage 0 multiplexer. Treating the entire array as one signal obscures those registers in Verilator 5.020. Combinational loop diagnostics remain enabled. See the [Verilator control file reference](https://verilator.org/guide/latest/control.html). Width diagnostics are suppressed in the Verilator builds. A passing run is a functional regression result.
- [The browser compiler](../sim/emit.py) supports a limited single-clock cell set, treats unknown bits as zero and skips idle clocks in its bridge. Independent RTL runs cover the physical input logic, and Icarus handles four-state checks in the directed benches.
- The 40 capture pairs include repeated paused frames. Both screen.bin and gpu.bin use little-endian RGB565, 614,400 bytes per 640 × 480 image. Each row of [golden.csv](../generated/golden.csv) records button events, bank, cursor, settings page, preferences, pause, automatic control and front-page index.
- [Published reports](../reports/) are reference results from the V6.0 engineering package. New local logs go to generated/. Save the command, environment, first failing location and reason for any intentional change in a pull request.

The [Vivado utility](../tools/vivado-check/README.md) is the historical standalone CPU preflight. It is separate from V6 system verification. Neither simulated raster timing nor functional simulation measures a physical FPGA's maximum clock or link quality.
