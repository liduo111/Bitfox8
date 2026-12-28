<div align="center">

# BITFOX 8  ·  赤狐 8

**An 8-bit computer, from its instruction set to the pixels on the wire.**

一台从指令集、裸机固件到视频信号都能拆开观察的 8 位游戏机。

[**Play V5.5**](https://liduo111.github.io/Bitfox8/) · [**简体中文**](README.zh-CN.md) · [35-second tour](https://github.com/liduo111/Bitfox8/releases/download/v5.5.0/Bitfox8-V5.5-demo.mp4) · [Offline build](https://github.com/liduo111/Bitfox8/releases/download/v5.5.0/Bitfox8-V5.5.html) · [Releases](https://github.com/liduo111/Bitfox8/releases)

[![Verify](https://github.com/liduo111/Bitfox8/actions/workflows/verify.yml/badge.svg)](https://github.com/liduo111/Bitfox8/actions/workflows/verify.yml)
[![V5.5](https://img.shields.io/badge/V5.5-RTL_simulation-17735b)](https://github.com/liduo111/Bitfox8/releases/tag/v5.5.0)

[![Sunset Run running on the original PPU and the new 2D GPU at the same time](docs/images/road.png)](https://liduo111.github.io/Bitfox8/)

</div>

## V5.5 · Watch one bus transaction

[Open the game trace](https://liduo111.github.io/Bitfox8/?game=road&bus=game) and select the final two writes. The CPU chooses a GPU display list at `4000001C`, then writes 1 to `40000020` to launch the frame. The same 8-bit processor can now configure a DMA engine across a 32-bit address space.

[Run the DMA experiment](https://liduo111.github.io/Bitfox8/?bus=dma) to see reads and writes interleaved with host polling. [Inject faults](https://liduo111.github.io/Bitfox8/?bus=fault) to inspect access errors and recovery. Each experiment uses a separate instance of the synthesized SoC. Select a bar, step through the transactions or export the CSV.

[![DMA reads and writes interleaved with host traffic](docs/images/bus-dma.png)](https://liduo111.github.io/Bitfox8/?bus=dma)

Three AXI4-Lite ports share an arbiter, a 4 KiB scratchpad and a register map. A synchronous peripheral slot can accept a new accelerator. Instruction fetch and video retain independent paths. The six ROM banks and both sets of V5.0 reference frames are byte-identical. **Firmware compatibility** · F8–FF now select a pointer and four byte lanes. Move any custom RAM variables in that range to 00–EF.

[Bus contract and address map](guides/bus.md) · [Bare-metal DMA example](site/dma.asm) · [Contention tests](reports/bus.log)

## One game, two graphics processors

Start with [Sky Courier using the same background](https://liduo111.github.io/Bitfox8/?game=sky&art=shared). Press **Space** to pause, then **N** to step forward. Choose **滑动** to slide between outputs, **差异** to see the heatmap, or **图形检查器** to read the command queue, VRAM and clock counts. The left and right images come from one CPU update. The PPU has a dedicated flight scene. The new GPU consumes general drawing commands through an eight-entry FIFO.

The first Sky Courier frame takes 61,441 PPU clocks and 130,578 GPU clocks. The GPU builds a surface and reads it out. Its benefit is reusing the same drawing hardware across games. Both engines fit the simulated raster budget for the tested scenes. [Benchmarks and graphics interface](guides/gpu.md) · [RTL tests](reports/raster.log) · [Full comparison log](reports/comparison.log)

![VRAM and the actual GPU command stream](docs/images/inspector.png)

## What does it take to put one pixel on a screen?

Press **Enter** and a red car appears under a striped sun. A small CPU has just left an 83-instruction launcher, selected a different program bank, reset its working state and started a game. It describes the scene in bytes. A graphics processor turns those bytes into 61,440 colors, and a second circuit scans the finished picture at a steady rate.

Bitfox 8 lets you follow that journey in both directions. Start with a line of assembly and see its effect on the road. Start with a pixel and read the video signals that carry it. The project brings together a custom ISA, a two-pass assembler, Verilog RTL, five games, a simulation compiler and a test bench that compares two independent execution paths.

**V5.5 is a playable digital prototype.** The CPU, graphics, input and video pipeline have passed simulation. Physical FPGA timing, board wiring and monitor compatibility remain unverified.

## Explore the machine

| What to try | What to look for |
|---|---|
| [V5.5 · Play the console](https://liduo111.github.io/Bitfox8/) | Pick a cartridge. Compare one update in the PPU and GPU views. |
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
SHOW          ; both paths render this frame
~~~

1. **Instruction time.** The [CPU](rtl/bitfox8.v) commits a store. The [system bus](rtl/bf_fabric.v) updates data RAM and exposes the write to both graphics paths. One byte can move a car without the CPU painting its body pixel by pixel.
2. **Rendering time.** [SHOW](rtl/bf_ppu.v) holds CPU execution while the PPU and [GPU](rtl/bf_gpu.v) each generate a 320 × 192 RGB565 frame. Their durations depend on the scene. A change in the light-trail frequency requires an extra clear pass.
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
    Bus -->|SHOW| GPU[2D GPU]
    Bus -->|F7| FIFO[Display list + FIFO]
    FIFO --> GPU
    Art --> GPU
    GPU -->|RGB565| GFB[GPU A/B]
    GFB --> GS[GPU scanout]
    GS --> TX
    Art[Texture and lookup ROMs] --> PPU
    PPU -->|RGB565| FB[Two frame buffers]
    FB --> Scan[640 x 480 scanout]
    Scan --> TX[Three TMDS encoders]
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

[The compiler](sim/emit.py) translates a supported subset of flattened Yosys netlists into a two-state clock model. Zig compiles that model to WebAssembly. The [bridge](sim/bridge.c) clocks the CPU, both renderers and both scanout units, skips idle periods and evaluates TMDS codes on demand. Browser input enters after debounce. A separate [Verilator harness](sim/native.cpp) drives the complete top level through raw button inputs, reset and clock.

| V5.5 reference run | Result | Evidence |
|---|---|---|
| AXI4-Lite and DMA | 2,646 reads and 1,601 writes in the game trace. Separate three-way contention and firmware tests | [Bus log](reports/bus.log) |
| Full-system raster simulation | 85 rasters, 35,700,000 clocks, 107,100,000 TMDS symbols | [Native log](reports/native-test.log) |
| Browser versus RTL | 40 pairs, 24,576,000 RGB565 pixels in total, **zero mismatches against each corresponding reference** | [Comparison log](reports/comparison.log) |
| GPU rasterizer | 61,440 analytical pixel checks, including clipping and flips | [Shape tests](reports/raster.log) |
| Firmware playthroughs | Five wins, five losses, pause, retry, return and cursor restoration | [Game log](reports/gameplay.log) |
| Display protocol and input | Late writes, incomplete frames, repeated scanout, bounce and held buttons | [Edge cases](reports/edges.log) |
| Standalone serializer | 1,028 words per lane including all four control symbols | [Serial test](reports/serial.log) |

These measurements describe the tested scenarios. They do not establish timing closure or electrical compliance. The [serializer](rtl/bf_serial.v) is a separately tested reference. The [system top](rtl/bitfox_system.v) exposes parallel symbols for a future board adapter.

## Run and rebuild

Download the [single HTML file](https://github.com/liduo111/Bitfox8/releases/download/v5.5.0/Bitfox8-V5.5.html) and open it locally, or clone the repository. Replaying the saved test vectors takes Python and Node.js. No FPGA tools or npm packages are needed for this check.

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
