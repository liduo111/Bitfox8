# Architecture notes · V8.1

## FoxOS system profile

The [FoxOS workbench](foxos.md) boots one linked BFX2 image on four P cores. The existing Q8 circuit defaults to `SYSTEM=0`. Enabling `SYSTEM=1` adds supervisor calls, interruptible wait, task return state and vector ownership. The browser variant has local M76 RAM with `ASYNC_DDR=0`. The Vivado system profile also exposes the memory bridge.

~~~text
   Q8 H0                 H1                H2                H3
 kernel + clients    local scheduler   local scheduler   local scheduler
    │  tickets           │                 │                 │
    └──────────────── M76 shared RAM + atomics ──────────────┘
                         │                 │                 │
                     N75 R16          G7 compute        DMA engine
                         └─ ready rows ────┘
                                     notification → Q8
~~~

The kernel runs on each hart. Timer and software interrupts can switch the current slot. Device interrupts are acknowledged by H0 after it records the result. [FoxRT](../site/lib/hetero.fox4) issues direct calls from H0, or a [broker](../site/lib/queues.fox4) serves up to 15 clients. The Motion-4 fast path sets up a single pair of persistent accelerator commands. [The transfer guard](../rtl/bf_rt81.v) delays unfinished reads at 64-byte granularity. G7 publishes completed groups to waiting CPU workers. The host accepts the output only once the application marks the entire batch valid.

See the [memory map and ordering rules](foxos.md), [context checks](../reports/os81-kernel.log) and [paired area estimates](../reports/os81-area.csv). The ABI assumes trusted tasks sharing one program and memory space.

## Q8 compute system

[Q8 and Fox 4](q8.md) form the multicore target. [The cluster](../rtl/bf_q8_cluster.v) has one to four physical B32 processors. Its four-core default exposes four independent PCs to a replicated 64 KiB instruction store. Each hart has private state, a 16 KiB data SRAM, two 8 KiB vector operand files and indexed accumulators. Harts exchange words via coherent [M76](m76.md) ports, synchronize on tagged barriers and can send sticky notifications. The P and E configurations run the same ISA. They differ in scalar timing and vector width.

```text
            BFX2 loader  →  two dual-port code copies
                             │     │     │     │
                            H0    H1    H2    H3     private state
                             │     │     │     │
                             └─────┴──┬──┴─────┘
                              M76 scalar ports
                                      │
16-byte host port   ←→    eight shared SRAM banks    ←→   DMA and AXI
                                      │
                                G7 and N75
```

The [interactive top](../rtl/bf_q8_lab.v) includes the team, caches, XRAM and host port. The [full compute top](../rtl/bf_q8_soc.v) connects G7, N75 and transfer engines. Hart 0 owns accelerator control. See the [native concurrent test](../site/handoff.fox4) and its [observed overlap](../reports/q8-native.log). The legacy video pipeline remains on the console top. Opening the quad lab starts a separate circuit model and preserves console state.

## M76 profile · V7.6

[The M76 guide](m76.md) covers the active B32 system profile, its two-level scalar caches, atomic operations, 8 × 32 KiB shared SRAM, independent bank reads and writes, accelerator ports and external AXI512 clock bridge. The [B32 console top](../rtl/bitfox_system.v) selects this profile by default when `B32=1`. The console still boots B8 by default. The [M76 lab](https://liduo111.github.io/Bitfox8/?lab=memory&v=7.6.0) selects the single-clock M76 variant for interactive replay. Native tests also exercise asynchronous clocks.

## Compatibility profile · V7.5

The bare B32 subsystem keeps `M76=0` as its default so earlier labs and timing controls use the following routes.

The B32 build couples one CPU to the [G7 programmable GPU](g7.md), [N75 neural processor](n75.md) and V6 graphics pipeline. B32 can issue MMIO commands while AXI4 moves input. G7 runs uploaded instructions on P6 and P7. N75 takes a descriptor at `0x40006400` and shares P1 through P4 with DMA. Each bank accepts a single 16-byte transfer per clock. N75 reassembles four independently granted stripes and retains its weights and hidden activations locally. A [contention test](../reports/n75-check.log) runs G7 and N75 concurrently with both DMA channels, two atomic clients and AXI4. The display path keeps its own memory.

The [V6.9 data plane](fabric.md) has four interleaved 64 KiB banks. Two command queues move rectangles, one of them also serving private B32 SRAM. An external AXI4 target and two native request ports expose the same bytes. The graphics engine retains dedicated video memory. The [interactive scope](https://liduo111.github.io/Bitfox8/?lab=soc&mode=banks&v=7.0.0) samples the B32 hardware model.

[Home](../README.md) · [中文硬件手册](hardware.zh-CN.md) · [Reproduce the tests](verification.md)

The [Fox 2 compiler](fox2.md) targets B32 and keeps the BFX1 toolchain for the 8-bit machine. V7.0 preserves the V6.6 loader ABI and existing monitor versions. Bit 6 of FEATURES indicates the additional memory system. Bit 7 indicates G7. The Fox [runtime](runtime.md) links selected Fox functions into the BFX2 image. A checked heap, library metadata and ordinary globals live below the descending stack in 16 KiB of local SRAM. One scheduler calls short, returning task functions. The [digit example](../site/digits.fox2) receives 64 samples through KEY, then computes the hidden layer and output scores on B32.

## Two processor targets

The [system top](../rtl/bitfox_system.v) chooses the CPU at elaboration. `B32=0` keeps the menu, BFX1 programs and the 8-bit memory map below. `B32=1` selects the [32-bit core and BFX2 loader](b32.md). It boots over host AXI, uses 16 KiB of byte-addressed private RAM and exposes the existing racing scene. Each has one CPU core, the legacy bus, DMA, rendering and audio. The wider shared-memory system and G7 are enabled on B32 only. Their executable formats and loader addresses are distinct. The [cross-check](../reports/b32-cross.log) and [pin comparison](../reports/b32-capture.log) cover the new target.

## Default 8-bit processor and memory

[Bitfox 8](../rtl/bitfox8.v) is an 8-bit Harvard core with a program counter, accumulator A, index X, zero flag Z and carry flag C. An enabled rising edge commits one instruction. Program fetch uses classic ROM, built-in Fox firmware or a synchronous writable slot. Extended operations on the 240 private bytes have a single-cycle path. Bus loads, stores, memory ALU operations and SHOW hold PC until a successful response from the [AXI4-Lite fabric](bus.md). Writes to the private scene commit on that edge. The core can wait while the graphics unit owns the frame.

Each instruction is a 16-bit word. The [extended encodings and BFX1 loader](isa65.md) add single-word absolute jumps and compact store formats. In the classic format the opcode is the upper byte. The operand is the low byte. The assembler accepts labels, decimal operands and hexadecimal operands prefixed with a dollar sign. For example, `LDI 128` assembles to `0180`. The [assembler source](../site/machine.js) defines the complete encoding.

| Opcode in hex | Operation |
|---|---|
| 00 | NOP |
| 01–05 | Immediate load, direct load/store and X-indexed load/store |
| 06–09 | Transfer A/X, increment/decrement X |
| 10–13 | Add or subtract an immediate or a byte from memory |
| 14–17 | AND, OR and XOR |
| 18–19 | Shift A one bit left or right through the carry output |
| 1A–1B | Compare A against an immediate or data byte |
| 20–24 | Jump, conditional branches on zero and carry |
| 30, 31 | SHOW and HLT |

In classic mode the program address concatenates the 3-bit bank number with the 8-bit PC. Each of the seven banks holds 256 words. Banks 0–2 are the original games, 3 is the launcher, 4 is Sky Courier, 5 is Aurora Guard and 6 is Ridgeline. An out-of-range bank write selects the launcher. The 3-bit cursor selects one of six cartridges and the settings shortcut, or one of four settings rows. The 8-bit private address space covers 240 plain RAM locations and 16 special slots including the RAM-backed DRAW byte. The window also reaches a 4 KiB shared scratchpad. Video memory has its own storage.

| Hex address | Symbol | Effect |
|---|---|---|
| F0 | KEY | Direction levels or captured edges on bits 0–1. Bank 6 adds boost on bit 2 and brake on bit 3 |
| F1 | AUTO | Effective automatic play flag |
| F2 | SIN | Sine lookup indexed by X |
| F3 | BANK | Read current program bank or write a new one |
| F4 | PREF | Automatic start, scanlines and slow play in bits 0–2 |
| F5 | EVENT | Previous, next, confirm and back in bits 0–3 |
| F6 | LAST | Most recently selected game bank |
| F7 | DRAW | RAM-backed selector, low three bits. Bank 6 uses value 6 for the race scene |
| F8–FB | PTR0–3 | Little-endian, word-aligned bus address |
| FC–FF | DATA0–3 | Byte lanes of the selected 32-bit word |

On reset, [the SoC](../rtl/bf_soc.v) selects bank 3 and clears private RAM over 256 rising edges. An F3 store restarts the core and clears the scene state. The preference register and scanout page survive. In hardware, six active-high button inputs (previous, next, A, B, boost, brake from bit 0 up) pass through two synchronization registers each, then independent 100,800-clock debounce counters. Events are sticky until the input is acknowledged. Rapid repeated presses of the same key within one sample interval can merge.

## Extended programs / ISA 6.5

The [loader](../rtl/bf_program.v) publishes a checked program to one game scene at a time. The launcher stays in classic ROM. The host can choose classic banks, the default Fox cartridge at scene 6, or a validated download. Mode selects the image when the CPU enters the scene. A bank switch restarts the PC at the selected entry and clears working RAM and the return stack. A reset drops the downloaded image.

The 12-bit PC addresses 4,096 16-bit words. A and X remain 8-bit. A full unsigned multiply places the high byte in X and the low byte in A. Additional operations cover carry and borrow, short private memory updates, bounds checks and 16 nested return addresses. Fox uses static data slots and leaves the first 32 bytes free for explicit bindings. [Compile the race](fox.md) to inspect exactly which bytes it uses.

## Ridgeline / bank 6

[Bank 6](ridge.md) uses the same CPU, working RAM and bus. At SHOW it starts the [3D path](../rtl/bf_course6.v) only. PPU and V5 submit black page markers when V6 completes its last group. A shared swap activates V6 until a replacement frame is ready. At the same boundary, [audio](../rtl/bf_motor6.v) latches the car state and produces signed PCM at one valid word per 1,050 clocks. The video link still carries video only. The optional [host experiment](compute.md) uses the normal controller inputs.

## Frame contract

The display is the time base. The [top level](../rtl/bitfox_system.v) starts a game update at a frame boundary when the CPU and all three graphics paths are available. The normal cadence leaves one intervening raster idle. Slow mode leaves three. A press of A in a game toggles pause. B can exit even when paused.

The games write a result code to RAM byte 0x0E, with 0 for active play, 1 for a win and 2 for a loss. The [HUD](../rtl/bf_hud.v) or [race dashboard](../rtl/bf_dash6.v) renders the final page on SHOW. The SoC holds that frame until A restarts the same bank or B lets the cartridge execute its return path. Restart keeps the three preferences and resets manual takeover.

In [Sky Courier and Aurora Guard](../rtl/bf_arcade.v), the first bytes are the target coordinates, player position, phase, speed or lock duration, score and flash counter. Byte 0x0D holds remaining lives. The CPU checks heights or horizontal distances and decides when to award points. Each raster cycle fetches background and actor colors, applies moving geometry and passes the pixel to the HUD. The two new background textures occupy 240 KiB before synthesis, with another 3 KiB for sprites. This increases the memory budget for a future board.

Both the [V5 scalar GPU](gpu.md) and [V6 programmable GPU](gpu6.md) receive each game's scene writes and start on SHOW. The V6 unit also accepts AXI shader and mesh commands. Each engine has its own double buffer. A board-level controller supplies synchronous gpu_select, v6_select and shared_art. The selector changes at a raster boundary. V6 has priority, then V5, with the PPU as the default. The background selector is sampled at SHOW if an alternative image exists.

[The system](../rtl/bitfox_system.v) holds every page until the PPU and both GPUs have a complete back page. All flip together on the next boundary, even when a mesh takes more than one raster. The [third scanout](../rtl/bf_scan8.v) supports either the eight-pixel V6 output or a single launcher pixel. For an unused host, see the [bus tie-offs](bus.md).

The [PPU](../rtl/bf_ppu.v) records writes to scene parameters and vertices. On the launcher and five earlier games, SHOW triggers a PPU raster of 320 × 192 valid RGB565 words in row-major order. There is no downstream backpressure. [Scanout](../rtl/bf_scan.v) validates coordinates, latches an address fault on invalid input and flips only a completed back page. Scanline shading and page selection change together.

The 640 × 480 raster uses 16/96/48 clocks for the horizontal front porch, sync and back porch. Vertical counts are 10/2/33 lines. Both syncs are negative. The target clock is 25.2 MHz. See [Project F on 640 × 480 timing](https://projectf.io/posts/fpga-graphics/).

Three [video encoders](../rtl/bf_tmds.v) turn the expanded RGB channels into parallel 10-bit symbols with one clock of latency. Blue carries the sync controls during blanking. The [separate serializer](../rtl/bf_serial.v) expects a phase-aligned bit clock, one load event per ten edges and stable input words. It sends bit 0 first. The reference uses the [DVI 1.0 video encoding algorithm](https://glenwing.github.io/docs/DVI-1.0.pdf#page=29).

Physical video output requires a board-specific clock, suitable I/O, a serializer or transmitter and timing constraints. The repository does not contain a routed FPGA design or measured display results.
