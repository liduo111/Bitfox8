<div align="center">

# BITFOX 8  ·  赤狐 8

**An 8-bit computer, from its instruction set to the pixels on the wire.**

一台从指令集、裸机固件到视频信号都能拆开观察的 8 位游戏机。

[**Play V6.0**](https://liduo111.github.io/Bitfox8/?v=6.0.0) · [**简体中文**](README.zh-CN.md) · [45-second tour](https://github.com/liduo111/Bitfox8/releases/download/v6.0.0/Bitfox8-V6-demo.mp4) · [Offline build](https://github.com/liduo111/Bitfox8/releases/download/v6.0.0/Bitfox8-V6.html) · [Releases](https://github.com/liduo111/Bitfox8/releases)

[![Verify](https://github.com/liduo111/Bitfox8/actions/workflows/verify.yml/badge.svg)](https://github.com/liduo111/Bitfox8/actions/workflows/verify.yml)
[![V6.0](https://img.shields.io/badge/V6.0-RTL_simulation-17735b)](https://github.com/liduo111/Bitfox8/releases/tag/v6.0.0)

[![The 106-triangle Bitfox model in the V6 hardware renderer](docs/images/mesh.png)](https://liduo111.github.io/Bitfox8/?lab=3d&mesh=fox&spin=1)

</div>

## V6 · From triangles to programmable pixels

[Spin the fox](https://liduo111.github.io/Bitfox8/?lab=3d&mesh=fox&spin=1) and drag it back toward the light. The model contains 106 triangles. The browser supplies vertex packets and a camera setting over AXI4-Lite. The Verilog design rotates the vertices, projects them onto the screen, shades each face and decides which surface is closest at every pixel. Try the [chip](https://liduo111.github.io/Bitfox8/?lab=3d&mesh=chip), switch to **深度** for the depth image, or load a small local OBJ with **导入 OBJ**.

[Reverse two intersecting triangles](https://liduo111.github.io/Bitfox8/?lab=3d&mesh=cross) using **反转三角形提交顺序**. With depth testing enabled, their default pose has **zero** changed pixels. Disable **深度测试** and flip the order again. This time **3,277** pixels change. The same experiment runs in the [automated geometry test](sim/mesh-check.cjs).

| [Change the program](https://liduo111.github.io/Bitfox8/?game=sky&shader=pulse&lab=shader) | [Compare a game frame](https://liduo111.github.io/Bitfox8/?game=road&shader=neon) |
|---|---|
| ![A and B after each shader instruction](docs/images/shader-lab.png) | ![Sunset Run through V5 and a V6 pixel program](docs/images/programmed.png) |
| Click a pixel to trace both registers. Edit up to eight instructions, press Ctrl + Enter to preview and select **写入 GPU** to commit. | Pick any two of the dedicated PPU, scalar V5 and SIMD8 V6. Pause with Space, step with N and open **图形检查器** for the actual packets. |

### What got faster?

The [same 17 game frames](reports/native-test.log) took **2,175,073 V5 clocks and 168,152 V6 clocks** from SHOW to last output, a **12.94×** improvement at equal frequency. With the identity program, V6 matched V5 across 35,700,000 raster positions including blanking. The custom CPU, six program banks, input sequence and earlier PPU and GPU reference frames remain unchanged.

The eight lanes work on adjacent pixels. A background command clears a coverage mask in 960 clocks, then the resolver combines colors with the texture as it streams 7,680 groups. Each group traverses four RGB stages. In Sky Courier, the first frame costs 61,441 PPU clocks, 130,578 V5 clocks and 10,240 V6 clocks. A four-instruction program keeps that V6 cost. Eight instructions take a second pass and raise it to 17,920.

**These are render clocks.** Three display paths run side by side and present together. The browser simulates them all. Neither game cadence nor measured board frequency follows from this ratio. See [GPU architecture, ISA and benchmarks](guides/gpu6.md), [individual FPGA block estimates](reports/xc7-blocks.txt) and [the earlier V5 interface](guides/gpu.md).

![Clock counts, packet issue times and the three selectable page pairs](docs/images/inspector.png)

## Observe an AXI4-Lite transaction

[Follow a shader upload](https://liduo111.github.io/Bitfox8/?bus=shader). The external host writes four words to addresses `40003000–4000300C` and commits the length at `40003020`. In a [game trace](https://liduo111.github.io/Bitfox8/?game=road&bus=game), the CPU selects a display list at `4000001C` and launches a frame at `40000020`. The next SHOW snapshots the program. A later edit cannot recolor a partially drawn frame.

Try [DMA with concurrent polling](https://liduo111.github.io/Bitfox8/?bus=dma) or [fault injection and recovery](https://liduo111.github.io/Bitfox8/?bus=fault). Each experiment runs in an isolated SoC instance. Inspect each response, export a CSV or read the [register map](guides/bus.md) and [bare-metal example](site/dma.asm). The three initiators share a 4 KiB scratchpad and a peripheral window. Instruction fetch and pixel transport retain dedicated paths.

## What does it take to put one pixel on a screen?

Press **Enter** and a red car appears under a striped sun. A small CPU has just left an 83-instruction launcher, selected a different program bank, reset its working state and started a game. It describes the scene in bytes. A graphics processor turns those bytes into 61,440 colors, and a second circuit scans the finished picture at a steady rate.

Bitfox 8 lets you follow that journey in both directions. Start with a line of assembly and see its effect on the road. Start with a pixel and read the video signals that carry it. The project brings together a custom ISA, a two-pass assembler, Verilog RTL, five games, a simulation compiler and a test bench that compares two independent execution paths.

**V6.0 is a playable digital prototype.** The CPU, graphics, input and video pipeline have passed simulation. Physical FPGA timing, board wiring and monitor compatibility remain unverified.

## Explore the machine

| What to try | What to look for |
|---|---|
| [V6.0 · Play the console](https://liduo111.github.io/Bitfox8/) | Pick a cartridge. Compare any two renderers. |
| [V3 · Compare renderers](https://liduo111.github.io/Bitfox8/compare/) | Pause and drag the divider across the tail lights. Canvas and the RGB565 circuit draw the same game state in different ways. |
| [V1 · Program the CPU](https://liduo111.github.io/Bitfox8/cpu/) | Step through a program, inspect the registers or edit assembly. The original browser peripherals make experiments quick. |

The instrument panels are in Chinese. **Arrow keys** navigate and take manual control. **Enter / Z** selects or pauses. **Esc / X** returns to the library and ends the current run. Click **系统设置** for automatic play, scanlines and game speed. Settings survive a cartridge change and reset on power-up.

Open **固件与电路** for the last 64 instructions. Open **查看视频信号** to freeze the display and move the probe over a pixel, a black border or a sync interval.

## Five ways to play

The console starts in autoplay. Press a direction to take over, or switch off **自动操控** in settings before starting. When a round ends, press **Enter** to retry or **Esc** to return to the same tile.

| Cartridge | Controls | Win condition |
|---|---|---|
| **Sky Courier** | ↑ ↓ fly through mail gates | Reach 12 points. Center shots count twice. Miss three gates and the flight ends. |
| **Aurora Guard** | ← → track the drone | Align for eight updates to fire. Stop 12 drones before three get through. |
| Sunset Run | ← → steer | Collect blue gems and dodge red crosses. Every third consecutive pickup adds a bonus. Reach 12 before losing three lives. |
| Lunar Court | ↑ ↓ move the left paddle | First to three points wins. Hit near a paddle tip to redirect the ball as rallies speed up. |
| Light Garden | Tap ← → to change frequency | Match the target ratio for 24 updates before time runs out. Complete five locks. |

| Sky Courier | Aurora Guard |
|---|---|
| ![Mail plane approaching a gate](docs/images/sky.png) | ![Tracking a drone over the city](docs/images/guard.png) |

## One instruction, three timescales

The CPU's data path is eight bits wide. Each instruction occupies 16 bits. The upper byte selects an operation and the lower byte holds an immediate value, address or unused field.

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
2. **Rendering time.** [SHOW](rtl/bf_ppu.v) holds CPU execution while the PPU, [V5](rtl/bf_gpu.v) and [V6](rtl/bf_gpu6.v) each generate a 320 × 192 RGB565 frame. Their durations depend on the scene. A change in the light-trail frequency requires an extra clear pass.
3. **Display time.** The [scanout unit](rtl/bf_scan.v) reads one 120 KiB page while the other receives new pixels. It swaps pages only on a frame boundary. If the last write lands on that very edge, the current image stays up for another refresh.

~~~mermaid
flowchart LR
    Keys[Buttons] --> Pad[Sync and debounce]
    Pad --> Bus[AXI4-Lite control]
    DMA <--> Bus
    Host <--> Bus
    Bus <--> SRAM[4 KiB shared]
    Bus <--> Device[Device window]
    ROM[Six ROM banks] --> CPU[Bitfox 8 CPU]
    CPU <--> Bus
    Bus <--> RAM[256 B RAM]
    Bus -->|Scene writes| PPU[Graphics processor]
    Bus -->|SHOW| PPU
    Bus -->|SHOW| GPU[V5 GPU]
    Bus -->|F7| FIFO[Display list + FIFO]
    FIFO --> GPU
    Art --> GPU
    FIFO --> Wide[V6 SIMD8]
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

## Six programs on one processor

| Bank | Firmware | Words used | Hardware technique |
|---|---|---:|---|
| 0 | [Sunset Run](site/road.asm) | 143 / 256 | Fixed-point road perspective, scrolling skyline and layered sprites |
| 1 | [Lunar Court](site/orbit.asm) | 170 / 256 | Ball, paddles, impact effects and score compositing |
| 2 | [Light Garden](site/bloom.asm) | 115 / 256 | 64 vertices, integer interpolation and a persistent hue / lifetime buffer |
| 3 | [Launcher](site/menu.asm) | 83 / 256 | Cartridge selection, settings and a bank switch through address F3 |
| 4 | [Sky Courier](site/sky.asm) | 117 / 256 | Moving mail gates, wind streaks and sprite compositing |
| 5 | [Aurora Guard](site/guard.asm) | 134 / 256 | A moving drone, a lock meter and a timed laser beam |

The launcher runs on the same CPU as the games. On reset the system selects bank 3. A store to F3 selects another program, clears working RAM and restarts execution at address zero. The active display and preferences remain available across that change. The hardware can keep generating video while the CPU switches programs.

<details>
<summary><strong>See the V3 renderer comparison</strong></summary>

![Reference Canvas images on the left and simulated hardware output on the right](docs/images/comparison.png)

The left column uses the original JavaScript renderer. The right column uses an RTL-derived graphics model. Glow, color depth and decay differ by design. The numerical verification below compares two executions of the **same RTL**.

</details>

## How the browser earns its pixels

[The compiler](sim/emit.py) translates a supported subset of flattened Yosys netlists into a two-state clock model. Zig compiles that model to WebAssembly. The [bridge](sim/bridge.c) clocks the CPU, three renderers and their scanout units, skips idle periods and evaluates TMDS codes on demand. Interactive mode also reuses a tested scanout map. Add `?scan=full` for the cycle-by-cycle display path. Browser input enters after debounce. A separate [Verilator harness](sim/native.cpp) drives the complete top level through raw button inputs, reset and clock.

| V6.0 reference run | Result | Evidence |
|---|---|---|
| SIMD8 rasterizer | Differential scalar images under stalls, flips and scaling | [Wide test](reports/wide.log) |
| Pixel programs | 103 RTL programs plus 491,520 pixel checks | [Pipeline](reports/shader.log) · [Scalar oracle](reports/shader-check.log) |
| Geometry | 19 cases including per-pixel Z, order reversal and OBJ input | [Meshes](reports/mesh-check.log) · [Depth](reports/depth.log) |
| AXI4-Lite and DMA | 2,646 reads and 1,601 writes in the game trace. Separate three-way contention and firmware tests | [Bus log](reports/bus.log) |
| Full-system raster simulation | 85 rasters, 35,700,000 clocks, 107,100,000 TMDS symbols | [Native log](reports/native-test.log) |
| Browser versus RTL | 40 pairs, 24,576,000 RGB565 pixels in total, **zero mismatches against each corresponding reference** | [Comparison log](reports/comparison.log) |
| GPU rasterizer | 61,440 analytical pixel checks, including clipping and flips | [Shape tests](reports/raster.log) |
| Firmware playthroughs | Five wins, five losses, pause, retry, return and cursor restoration | [Game log](reports/gameplay.log) |
| Display protocol and input | Late writes, incomplete frames, repeated scanout, bounce and held buttons | [Edge cases](reports/edges.log) |
| Standalone serializer | 1,028 words per lane including all four control symbols | [Serial test](reports/serial.log) |

These measurements describe the tested scenarios. They do not establish timing closure or electrical compliance. The [serializer](rtl/bf_serial.v) is a separately tested reference. The [system top](rtl/bitfox_system.v) exposes parallel symbols for a future board adapter.

## Run and rebuild

Download the [single HTML file](https://github.com/liduo111/Bitfox8/releases/download/v6.0.0/Bitfox8-V6.html) and open it locally, or clone the repository. Replaying the saved test vectors takes Python and Node.js. No FPGA tools or npm packages are needed for this check.

~~~sh
git clone https://github.com/liduo111/Bitfox8.git
cd Bitfox8
python scripts/check.py
~~~

For a full rebuild, install the [toolchain and prerequisites](guides/verification.md), then run the following commands.

~~~sh
npm ci --ignore-scripts
python reproduce.py --rebuild --rtl --browser
~~~

## Where the project goes next

The first four milestones took Bitfox from a CPU to a complete simulated console. Two experiments would expand what it can do. A writable instruction store could load a cartridge without rebuilding the hardware. A board adapter could take the same frame and put it on a physical monitor. Both are proposals, with separate acceptance tests in the [roadmap](ROADMAP.md).

[Architecture and register map](guides/architecture.md) · [Verification](guides/verification.md) · [Release history](CHANGELOG.md) · [Working on Bitfox](CONTRIBUTING.md)

Bitfox 8 is a personal, AI-assisted hardware and software project. The source, captures and commands are included so the engineering claims can be checked directly.
