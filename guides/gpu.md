# Bitfox 8 V5.0 · Two renderers, one game state

This document describes the retained scalar GPU. See the [V6 GPU guide](gpu6.md) for the programmable SIMD path and three-way comparison.
# 一份游戏状态，两条绘图路径

[共用背景试玩](https://liduo111.github.io/Bitfox8/?game=sky&art=shared) · [直道与弯道](https://liduo111.github.io/Bitfox8/?game=road) · [Commands](../site/draw.cjs) · [RTL](../rtl/bf_gpu.v) · [Rasterizer](../rtl/bf_raster.v)

## 从一架飞机开始

打开《天空邮差》并勾选「共用背景」，用方向键接管，空格暂停，N 推进一帧。在「图形检查器」看 $02 的高度值、$F7 的列表号和 SPRITE 命令。进入「滑动」把分界线拖过飞机。飞机位置和图案应当对齐，气流、信标和信封仍然不同。共用背景也适用于《月面双打》和《极光守卫》。暂停时更改背景会前进一帧。

![Same sky and aircraft, two foreground pipelines](../docs/images/shared.png)

游戏逻辑只运行一次。CPU 将高度写到 RAM 的 $02，写操作同时送给两边。PPU 的专用电路直接读取高度。GPU 路径中，CPU 还用两条指令选择显示列表，再执行 SHOW。

~~~asm
LDI 4      ; 选择《天空邮差》的绘图列表
STA DRAW   ; 地址 $F7，写入 RAM，同时更新 GPU 的列表寄存器
SHOW       ; 同时启动两个绘图器
~~~

[列表源码](../site/draw.cjs) 中的 `spr(0,36,R(2,-13),2)` 调用离线汇编器生成一个精灵命令。横坐标 36，纵坐标取当前高度减 13，按两倍绘制第 0 张贴图。坐标在运行期由电路查表解析。移动飞机不需要重建 ROM。改变命令顺序或更换素材需要重建当前只读列表或纹理，绘图电路可以复用。

## What the numbers mean

One CPU issues one SHOW. The existing PPU and the new command-driven 2D GPU sample the same game state. Each renderer has a separate scanout and two pages. Both use the existing HUD logic. The PPU supplies the menu to both displays. A frame-boundary selector chooses the physical-design TMDS source. The browser can inspect both virtual outputs. It uses JavaScript to arrange the canvases and compute the optional heatmap. The game pixels come from the two RTL models.

| First game frame, standard art | PPU clocks | GPU clocks | Commands incl. PRESENT | GPU surface writes |
|---|---:|---:|---:|---:|
| 暮色飞驰 · Sunset Run | 61,441 | 129,904 | 22 | 63,893 |
| 月面双打 · Lunar Court | 61,441 | 124,816 | 24 | 62,831 |
| 光轨花园 · Light Garden | 126,978 | 124,107 | 82 | 62,583 |
| 天空邮差 · Sky Courier | 61,441 | 130,578 | 20 | 65,272 |
| 极光守卫 · Aurora Guard | 61,441 | 127,138 | 32 | 62,928 |

Measured by [replaying the reference inputs](../reports/comparison.log). Counts run from the clock after SHOW through the last of 61,440 output words. The GPU paints a surface first and then streams it in scan order. Multiple draws can write a pixel more than once. The PPU usually composes one pixel per clock. Light Garden clears its phosphor RAM on a frequency change. Its next unchanged-frequency frame takes 65,538 clocks. Scene design and work per frame differ, so these timings apply only to these workloads.

For Sky Courier, 130,578 clocks would take about 5.18 ms at the 25.2 MHz target. The same target gives 2.44 ms for 61,441 PPU clocks. Both fit one 420,000-clock raster in simulation. Physical timing, achievable clock rate and board resources remain unverified. The browser also spends host CPU time simulating both circuits and can run far below the designed game cadence.

「画面差异」表示两边原始显存内 61,440 个 RGB565 像素中数值不同的比例。差异热图按通道绝对差着色，实际背景和美术风格会影响这个数字。单独重放天空邮差首帧，只替换 GPU 背景，CPU 工作 RAM 和 PPU 画面保持一致。两边的飞机有 664 个不透明像素全部对齐。两幅画面的不同像素由 58,646 个降为 2,436 个。独立验证检查的是每条路径与其 Verilator 参考输出是否匹配。

## Display-list interface · 绘图命令接口

- `$F7` is a RAM-backed selector. The GPU latches bits 2–0 on a store. The current lists use slots 0, 1, 2, 4 and 5. Slot 3 is reserved for the PPU launcher. Select only populated slots.
- Each list has room for 128 128-bit packets, stored as four parallel 32-bit words in draw.mem and coord0–2.mem. The renderer must start with CLEAR or IMAGE and terminate with PRESENT.
- Header bits 19–16 select the opcode and 15–0 hold the argument. Bits 31–30 select unconditional (0), nonzero (1) or zero (2) execution using scene byte 29–22. Bits 21–20 are reserved. A skipped instruction does not enter the FIFO.
- Each coordinate word contains two 16-bit tokens, Y above X. Tokens 0–511 are literals. Otherwise bits 15–8 select a transform table and 7–0 select a CPU scene byte. The table returns an unsigned 9-bit coordinate. The front end resolves pairs before enqueuing. The eight-entry FIFO stops fetching when full. No game logic runs inside the rasterizer.
- The operation set is fixed. There are no programmable shader cores or writable runtime command memory in V5.0. The command source and assets are compiled by Node before simulation.

| Code | Command | Argument and geometry |
|---:|---|---|
| 0 | PRESENT | Stream the surface in raster order and overlay the shared HUD |
| 1 | CLEAR | Fill the surface with one RGB565 color |
| 2 | IMAGE | Low byte selects a texture, optional high byte selects a shared background at SHOW. Slots 0–4 are 160 × 96 at 2×, 5–7 are 320 × 192 |
| 3 | RECT | Two inclusive opposing corners, either order |
| 4 | LINE | All-octant integer line, both endpoints included |
| 5 | TRI | Filled triangle, both windings, inclusive edges, skip degenerates |
| 6 | SPRITE | First point is the top left. Bits 4–0 choose a 32 × 16 tile. Bits 9–8 select 1×, 2× or 4×. Bits 10 and 11 flip X and Y. A zero texel is transparent |

Commands execute in submission order. Later opaque writes cover earlier layers. Writes beyond the right and bottom edges are discarded. Transform values saturate to 0–511. The [directed raster test](../sim/raster.sv) checks all 61,440 output pixels against analytical shapes and flipped/scaled sprite samples. The end-to-end suite checks background choices, FIFO saturation, screen switching and independent PPU and GPU snapshots.

## Resources and next tests · 资源与后续验证

Each 320 × 192 RGB565 surface uses 120 KiB. Four scanout pages plus the GPU working surface total 600 KiB before texture ROMs, transform tables, phosphor RAM or replication for extra read ports. The current architecture favors simultaneous inspection. A future FPGA build should evaluate resource sharing, physical memory ports, critical paths and a single-output configuration. The synchronous inputs `gpu_select` and `shared_art` require synchronization if driven by physical switches.

本版刻意保留两条输出以便同帧观察。两套双页显存加 GPU 工作区共 600 KiB，尚未计入背景纹理、变换表、余辉缓存和多读口复制。面向真实器件还需要综合、资源评估、时序约束和上板验证。
