<div align="center">

# BITFOX 8  ·  赤狐 8

**Two CPU designs, one programmable graphics system and a racing car driven by 32-bit assembly.**

一台从自研指令集、编译器到三维图形与神经网络推理都能逐层观察的计算机。

[**Run B32**](https://liduo111.github.io/Bitfox8/?lab=b32&v=6.6.0) · [**简体中文**](README.zh-CN.md) · [28-second demo](https://github.com/liduo111/Bitfox8/releases/download/v6.6.0/Bitfox8-V6.6-demo.mp4) · [Offline HTML](https://github.com/liduo111/Bitfox8/releases/download/v6.6.0/Bitfox8-V6.6.html) · [Source and cartridges](https://github.com/liduo111/Bitfox8/releases/tag/v6.6.0)

[![Verify](https://github.com/liduo111/Bitfox8/actions/workflows/verify.yml/badge.svg)](https://github.com/liduo111/Bitfox8/actions/workflows/verify.yml)
[![V6.6](https://img.shields.io/badge/V6.6-RTL_simulation-17735b)](https://github.com/liduo111/Bitfox8/releases/tag/v6.6.0)

[![B32 computes the four driving scores as the V6 GPU draws the course](docs/images/b32-race.png)](https://github.com/liduo111/Bitfox8/releases/download/v6.6.0/Bitfox8-V6.6-demo.mp4)

[**Stop at decision 30**](https://liduo111.github.io/Bitfox8/?lab=b32&decision=30&v=6.6.0) · [Step through DOT8](https://liduo111.github.io/Bitfox8/?lab=b32&break=dot&v=6.6.0) · [Compare four kernels](https://liduo111.github.io/Bitfox8/?lab=b32&tab=compare&v=6.6.0) · [Play the 8-bit console](https://liduo111.github.io/Bitfox8/?v=6.6.0) · [Open Fox](https://liduo111.github.io/Bitfox8/?lab=fox&v=6.6.0)

</div>

## V6.6 · A 32-bit CPU behind the wheel

On decision 30 the neural driver scores boost at **−32,812**. Truncating to signed 16 bits would turn it into **+32,724** and ask the car to accelerate. Open [the paused workbench](https://liduo111.github.io/Bitfox8/?lab=b32&decision=30&v=6.6.0) to see the full score, then click **继续**. Hold the arrow keys or the touch controls to take the wheel. Release to hand it back. The engine toggle plays audio from the RTL motor.

The [2,176-byte cartridge](generated/ridge32.bfx2) contains an [assembly game](site/ridge.b32), a trained **8 → 16 → 4** network and its weights. On every driving decision the CPU reads the car state, constructs eight inputs, performs 192 signed multiply-accumulates, chooses a controller action and advances the game. It sends scene bytes to the existing GPU and issues SHOW. The video above pairs the resulting RGB565 stream with measured counters and activations.

| Same 475 decisions | Mean CPU clocks per decision | Code bytes |
|---|---:|---:|
| 8-bit, shared weights | 6,907.51 | 2,458 |
| 8-bit, fixed weights | 1,897.87 | 4,524 |
| B32, scalar MAC | 1,490.73 | 2,164 |
| **B32, four signed lanes per DOT8** | **550.73** | **2,164** |

All four programs match on the hidden layer, scores, actions and game state. The car takes first place on update 440 and finishes on 476 with 3 HP. On the same B32 core, the scalar routine takes **2.71×** the decision clocks of the packed path. The 8-bit implementations also change how weights are stored. The comparison excludes startup, the rest of the game and graphics. It measures simulated CPU work. Both B32 builds still use 21,084,512 GPU clocks for the race.

### What changed inside the processor?

| | Bitfox 8 · default console | B32 · optional system target |
|---|---|---|
| Execution | 8-bit accumulator and index | Two in-order stages, 16 × 32-bit registers, byte PC |
| Program | Classic ROM or 4,096 × 16-bit words per slot | Two 64 KiB slots, 16,384 × 32-bit words each |
| Data | 240 private bytes | 16 KiB private SRAM, stack in memory |
| Computation | 8 × 8 multiply, carry chains | 67 opcodes, full multiply halves, divide, remainder, MAC, DOT8 |
| Control | Return stack and polling | Register calls, timer and DMA interrupts, precise fault stops |
| Software | Fox 1.0, assembly, BFX1 | Assembly, disassembly, source maps, BFX2 |

The [system top](rtl/bitfox_system.v) selects a core at build time. Both use the shared 4 KiB scratchpad, DMA and AXI4-Lite fabric. The lab pauses the default console and opens a separate RTL simulation. The old menu and six games still run on Bitfox 8. Fox 1.0 continues to target that CPU. B32 runs bare-metal programs.

1. [Stop before DOT8](https://liduo111.github.io/Bitfox8/?lab=b32&break=dot&v=6.6.0). Press **单周期** to see the wait state and **单指令** to see r3 change from −100 to 16,150 in signed mode.
2. Try [a recursive call](https://liduo111.github.io/Bitfox8/?lab=b32&example=stack&v=6.6.0), [a timer expiring during division](https://liduo111.github.io/Bitfox8/?lab=b32&example=interrupt&v=6.6.0) or [an interrupt-driven DMA copy](https://liduo111.github.io/Bitfox8/?lab=b32&example=copy&v=6.6.0). Click a line number for a breakpoint. F10 steps, Ctrl + Enter rebuilds.
3. Download [the cartridge pack](https://github.com/liduo111/Bitfox8/releases/download/v6.6.0/Bitfox8-V6.6-cartridges.zip). Open `.b32` or `.bfx2` in B32 and `.fox` or `.bfx` in Fox. The offline HTML includes both tools.

[B32 architecture, timing and opcode table](guides/b32.md) · [Source of both byte kernels](experiments/b32/byte-kernels.cjs) · [Icarus cross-check](reports/b32-cross.log) · [Four-way replay](reports/b32-video.log) · [Resource estimates](reports/xc7-blocks.txt)

## V6.5 · Write the game, compile it and race it

Open [the Fox workbench](https://liduo111.github.io/Bitfox8/?lab=fox&v=6.6.0). Change `BOOST_SPEED` on line 4 from 10 to 12, press **Ctrl + Enter**, then click **装载并运行**. Watch the speedometer climb to 360 km/h. The two programs finish first on updates 476 and 426 respectively. At 30 game updates per second, the new rule cuts race time from **15.87 to 14.20 seconds**.

[![Ridgeline source beside a running CPU and GPU preview](docs/images/fox-editor.png)](https://liduo111.github.io/Bitfox8/?lab=fox&v=6.6.0)

[300 km/h](https://liduo111.github.io/Bitfox8/?game=ridge&cpu=load&v=6.6.0) · [360 km/h](https://liduo111.github.io/Bitfox8/?game=ridge&cpu=turbo&v=6.6.0) · [Original assembly](https://liduo111.github.io/Bitfox8/?game=ridge&cpu=classic&v=6.6.0) · [Compare CPU clocks](https://liduo111.github.io/Bitfox8/?lab=fox&tab=compare&v=6.6.0) · [Debug a dot product](https://liduo111.github.io/Bitfox8/?lab=fox&example=dot&v=6.6.0)

The [Fox source](site/ridge.fox) goes through a parser, type checker and optimizer to produce [assembly](generated/ridge65.asm), a [438-byte executable](generated/ridge65.bfx) and a [source map](generated/ridge65.map.json). The host writes the new words into an inactive slot over AXI4-Lite. The circuit checks length and CRC before activating the program. No resynthesis is needed to change a game rule. Open **指令调试** to follow a statement through machine instructions, registers and private RAM.

| Same 476-update race | Program words | Retired instructions | CPU clocks | Of which bus waits |
|---|---:|---:|---:|---:|
| Original assembly | 239 | 46,802 | 86,830 | 40,028 |
| Fox without optimization | 318 | 63,686 | 67,494 | 3,808 |
| Fox default | **214** | **45,021** | **48,829** | **3,808** |

The CPU retains an 8-bit data path and 16-bit instructions. Executable capacity grows from 256 words per classic page to 4,096 words per upload. The new ISA adds long jumps, 16 return levels, 8×8 multiplication, arithmetic with carry and single-cycle private memory operations. **43.8% fewer CPU clocks** than the original mostly reflects fewer bus waits. Optimization alone saves **27.7%** on the same ISA. These measurements keep the original speed setting and exclude upload and GPU work. The quicker finish above comes from changing the game rule.

On V6.5 the classic, built-in Fox and uploaded Fox races match for every one of 146,227,200 pixels and 380,800 audio samples per run. Against the v6.1.0 archive, a [dashboard fix](reports/hud-diff.log) changes 014 to 270 on 16 frames. All other pixels and audio match.

[Language and tutorial](guides/fox.md) · [ISA and loader](guides/isa65.md) · [Trace 222 host transfers](https://liduo111.github.io/Bitfox8/?bus=program&v=6.6.0) · [Replay evidence](reports/fox-video.log)

## V6.1 · Ridgeline

Start ninth on a coastal road at sunset. The first opponent is in the middle. Steer right, wait for a gap, then hold boost. You have 40 game seconds, three hit points and eight cars to pass. **← →** steer, **↑** boosts, **↓** brakes, **R** restarts at the manual grid. Press **Space** to pause, **N** to advance one update and **Esc** to return. Touch controls and WASD work too. Enable **引擎声** for the 24 kHz hardware engine and impact sounds.

The default [Fox version](site/ridge.fox) and the [original 239-word program](site/ridge.asm) both implement steering, collisions, boost, overtakes, finish logic and the default automatic pilot. The V6 GPU projects a 501-triangle local scene, clips coverage to the viewport and uses a depth buffer to order surfaces. The vehicles, road and gates are 3D geometry. A panning panorama supplies the bay and skyline. **Ridgeline drives only the V6 path.** The original five games keep their PPU, V5 and V6 comparisons.

[![The cockpit, live frame counters and controls](docs/images/ridgeline.png)](https://liduo111.github.io/Bitfox8/?game=ridge)

| [Freeze a frame](https://liduo111.github.io/Bitfox8/?game=ridge&lab=race&slice=wire) | [Give a network the controls](https://liduo111.github.io/Bitfox8/?game=ridge&drive=int8) |
|---|---|
| ![GPU output beside submitted triangles](docs/images/race-layers.png) | ![Eight inputs, sixteen activations, four output scores](docs/images/race-ai.png) |
| Select **查看 3D 分层** to replay projected vertices or render the same scene with depth visible or disabled. | Select **查看 AI** to see the last decision. A **host-side** INT8 model uses 272 bytes of parameters and controls the game through button inputs. |

The CPU pilot finishes in **476 updates**. Across the run the GPU accepts 179,443 triangles and uses 40,357–56,223 rendering clocks per frame. The optional neural experiment reaches first place with firmware AUTO disabled. Its multiply-accumulates run on the host. The simulated AXI port and SRAM carry the inputs and results. [Watch both runs together](https://github.com/liduo111/Bitfox8/releases/download/v6.1.0/Bitfox8-V6.1-duel.mp4). The cars take different lines on 275 of 476 updates. The largest gap appears at 6.8 seconds. [Game and renderer](guides/ridge.md) · [Network, numeric tests and compiler roadmap](guides/compute.md) · [Race verification](reports/race-regression.log)

## V6 · From triangles to programmable pixels

[![The 106-triangle Bitfox model in the V6 hardware renderer](docs/images/mesh.png)](https://liduo111.github.io/Bitfox8/?lab=3d&mesh=fox&spin=1)

[Spin the fox](https://liduo111.github.io/Bitfox8/?lab=3d&mesh=fox&spin=1) and drag it back toward the light. The model contains 106 triangles. The browser supplies vertex packets and a camera setting over AXI4-Lite. The Verilog design rotates the vertices, projects them onto the screen, shades each face and decides which surface is closest at every pixel. Try the [chip](https://liduo111.github.io/Bitfox8/?lab=3d&mesh=chip), switch to **深度** for the depth image, or load a small local OBJ with **导入 OBJ**.

[Reverse two intersecting triangles](https://liduo111.github.io/Bitfox8/?lab=3d&mesh=cross) using **反转三角形提交顺序**. With depth testing enabled, their default pose has **zero** changed pixels. Disable **深度测试** and flip the order again. This time **3,277** pixels change. The same experiment runs in the [automated geometry test](sim/mesh-check.cjs).

| [Change the program](https://liduo111.github.io/Bitfox8/?game=sky&shader=pulse&lab=shader) | [Compare a game frame](https://liduo111.github.io/Bitfox8/?game=road&shader=neon) |
|---|---|
| ![A and B after each shader instruction](docs/images/shader-lab.png) | ![Sunset Run through V5 and a V6 pixel program](docs/images/programmed.png) |
| Click a pixel to trace both registers. Edit up to eight instructions, press Ctrl + Enter to preview and select **写入 GPU** to commit. | Pick any two of the dedicated PPU, scalar V5 and SIMD8 V6. Pause with Space, step with N and open **图形检查器** for the actual packets. |

### What got faster?

The [same 17 game frames](reports/native-test.log) took **2,175,073 V5 clocks and 168,152 V6 clocks** from SHOW to last output, a **12.94×** improvement at equal frequency. With the identity program, V6 matched V5 across 36,540,000 raster positions including blanking. The baseline includes 87 rasters after adding the sixth game. All five older game ROMs and their 20 sampled in-game images on both earlier paths match V6.0. The menu images and settings navigation changed.

The eight lanes work on adjacent pixels. A background command clears a coverage mask in 960 clocks, then the resolver combines colors with the texture as it streams 7,680 groups. Each group traverses four RGB stages. In Sky Courier, the first frame costs 61,441 PPU clocks, 130,578 V5 clocks and 10,240 V6 clocks. A four-instruction program keeps that V6 cost. Eight instructions take a second pass and raise it to 17,920.

**These are render clocks.** Three display paths run side by side and present together. The browser simulates them all. Neither game cadence nor measured board frequency follows from this ratio. See [GPU architecture, ISA and benchmarks](guides/gpu6.md), [individual FPGA block estimates](reports/xc7-blocks.txt) and [the earlier V5 interface](guides/gpu.md).

![Clock counts, packet issue times and the three selectable page pairs](docs/images/inspector.png)

## Observe an AXI4-Lite transaction

[Follow a shader upload](https://liduo111.github.io/Bitfox8/?bus=shader). The external host writes four words to addresses `40003000–4000300C` and commits the length at `40003020`. In a [game trace](https://liduo111.github.io/Bitfox8/?game=road&bus=game), the CPU selects a display list at `4000001C` and launches a frame at `40000020`. The next SHOW snapshots the program. A later edit cannot recolor a partially drawn frame.

Try [DMA with concurrent polling](https://liduo111.github.io/Bitfox8/?bus=dma) or [fault injection and recovery](https://liduo111.github.io/Bitfox8/?bus=fault). Each experiment runs in an isolated SoC instance. Inspect each response, export a CSV or read the [register map](guides/bus.md) and [bare-metal example](site/dma.asm). The three initiators share a 4 KiB scratchpad and a peripheral window. Instruction fetch and pixel transport retain dedicated paths.

## What does it take to put one pixel on a screen?

Press **Enter** and a red car appears under a striped sun. A small CPU has just left an 83-instruction launcher, selected a different program bank, reset its working state and started a game. It describes the scene in bytes. A graphics processor turns those bytes into 61,440 colors, and a second circuit scans the finished picture at a steady rate.

Bitfox 8 lets you follow that journey in both directions. Start with a line of assembly and see its effect on the road. Start with a pixel and read the video signals that carry it. The project brings together a custom ISA, the Fox compiler, a two-pass assembler, a dual-slot program store, Verilog RTL, six games, a simulation compiler and a test bench that compares two independent execution paths.

**V6.6 is a playable digital prototype.** The CPU, graphics, input and video pipeline have passed simulation. Physical FPGA timing, board wiring and monitor compatibility remain unverified.

## Explore the machine

| What to try | What to look for |
|---|---|
| [B32 · Processor lab](https://liduo111.github.io/Bitfox8/?lab=b32&v=6.6.0) | Watch neural inference, step through assembly and inspect interrupt returns. |
| [V6.6 · Play the console](https://liduo111.github.io/Bitfox8/) | Select Ridgeline or compare renderers on the other five cartridges. |
| [V3 · Compare renderers](https://liduo111.github.io/Bitfox8/compare/) | Pause and drag the divider across the tail lights. Canvas and the RGB565 circuit draw the same game state in different ways. |
| [V1 · Program the CPU](https://liduo111.github.io/Bitfox8/cpu/) | Step through a program, inspect the registers or edit assembly. The original browser peripherals make experiments quick. |

The instrument panels are in Chinese. **Arrow keys** navigate and take manual control. **Enter / Z** selects or pauses. **Esc / X** returns to the library and ends the current run. Click **系统设置** for automatic play, scanlines and game speed. Settings survive a cartridge change and reset on power-up.

Open **固件与电路** for the last 64 instructions. Open **查看视频信号** to freeze the display and move the probe over a pixel, a black border or a sync interval.

## Six ways to play

The console starts in autoplay. Press a direction to take over, or switch off **自动操控** in settings before starting. When a round ends, press **Enter** to retry or **Esc** to return to the same tile.

| Cartridge | Controls | Win condition |
|---|---|---|
| **Ridgeline** | ← → steer, ↑ boost, ↓ brake | Pass eight rivals in 40 game seconds with at least one hit point. |
| **Sky Courier** | ↑ ↓ fly through mail gates | Reach 12 points. Center shots count twice. Miss three gates and the flight ends. |
| **Aurora Guard** | ← → track the drone | Align for eight updates to fire. Stop 12 drones before three get through. |
| Sunset Run | ← → steer | Collect blue gems and dodge red crosses. Every third consecutive pickup adds a bonus. Reach 12 before losing three lives. |
| Lunar Court | ↑ ↓ move the left paddle | First to three points wins. Hit near a paddle tip to redirect the ball as rallies speed up. |
| Light Garden | Tap ← → to change frequency | Match the target ratio for 24 updates before time runs out. Complete five locks. |

| Sky Courier | Aurora Guard |
|---|---|
| ![Mail plane approaching a gate](docs/images/sky.png) | ![Tracking a drone over the city](docs/images/guard.png) |

## One instruction, three timescales

The CPU's data path is eight bits wide. Each instruction occupies 16 bits. Classic instructions pair an opcode byte with an operand. ISA 6.5 also packs an address and immediate into one store or a 12-bit target into a branch.

~~~asm
; Excerpt from the left turn in site/road.asm
LDA $02       ; read the car position
SUBI 4        ; move four units left
STA $02       ; RAM and the graphics unit both see the write
; ... the game updates the remaining objects ...
LDI 0         ; select the racing display list
STA DRAW      ; write the list number to $F7
SHOW          ; all three paths render this frame
~~~

1. **Instruction time.** The [CPU](rtl/bitfox8.v) commits a store. The [system bus](rtl/bf_fabric.v) updates data RAM and exposes the write to all three graphics paths. One byte can move a car without the CPU painting its body pixel by pixel.
2. **Rendering time.** In the five comparison games, [SHOW](rtl/bf_ppu.v) holds CPU execution while the PPU, [V5](rtl/bf_gpu.v) and [V6](rtl/bf_gpu6.v) each generate a 320 × 192 RGB565 frame. Their durations depend on the scene. A change in the light-trail frequency requires an extra clear pass.
3. **Display time.** The [scanout unit](rtl/bf_scan.v) reads one 120 KiB page while the other receives new pixels. It swaps pages only on a frame boundary. If the last write lands on that very edge, the current image stays up for another refresh.

~~~mermaid
flowchart LR
    Keys[Buttons] --> Pad[Sync and debounce]
    Pad --> Bus[AXI4-Lite control]
    DMA <--> Bus
    Host <--> Bus
    Bus <--> SRAM[4 KiB shared]
    Bus <--> Device[Device window]
    ROM[Seven classic banks and Fox firmware] --> CPU[Bitfox 8 CPU]
    CPU <--> Bus
    Bus <--> Loader[Dual program store]
    Loader --> CPU
    CPU <--> RAM[240 B private RAM]
    Bus <--> RAM
    RAM -->|Scene writes| PPU[Graphics processor]
    Bus -->|SHOW| PPU
    Bus -->|SHOW| GPU[V5 GPU]
    Bus -->|F7| FIFO[Display list + FIFO]
    FIFO --> GPU
    Art --> GPU
    FIFO --> Wide[V6 SIMD8]
    RAM --> Ride[Race projection]
    Ride --> Wide
    RAM --> Audio[24 kHz PCM]
    Bus -->|Mesh and program| Wide
    Art --> Wide
    Wide -->|128 bit| Triple[V6 A/B]
    Triple --> Hold[Joint page flip and selection]
    GPU -->|RGB565| GFB[GPU A/B]
    GFB --> GS[GPU scanout]
    GS --> Hold
    Art[Texture and lookup ROMs] --> PPU
    PPU -->|RGB565| FB[Two frame buffers]
    FB --> Scan[640 x 480 scanout]
    Scan --> Hold
    Hold --> TX[Three TMDS encoders]
~~~

The video design targets a 25.2 MHz pixel clock. Each raster contains 800 × 525 clock positions, including blanking. A 2× scale produces a 640 × 384 image centered in a 640 × 480 active area. The resulting **60 Hz** refresh is independent of the game's **30 or 15 updates per second**. The browser runs at the host machine's speed.

![Inspecting an individual position on a scanline, including the sync and TMDS words](docs/images/signal.png)

## Seven programs on the default 8-bit console

| Bank | Firmware | Words used | Hardware technique |
|---|---|---:|---|
| 0 | [Sunset Run](site/road.asm) | 143 / 256 | Fixed-point road perspective, scrolling skyline and layered sprites |
| 1 | [Lunar Court](site/orbit.asm) | 170 / 256 | Ball, paddles, impact effects and score compositing |
| 2 | [Light Garden](site/bloom.asm) | 115 / 256 | 64 vertices, integer interpolation and a persistent hue / lifetime buffer |
| 3 | [Launcher](site/menu.asm) | 83 / 256 | Cartridge selection, settings and a bank switch through address F3 |
| 4 | [Sky Courier](site/sky.asm) | 117 / 256 | Moving mail gates, wind streaks and sprite compositing |
| 5 | [Aurora Guard](site/guard.asm) | 134 / 256 | A moving drone, a lock meter and a timed laser beam |
| 6 | [Ridgeline · default](site/ridge.fox) | 214 / 4,096 | Fox firmware, private stores, wide arithmetic and calls |
| 6 · ASM | [Ridgeline](site/ridge.asm) | 239 / 256 | Overtakes, steering, S-bends, collision and finish rules |

The launcher runs on the same CPU as the games. On reset the system selects bank 3. A store to F3 selects another program, clears working RAM and restarts execution at the image entry, normally word zero. The active display and preferences remain available across that change. The hardware can keep generating video while the CPU switches programs.

<details>
<summary><strong>See the V3 renderer comparison</strong></summary>

![Reference Canvas images on the left and simulated hardware output on the right](docs/images/comparison.png)

The left column uses the original JavaScript renderer. The right column uses an RTL-derived graphics model. Glow, color depth and decay differ by design. The numerical verification below compares two executions of the **same RTL**.

</details>

## How the browser earns its pixels

[The netlist compiler](sim/emit.py) translates a supported subset of flattened Yosys netlists into a two-state clock model. Zig compiles that model to WebAssembly. The [bridge](sim/bridge.c) clocks the CPU, three renderers and their scanout units, skips idle periods and evaluates TMDS codes on demand. Interactive mode also reuses a tested scanout map. Add `?scan=full` for the cycle-by-cycle display path. Browser input enters after debounce. A separate [Verilator harness](sim/native.cpp) drives the complete top level through raw button inputs, reset and clock.

| V6.6 reference run | Result | Evidence |
|---|---|---|
| B32 core and tools | 48,000 register results, 67 opcodes, 8 faults, full 64 KiB image | [Stress](reports/b32-stress.log) · [CLI](reports/b32-cli.log) · [Chrome](reports/b32-ui.log) |
| B32 system | Four-state cycle checks and 476 race checkpoints. Independent Verilator top captures 921,600 pixels and 2,400 samples | [Icarus](reports/b32-cross.log) · [System](reports/b32-capture.log) |
| B32 race | 29,245,440 pre-scanout pixels and 380,800 motor samples checked per path | [Race](reports/b32-video.log) |
| 8-bit CPU and loader | 65,536 byte pairs, 16 call levels, 4,096-word upload and failed replacement | [ISA](reports/isa.log) · [Loader](reports/program65.log) |
| Fox | 11,490 arithmetic and condition checks, cross-page execution, breakpoints and file round trips | [Compiler](reports/fox-check.log) · [CLI](reports/cli-check.log) · [Browser](reports/fox-ui.log) |
| Ridgeline | 486 race frames checked. Three independent complete captures and 2,400 signed PCM samples | [Race](reports/race-regression.log) · [Controls](reports/ridge-ui.log) |
| Host INT8 | 475 manual decisions replayed on the CPU, 16 numeric test vectors | [Network](reports/inference.log) · [CPU](reports/ridge.log) |
| SIMD8 rasterizer | Differential scalar images under stalls, flips and scaling | [Wide test](reports/wide.log) |
| Pixel programs | 103 RTL programs plus 491,520 pixel checks | [Pipeline](reports/shader.log) · [Scalar oracle](reports/shader-check.log) |
| Geometry | 19 cases including per-pixel Z, order reversal and OBJ input | [Meshes](reports/mesh-check.log) · [Depth](reports/depth.log) |
| AXI4-Lite and DMA | 2,653 reads and 1,604 writes in the game trace. Separate three-way contention and firmware tests | [Bus log](reports/bus.log) |
| Full-system raster simulation | 87 rasters, 36,540,000 clocks, 109,620,000 TMDS symbols | [Native log](reports/native-test.log) |
| Browser versus RTL | 41 pairs, 25,190,400 RGB565 pixels in total, **zero mismatches against each corresponding reference** | [Comparison log](reports/comparison.log) |
| GPU rasterizer | 61,440 analytical pixel checks, including clipping and flips | [Shape tests](reports/raster.log) |
| Original firmware playthroughs | Five wins, five losses, pause, retry, return and cursor restoration | [Game log](reports/gameplay.log) |
| Display protocol and input | Late writes, incomplete frames, repeated scanout, bounce and held buttons | [Edge cases](reports/edges.log) |
| Standalone serializer | 1,028 words per lane including all four control symbols | [Serial test](reports/serial.log) |

These measurements describe the tested scenarios. They do not establish timing closure or electrical compliance. The [serializer](rtl/bf_serial.v) is a separately tested reference. The [system top](rtl/bitfox_system.v) exposes parallel symbols for a future board adapter.

## Run and rebuild

Download the [single HTML file](https://github.com/liduo111/Bitfox8/releases/download/v6.6.0/Bitfox8-V6.6.html) and open it locally, or clone the repository. Replaying the saved test vectors takes Python and Node.js. No FPGA tools or npm packages are needed for this check.

~~~sh
git clone https://github.com/liduo111/Bitfox8.git
cd Bitfox8
node tools/b32.cjs run site/packed.b32 --trace
node tools/b32.cjs run site/ridge.b32 --frames 31 --peek 552
node tools/fox.cjs run site/dot.fox
node tools/fox.cjs run site/ridge.fox --frames 500
python scripts/check.py
~~~

For a full rebuild, install the [toolchain and prerequisites](guides/verification.md), then run the following commands.

~~~sh
npm ci --ignore-scripts
python reproduce.py --rebuild --rtl --browser
~~~

## Where the project goes next

A [compiler backend for B32](ROADMAP.md) is the next proposed step. The current assembly examples give it concrete references for signed arithmetic, recursion, interrupts and packed inference. A second workload and data-transfer measurements will guide any dedicated accelerator. Physical loading, a board adapter and timing validation remain open.

[Architecture and register map](guides/architecture.md) · [Verification](guides/verification.md) · [Release history](CHANGELOG.md) · [Working on Bitfox](CONTRIBUTING.md)

Bitfox 8 is a personal, AI-assisted hardware and software project. The source, captures and commands are included so the engineering claims can be checked directly.
