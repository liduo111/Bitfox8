# Verification and development

[Home](../README.md) · [Hardware](architecture.md) · [中文说明](hardware.zh-CN.md)

## FoxOS and FoxRT

Compare the [task lanes](../docs/images/os81-tasks.png), [instruction trace](../docs/images/os81-trace.png) and [schedule search](../docs/images/os81-bench.png) in the captured lab. `python sim/os81-demo.py --stills` records these views with Playwright. Run without `--stills` to build the bilingual tour with FFmpeg.

Start with `python scripts/os81.py` for the checked-in model. [The guide](foxos.md) lists the toolchain, standalone SDK and separate training commands. In a full checkout after `npm ci --ignore-scripts`, run `python scripts/os81.py --all --jobs 2`, `tclsh sim/q8-probe.tcl` and `python scripts/os81_area.py`. The last command is a separate XC7 resource experiment. Supply `--yosys PATH` to select a native binary. For the offline lab, `python scripts/os81_page.py --publish-copy` refreshes the standalone copy and `python scripts/check.py --publish-copy` builds and checks the integrated console.

- The [kernel suite](../sim/os81-kernel.cjs) reconstructs the saved registers and return PC, tests preemption and event ordering, and compares 32 time-slice configurations. [Relay](../sim/os81-queues.cjs) stresses independent FIFO queues, contention, wraparound, invalid submissions and a device retry.
- [Hardware tests](../sim/os81-check.cjs) cover early and late watchdog faults, publication ordering, retry, cold and resident timing. A local [formal proof](../sim/os81_formal.sv) also checks that the intentionally incorrect inclusive-bound variant fails.
- [The search](../sim/os81-search.cjs) uses development inputs. Keep the held-out set, original CPU image, common geometry and tuned controls separate. Check every score, device readback and timing field before changing [benchmarks](../reports/os81-bench.csv). The [numerical reference](../scripts/os81_reference.py) reports arithmetic equality and label accuracy independently.
- [Icarus](../reports/os81-pins.log) compares four-state pins. [Verilator](../reports/os81-native.log) replays 20 jobs from host transactions. [Playwright](../sim/os81-ui.py) verifies cursor and editor behavior, error paths, raw pixels, mobile layouts and downloads. Each exported example is replayed through the command line. Run `python scripts/os81_kit.py` after changes to packaged inputs.

## Q8 quad-core and Fox 4

To isolate cross-launch state, run `node sim/q8-relaunch.cjs --stress`. It exercises all eight physical designs with six dynamic chunk sizes, variable active cores and zero-length or partial jobs. Each run checks the complete histogram, prefix scan, per-worker sums, final output, guard regions and an independent sentinel in shared memory across program replacements.

[Start with the design and measurement guide](q8.md). With Python 3.11+ and Node.js 22 or 24, `python scripts/q8.py` checks bundled circuits, source, compiler, pin-level memory ordering and result digests. `python scripts/q8.py --stress --numpy --design` adds independent numerical checks, [28 fixed-image runs](../reports/q8-scale.csv), [224 scheduling trials](../reports/q8-design.csv) and 18,432 combinations of resource limits. These tests execute the specified Q8 hardware model. JavaScript drives pins and checks outputs.

For a clean rebuild, install the dependencies used by the `quad` job in [verify.yml](../.github/workflows/verify.yml). Use `npm ci --ignore-scripts` and put Zig 0.14.1 on PATH. Install Icarus, Yosys, Tcl, Verilator, a C++20 compiler, NumPy, Playwright and Chrome. Windows builds use Zig C++ and need `VERILATOR_ROOT`. Set `--jobs 1` to limit peak compiler memory.

```sh
tclsh sim/q8-probe.tcl
python scripts/q8.py --all --jobs 2
python scripts/q8_area.py --yosys yosys
python scripts/check.py --publish-copy
python sim/q8-ui.py
python scripts/q8_kit.py
```

Compare [four-state pins](../reports/q8-pins.log), [selected SAT properties and negative controls](../reports/q8-proof.log), [native Verilator](../reports/q8-native.log), [Chrome](../reports/q8-ui.log) and [the extracted SDK](../reports/q8-kit.log). The native test replays full-size matrix and neural workloads with hardware accelerators idle and separately overlaps four cores with G7, N75 and DMA. It checks the entire output after each run. Keep arithmetic parity independent from label accuracy.

The area script runs separately and writes `generated/q8-area.csv` and `generated/xc7-q8.txt`. Match the recorded Yosys revision for absolute comparisons. These estimates precede placement and routing. Review changed reports before rebuilding the HTML because their tables are embedded. Use `python scripts/q8_page.py --check` to check the standalone copy and `python sim/q8-ui.py --url https://liduo111.github.io/Bitfox8/` to verify both deployed launchers.

## M76 system regression

[Design, measurement windows and supported tools](m76.md) · [RTL checks](../reports/m76-check.log) · [Browser](../reports/m76-ui.log) · [Native](../reports/m76-native.log) · [Formal](../reports/m76-proof.log)

```sh
python scripts/m76.py
node tools/m76.cjs boot --program fields
python scripts/m76.py --all --jobs 2
tclsh sim/m76-probe.tcl
python scripts/m76_kit.py
```

The first two commands run from a checkout with Python and Node. The full suite adds the locked npm dependencies, Zig 0.14.1, Icarus, Yosys, Verilator, a C++20 toolchain, Playwright and Chrome. Run `npm ci --ignore-scripts` before rebuilding. The longer `--search` sweep is included in `--all`. Compare `reports/m76-*.csv` and `generated/m76-results.json` with the rerun, including both array sizes and the independent clocks. Use `python scripts/m76_area.py --yosys yosys` for the separate synthesis study. The portable memory kit has a smaller list of requirements in its README.

The [offline report](../docs/m76.html) reads all ten tables from the checkout. `python sim/m76-report-ui.py` checks both languages, 24 layouts, all 224 timing pairs and every download. `node sim/m76-sweep.cjs --jobs 3` compares all [670 configurations](../reports/m76-sweep.csv) against reviewed clocks and bank grants. For an independent reference, run `python scripts/n75_kit.py` and `python scripts/m76_kit.py`, install NumPy (CI uses 2.1.3) and run `python scripts/numpy_kit.py`. The [kit replay](../reports/m76-kit.log) and [NumPy run](../reports/m76-numpy.log) record the expected output. The [checker](../sim/numpy-check.py) reconstructs the signed matrix product, all hidden activations and class scores, and RGB scanlines from [measured buffers](../sim/numpy-export.cjs).

## N75 compatibility experiments

The NPU sweep uses Icarus Verilog 13.0 for four concurrent four-state simulations. The NPU job builds the [pinned upstream release](https://github.com/steveicarus/iverilog/tree/dfeee909ed9f20b4870dd93423156c0170c0e1ff) in a temporary directory. Other jobs retain the runner's distribution packages. For slower hosts, reduce `--jobs` to one. That changes elapsed host time without changing the simulated circuits, stimuli or clock counts.

## Choose a test

| Change | Local command | Evidence |
|---|---|---|
| Documentation or release packaging | `python scripts/check.py` | Local links, cartridge contents, reference images and the deployed HTML copy |
| [N75](n75.md) | `node sim/n75-check.cjs --stress`, `node sim/n75-bench.cjs --stress`, `node sim/n75-tensors.cjs --stress` | [Adversarial cases](../reports/n75-check.log), [three compute engines](../reports/n75.csv), [tensor plans](../reports/n75-tensors.log) |
| Race frames, spatial tiling | `node sim/n75-vision.cjs --stress`, append `--native` after a full RTL run | [Original RGB565 frames and eight integer feature maps](../reports/n75-vision.log) |
| N75 batch | `python scripts/n75_batch.py --run --jobs 4`, `python sim/n75-batch-ui.py` | [150 sizes](../reports/n75-batch.csv), [1,800 budget boundaries](../reports/n75-batch-ui.log) |
| N75 traces, Icarus 13 | `python scripts/n75_report.py --simulate --waves --jobs 2`, `node sim/n75-events.cjs`, `python scripts/n75_waves.py --pack` | [91,748 sampled clocks](../reports/n75-waves.json) and [trace summary](../reports/n75-waves.log) |
| N75 control, address ranges, arbiter and gather | `python scripts/n75_proof.py` | [Induction, reachable witnesses and two negative controls](../reports/n75-proof.log) |
| Packed product | `python reproduce.py --g7-only --browser` | [Every signed input triple twice](../reports/nativen75-test.log) and [Icarus pipeline stress](../reports/n75-array.log) |
| N75 RTL and lab | `python scripts/n75_report.py --simulate`, `python reproduce.py --g7-only --browser`, `python sim/n75-ui.py` | [Four sizes](../reports/n75-scale.csv), [19 native packets](../reports/n75-native.log), [browser](../reports/n75-ui.log) |
| XC7 efficiency | `python scripts/area.py --npu`, then review `generated/xc7-npu.txt` and run `python scripts/n75_report.py` against the reviewed references | [Full counts](../reports/xc7-npu.txt), [normalized performance](../reports/n75-devices.csv) |
| G7 compute | `python reproduce.py --g7-only --browser`, `python scripts/g7_kit.py` | [ISA and stress](../reports/g7-stress.log), [native counters](../reports/g7-timings.csv), [graphics](../reports/b32-g7.log) and [browser](../reports/g7-ui.log) |
| B32 shared memory | `python reproduce.py --fabric-only` | [Bank scheduler](../reports/banks.log), [AXI4 and DMA](../reports/fabric.log), [host stress](../reports/xmem-stress.log) and [Verilator matrix](../reports/nativemem-test.log) |
| SoC workbench | `python sim/soc-ui.py`, `python scripts/fabric_kit.py` | [Live interactive tests](../reports/soc-ui.log) and independent Python arithmetic from binary downloads |
| Release cartridge ZIP | `python scripts/cartridges.py` | Build, unpack, reassemble, and execute nine BFX1 and seventeen BFX2 images |
| Fox 2 compiler and ABI | `node sim/fox2-check.cjs`, `node sim/fox2-cli.cjs`, `node sim/fox2-random.cjs --stress` | Static errors, bounds, pressure, guards, calls, flags and arithmetic |
| Fox 2 full comparisons | `node sim/fox2-bench.cjs --video`, `python scripts/benchmarks.py` | Seven variants per workload, timers, full output, per-update clocks and 8,192 stores including dynamic buffers |
| Fox 2 workbench | `python sim/fox2-ui.py` | Offline editing, file round trips, live measurements, breakpoints and touch |
| Fox libraries and allocator | `node sim/fox2-runtime.cjs --stress`, `node sim/fox2-runtime-replay.cjs` | Independent allocator, Q15, matrix shapes, correct errors and exact counts |
| Fox input and runtime UI | `node sim/fox2-digits.cjs --stress`, `python sim/runtime-ui.py` | 2,000 B32 input streams, manual ink, heap, tasks, CSV and library breakpoints |
| B32 architecture and assembler | `node sim/b32-check.cjs --stress`, `node sim/b32-cli.cjs` | Encodings, arithmetic, branch, memory, alignment, interrupts, fault recovery, package and CLI |
| B32 race or model | `node sim/b32-race.cjs --video` | All four implementations, B32 pixel and PCM output |
| B32 system with a current model | `python reproduce.py --rtl --b32-only` | Icarus publication, four-state comparison and independent top-level Verilator |
| Fox source or CLI | `node sim/fox-check.cjs`, `node sim/cli-check.cjs`, `node sim/fox-race.cjs` | Arithmetic, diagnostics, files, scene state and counters. Rebuild when the boot image changes. |
| Browser controls | `python reproduce.py --browser` | Chrome input, pause, preferences, probe and assembly history |
| RTL or assembly | `python reproduce.py --rebuild --rtl --browser` | Fresh netlists, WebAssembly, Verilator output, Icarus edge cases and browser checks |
| Web layout after the model is current | `python scripts/check.py --publish-copy` | Refreshes the copy in docs locally. Inspect the diff before committing. |

The first command uses Python 3 and Node.js. It runs the assembler and rebuilds the offline file, so use a clean checkout if diagnosing a mismatch. A failing check may leave changed files for inspection. Rebuilding a model before testing changed firmware avoids comparing a stale binary to its own old reference.

## Full rebuild

The original toolchain used Python 3.13, Node.js 24, Zig 0.14.1, Verilator 5.054, Icarus Verilog 13, Playwright and Chrome on Windows. Put node, zig, iverilog, vvp and verilator_bin on PATH. Set VERILATOR_ROOT to the Verilator share directory that contains include/verilated.cpp. Install Python Playwright and a local Chrome browser for the UI suite.

On a memory-constrained machine, append `--cxx-jobs 2` to a native RTL run. For example, use `python reproduce.py --g7-only --browser --cxx-jobs 2`. This compiles at most two Verilator C++ files at a time before linking the same model. Use `--cxx-jobs 1` for a serial build. Omitting this flag keeps the compiler's normal scheduling. 如果编译大型整机模型时内存紧张，可按上述方式限制并行数。该选项只改变本机构建方式，仿真任务和检查项保持不变。

~~~sh
npm ci --ignore-scripts
python reproduce.py --rebuild --rtl --browser
python scripts/check.py --publish-copy
git diff --stat
~~~

ROM files are supplied. The main assembler also runs [the display-list builder](../site/draw.cjs) and [GPU art generator](../sim/gpu-art.cjs), [V6 texture interleaver](../sim/pack6.cjs) and [mesh builder](../sim/meshes.cjs), plus the [race scene](../sim/course.cjs) and [panorama](../sim/horizon.cjs). These Node programs run at build time. Read the [V5 guide](gpu.md) for display-list commands and the [V6 guide](gpu6.md) for shader instructions, signed geometry and memory layout. The optional `python sim/menu-art.py` command uses local Chrome and fonts to rebuild launcher textures. It can change rasterization and reference pixels. The optional `python sim/record.py` command uses Python imageio-ffmpeg and Playwright to record a silent, fixed-step tour. To regenerate the new backgrounds and actor sprites run `node sim/arcade-art.cjs` before rebuilding. With the new model in place, `node sim/arcade-covers.cjs` captures the Sky Courier and Aurora Guard tiles. The older V3 module is needed only for the original three tiles in `sim/covers.cjs`. The sixth tile is captured by `node sim/ridge-cover.cjs`. After changing covers, run `python sim/menu-art.py` and repeat the full rebuild.

## V7.1 Fox Compute

Run `python reproduce.py --g7-only --browser` to rebuild both native processor models, compile Fox kernels, check all 16 new hardware rows and rerun both browser suites. See [Fox Compute](fox3.md) for the runtime ABI and the SDK packing command.

## V7.0 compute tests

[The G7 contract](g7.md) specifies each timing boundary. The [Icarus bench](../sim/g7.svh) checks the MMIO path, four waves, interrupts, dependent products, dense 24-byte rows, single-beat pipeline tags and stale operand rejection. [Native G7](../sim/nativeg7.cpp) drives AXI pins and verifies all 24 matrix / inference rows. [The harness](../sim/g7-bench.cjs) runs the two original B32 controls and compares all valid raw values, including hidden activations before the score layer. `--native` requires equality of every timing field. A quick run reuses the long CPU references. `--write` regenerates the six BFG7 images, the dispatch image, ten-example fixture and measurements after checks. Inspect differences before updating a baseline.

[The full B32 system](../sim/native32.cpp) also runs with `--g7`. [Capture checks](../sim/b32-capture.cjs) compare it to the quiet reference. [Chrome](../sim/g7-ui.py) tests the local file or accepts a Pages URL. [Recording](../sim/g7-demo.py) uses Playwright, Chrome and imageio-ffmpeg. The silent 48-second clip adds captions and moves the cursor through the real trace.

The [experiment kit](../scripts/g7_kit.py) packages outputs and clock tables from a completed native replay. Its [verifier](../experiments/g7/verify.py) recomputes all matrix entries, 2,000 predictions and 10,240 pixels without the JavaScript model. Run `node sim/g7-offload.cjs` to check [four B32 submissions with program reuse](../reports/g7-offload.log). Each test replaces the input between jobs and repeats its first dataset before releasing the device. The verifier also checks both packaged driver CRCs, their embedded G7 instructions and the separate [offload timing table](../reports/g7-offload.csv).

## V6.9 shared-memory tests

The [independent matrix replay](../sim/nativemem.cpp) runs B32 alone for the timing comparison. It then poisons the output and redistributes the same eight row stripes between B32 and two [untimed software peers](../sim/peers.hpp). Check the second run for task coverage and data, never as an accelerator benchmark.

The [AXI4 data test](../reports/xmem-axi.log) exercises every 16-bit write strobe, then all burst lengths from 1 to 256. It reads one page while writing another. Each enabled byte flips all eight bits, and the independent oracle checks IDs, responses, RLAST and every word held during a stall.

Run `python reproduce.py --rebuild --rtl --browser` after an RTL or bridge change. For a focused check `--fabric-only` selects the two Icarus benches, the Verilator B32 data test and the two Node stress suites. Combine it with `--rebuild` for a changed model. The full command additionally boots the GPU console with 128 KiB of background DMA traffic and two active native clients. Inspect [measurements](../reports/xmem-workloads.log) before considering `node sim/xmem-workloads.cjs --write`. This explicit update replaces the two Fox BFX2 samples and `generated/fabric.json`.

The [data kit](fabric.md) carries real transaction samples, four block schedules and binary tensors. Its [Python verifier](../experiments/fabric/verify.py) uses the standard library. `python sim/soc-demo.py` records a silent 40-second guided replay in Chrome with Playwright and imageio-ffmpeg. It changes the layout and controls the speed of the public lab. It does not set the results.

## V6.8 Fox libraries and input

The [runtime guide](runtime.md) gives commands for all four cartridges and the Icarus replay. The [independent bench](../reports/runtime-cross.log) compares every register, counter set and byte of local memory at 210 SHOW stops and four halts. The [allocator model](../reports/runtime-stress.log) checks all live bytes after 2,048 deterministic changes. The [digit test](../reports/runtime-digits.log) delivers grayscale values through KEY and compares all hidden activations and logits to a scalar oracle. The synthetic classification score measures the model, separately from the exact arithmetic checks. [Playwright](../reports/runtime-ui.log) draws new input in the offline or deployed UI.

## V6.7 Fox 2.0

[Language and ABI](fox2.md) describes register allocation, stack guards, aliases and measurement boundaries. The default check executes three programs for each workload. `node sim/fox2-bench.cjs --all` runs seven. Add `--video` for the full GPU and motor replay. `node sim/fox2-timeline.cjs` checks every C store in the three DOT8 controls. Inspect any counter or code changes before `--write`, which replaces the two fast images and JSON records.

[Independent RTL](../sim/fox2-vectors.cjs) uploads four compiled images through the existing testbench. `python reproduce.py --rtl --b32-only` includes this pass. [Arithmetic](../sim/fox2-random.cjs) compares nested expressions with a seeded BigInt oracle, including signed products and division. The [offline test](../sim/fox2-ui.py) supports an optional HTTPS URL. [The benchmark pack](../scripts/benchmarks.py) reassembles and runs all 14 extracted implementations.

## V6.6 B32 CPU and system

[The B32 reference](b32.md) covers timing, boundaries and what the measurements include. Use a current model for the short commands above. A full rebuild checks both elaborations of `bitfox_system` in Yosys and compiles the two CPU subsystems into the shipped WebAssembly.

- [Arithmetic vectors](../sim/b32-check.cjs) cross-check the opcode table, assembler and executed results using integer and BigInt expectations. Include `--stress` for 48,000 register results. [The CLI tests](../sim/b32-cli.cjs) assemble, disassemble, reload and inspect real BFX2 programs.
- [Icarus](../sim/b32.sv) drives split AXI transactions, target stalls and a full-size image. [The cross-check](../sim/b32-cross.cjs) prepares inputs and observations, then the same Icarus bench with `+cross` independently boots eight programs and checks state with four-state comparisons. See [vectors](../reports/b32-vectors.log) and [results](../reports/b32-cross.log).
- [Native B32](../sim/native32.cpp) uses `-GB32=1`, writes through the public pins and captures three full scanouts plus 2,400 audio samples. [The comparator](../sim/b32-capture.cjs) checks the new workbench and an independent manual B8 run. This is a separate check from the pre-scanout video replay.
- [Four-way race](../sim/b32-race.cjs) covers two full B8 neural baselines when passed `--baseline` or `--video`. A quick run executes both B32 programs and checks the saved numbers. Review the causes before running `node sim/b32-race.cjs --video --write` to replace the statistics and cartridge. Then refresh the browser build and compare the independent results again.
- [Chrome](../sim/b32-ui.py) tests BFX2 imports, edits, breakpoints, device examples, the full race, manual loss, two-finger takeover, cancellation and layouts. Run `python sim/b32-ui.py` from the root for offline use, or pass the base HTTPS URL to probe a deployment.
- [The 28-second recording](../sim/b32-demo.py) uses NumPy, Pillow, imageio-ffmpeg, Playwright, Chrome and a local Chinese font. Run `python sim/b32-demo.py`. It captures 476 actual frames at 30 updates per second, the 24 kHz motor, and four debugger views. The recording tool adds the surrounding counters, highlights and labels.
- [Cartridge packaging](../scripts/cartridges.py) writes `generated/Bitfox8-V8.1-cartridges.zip` after testing the extracted archive. [The verifier](../sim/verify-cartridges.cjs) runs the six original games against classic ROM for 4,614 dispatches, then boots two Fox games and a dot product on the same B8 instance. A second B32 instance boots both neural drivers and four arithmetic, stack and device examples, followed by eleven Fox 2.0 programs including the G7 launch. [Results](../reports/cartridges.log).

## V6.5 CPU, compiler and loader

- [ISA RTL](../sim/isa.sv) checks all 65,536 byte pairs, carry, shifts and call/return boundaries. [The host replay](../sim/isa-check.cjs) checks registers, flags, memory, a full upload, breakpoints and traps. The [program bench](../sim/program65.sv) tests failed replacement, ordering, authorization, reset, nonzero entry and cross-page execution.
- [Compiler tests](../sim/fox-check.cjs) execute typed expressions, short-circuit cases, calls and arrays on the supplied netlist with both optimization settings. [CLI tests](../sim/cli-check.cjs) invoke a separate Node process and compare files. [Workbench tests](../sim/fox-ui.py) check the visual editor, source mapping, single stepping, upload and bad images in Chrome.
- [Seeded expressions](../sim/fox-random.cjs) pair generated Fox code with independent integer expectations. The quick test makes 1,800 comparisons. Run `node sim/fox-random.cjs --stress` for [30,000 comparisons](../reports/fox-stress.log), also included with `--rtl`.
- [Race replay](../sim/fox-race.cjs) compares 19 scene bytes on every update of four builds including the 318-word unoptimized program. Add `--video` for 476 full RGB565 and audio comparisons across classic, built-in and uploaded programs. Regenerate the performance panel with `node sim/fox-race.cjs --write` only after checking the measurement changes. Run the full tests and publish the browser copy again after changing the reference.
- The [native test](../sim/native.cpp) reads the actual BFX1 file, rejects a wrong CRC and then commits it through external AXI pins. Three scanouts and 2,400 PCM samples are compared with the built-in racer. The [speedometer test](../sim/dashboard.sv) covers every speed byte. With the v6.1.0 tag available, `node sim/hud-diff.cjs` proves that the only historical changes are corrected digits on 16 updates.
- To make the demonstration run `python sim/fox-demo.py` with NumPy, Pillow, imageio-ffmpeg, Playwright and Chrome, plus a Chinese font (override with `--font`). The recorder captures the actual editor and two separate chip instances. Allow about 500 MiB of temporary disk space. It produces a fixed 30 fps movie independent of host simulation speed.

## Ridgeline and the host policy

- [Firmware](../sim/ridge.sv) exercises rank changes, wall and rival hits, boost and brake, timeouts and retry. It also replays 475 manual pad levels from the host experiment with AUTO disabled. [Course](../sim/course.sv) checks four complete RGB565 views, bounds and nonzero depth rejects. [Motor](../sim/motor.sv) tests 16,800 samples with multiple vehicle states.
- [The race comparison](../sim/race-check.cjs) runs the general and specialized renderers. Run `node sim/race-check.cjs --all` for the whole race. The extra `--native` switch requires the Verilator test to have generated three captures and a PCM recording. Full RTL verification runs both. The desktop replay uses a shorter deterministic test.
- [Host INT8](../experiments/driver/check.cjs) compares numeric test vectors and word transfers. Its `--race` run checks the complete input trace. [Training](../experiments/driver/train.py) is optional. [Driver notes](compute.md) explain the host/device split and current limitations.
- [Chrome](../sim/ridge-ui.py) drives the menu, keyboard and touch inputs, checks visible pixels, pause and step, race diagnostics, preference restoration and a full finish in each pilot mode. [Recording](../sim/ridge-record.py) needs imageio-ffmpeg and can also generate a GIF using `--preview`.
- [Paired run](../sim/ridge-duel.cjs) compares two independent console instances with `node sim/ridge-duel.cjs`. The [recorder](../sim/ridge-duel.py) runs the same comparison with streamed scanouts and stereo PCM. Run `python sim/ridge-duel.py` with NumPy, Pillow, imageio-ffmpeg, a Chinese font (override with `--font`) and about 500 MiB of temporary space. The film runs at 30 updates per second and holds the final result for three seconds.
- V6.1 moves settings above the six tiles. One extra navigation event changes the sample list and menu pixels. All 20 earlier gameplay captures on each path match v6.0.0 when aligned by game state. Independent race captures are separate from the 41-pair baseline.

## V6 verification layers

1. Run `node sim/carts.cjs` from the repository root to assemble production ROM and the two test-only programs. Run `node sim/fragment-ref.cjs` to create the deterministic test vectors before invoking the shader bench from rtl/.
2. [wide.sv](../sim/wide.sv) compares scalar and banked rasterizers, including backpressure and nonaligned sprites. [depth.sv](../sim/depth.sv) checks signed slopes, stale Z, the final row, equal depth and the last bank. [shader.sv](../sim/shader.sv) feeds 103 programs and inserts input bubbles, stalls and changes to inactive configuration pins.
3. [The native harness](../sim/native.cpp) drives all three display paths. It checks baseline colors and clocks, switches output only at raster boundaries, commits a new program during an eight-slot frame, then tests coordinated page flips across a missed boundary. It regenerates the two historical captures and golden.csv.
4. [The browser-model replay](../sim/compare.cjs) checks each legacy path against its own captures and V6 identity against V5. Fast scanout uses a tagged image from the clocked scanner to identify output coordinates, replication, blanking and sync. Each position on all three outputs is compared with full scanout. Use `?scan=full` to exercise the clocked browser scanner.
5. [Shader](../sim/shader-check.cjs) and [geometry](../sim/mesh-check.cjs) compare the compiled hardware with separate integer oracles. These oracles are test code. Browser color output comes from the WebAssembly chip. [Chrome tests](../sim/ui.py) also cover uploads, local OBJ import, PNG and program export, register trace, input isolation and mobile widths.

For optional resource estimates run `python scripts/area.py` with a native Yosys installation and working ABC9. Set `--yosys` to an explicit executable if needed. The [reference report](../reports/xc7-blocks.txt) contains independent Xilinx 7-series mappings of seven blocks. The script confirms the final checks and writes `generated/xc7-blocks.txt`. The npm Yosys dependency used for browser conversion emits word netlists and does not perform this optional step. Neither flow includes device placement, routing or physical timing.

## Reference reports

After a complete rebuild with RTL and browser tests, inspect the logs in generated/. Run [python scripts/reports.py](../scripts/reports.py) to refresh the curated copies under reports/. Check their diffs before committing. The optional XC7 and legacy comparisons are separate. From a Git checkout containing v6.0.0 and v6.1.0 tags, run [python scripts/legacy.py](../scripts/legacy.py) to compare the five original program banks and 20 aligned frames per historical renderer. The extra menu step changes front-page parity. The [legacy comparison](../reports/legacy.log) checks all remaining fields and every active pixel. It also checks all seven classic ROM banks and both historical frame files byte-for-byte against v6.1.0.

## What an automated pass covers

- [Replay](../scripts/check.py) reassembles six games and the launcher, repackages the included WebAssembly and compares it to 41 pairs of raw captures. It checks local Markdown links and the published copy.
- [The bus bench](../sim/bus.sv) drives the public interface, overlaps all three initiators and boots [DMA](../site/dma.asm) and [shader upload](../site/pixel.asm) test firmware. Run `node sim/carts.cjs` before a standalone Icarus run from rtl/. [The WASM host replay](../sim/lab.cjs) runs as part of reproduce.py. See [bus acceptance criteria](bus.md).
- [CI](../.github/workflows/verify.yml) runs nine jobs. `npu` checks signed packing, four hardware builds, contention, matching results, tensor plans and the extracted NPU tools. `compute` checks the G7 instruction set, RTL measurements and independent experiment kit. `fabric` validates bank arbitration, the burst port and both DMA channels, checks all 16,384 products under Verilator and unpacks the data kit. `runtime` exercises linked libraries, the full digit test set and the Icarus runtime images. `fox2` checks compiled programs, reference arithmetic and the full seven-build comparison. `replay` verifies the package, `workbench` runs Chrome for the interactive workbenches, and `rtl` and `b32` each build a fresh Verilator top on Linux. It runs the top level, compares the resulting state and pixels with the shipped model, and checks for changes in the captured files. It runs [whole-game CPU tests](../sim/gameplay.sv) through a win, retry and loss in the first five games. [Ridgeline](../sim/ridge.sv) covers bank 6. Icarus tests [rasterization](../sim/raster.sv) against analytical pixel expectations. It also covers the serializer and the button / display boundary tests.
- The [Verilator control file](../sim/verilator.vlt) tells older versions to track individual TMDS bits and shader stage indices separately. Shader feedback goes from stage 4 registers to the stage 0 multiplexer. Treating the entire array as one signal obscures those registers in Verilator 5.020. Combinational loop diagnostics remain enabled. See the [Verilator control file reference](https://verilator.org/guide/latest/control.html). Width diagnostics are suppressed in the Verilator builds. A passing run is a functional regression result.
- [The browser compiler](../sim/emit.py) supports a limited single-clock cell set, treats unknown bits as zero and skips idle clocks in its bridge. Independent RTL runs cover the physical input logic, and Icarus handles four-state checks in the directed benches.
- The 41 capture pairs include repeated paused frames. Both screen.bin and gpu.bin use little-endian RGB565, 614,400 bytes per 640 × 480 image. Each row of [golden.csv](../generated/golden.csv) records button events, bank, cursor, settings page, preferences, pause, automatic control and front-page index.
- [Published reports](../reports/) are versioned reference results for the engineering package. New local logs go to generated/. Save the command, environment, first failing location and reason for any intentional change in a pull request.

The [Vivado utility](../tools/vivado-check/README.md) selects the current 8-bit CPU in a full checkout. Pass `-Core b32` for the 32-bit core and arithmetic unit. The historical standalone preflight is available with `-Core legacy`. Run `tclsh sim/probe-check.tcl` to check source selection without running Vivado. This preflight covers only the CPU block. Neither simulated raster timing nor functional simulation measures a physical FPGA's maximum clock or link quality.

<a id="release-archives"></a>

### Release archive checks / 发布包校验

The SDK and cartridge jobs below compare their output against reviewed reports. The waveform job compares every decoded signal byte with the reviewed trace file. The job fails if the packer fails, the archive name changes or any result differs. A version bump can change the last line even when every program is identical. Review the name, counts and measured results together. The firmware and browser bundle are independent of these text reports.

| Archive / 发布包 | Command after the corresponding tests | Checked results / 验证记录 |
|---|---|---|
| CPU | `python -u scripts/cartridges.py` | [26 programs](../reports/cartridges.log) |
| Fox 2 | `python -u scripts/benchmarks.py` | [14 controls](../reports/benchmarks.log) |
| Shared memory | `python -u scripts/fabric_kit.py` | [20 files](../reports/fabric-kit.log) |
| N75 VCD | `python scripts/n75_waves.py --pack` | [Window and event checks](../reports/n75-waves.log) |
| N75 | `python scripts/n75_kit.py` | [Run the extracted SDK](../reports/n75-kit.log) |
| G7 | `python -u scripts/g7_kit.py` | [44 files](../reports/g7-kit.log) |

这些记录由各自的打包步骤产生。发布时逐项核对解压后的实际运行结果、新版本文件名和数量。本地试跑的日志保留在 `generated/`，核对过差异后再更新 `reports/`。
