# Changelog · 版本记录

[Downloads · 下载](https://github.com/liduo111/Bitfox8/releases) · [Roadmap · 计划](ROADMAP.md)

## Unreleased · 尚未发布

No user-visible changes recorded yet. 当前没有待发布的用户可见变更。

## [V4.0.0](https://github.com/liduo111/Bitfox8/releases/tag/v4.0.0) · 2026-12-28

- Boot into a 67-instruction launcher and switch between three game banks. Settings persist until reset.
- Added two 120 KiB frame buffers, button synchronization and debounce, independent video scanout, TMDS encoding and a separately tested serializer.
- Verified 30 captured frames against the browser model. Physical FPGA deployment remains untested.

开机即可选择三款游戏，切换自动操控、扫描线与游戏速度。新增双页显存、按键消抖、显示时序、视频编码、独立串行测试和可交互的信号探针。整机与浏览器参考画面相符，尚未上板。

## [V3.0.0](https://github.com/liduo111/Bitfox8/releases/tag/v3.0.0) · 2026-12-28

- V3 added a fixed-function RGB565 PPU, three scene pipelines, a dual-renderer comparison and an independent pixel test.
- The same saved snapshot includes the V2 hardware memory, bus, memory-mapped inputs and single-step monitor.

V3 增加专用图形处理器和双屏对照。V2 的存储器、总线、按键接口与单步监视器一并保存在这个快照中。没有独立保存的 V2 标签。

## [V1.0.0](https://github.com/liduo111/Bitfox8/releases/tag/v1.0.0) · 2026-12-28

- Introduced the 8-bit Verilog CPU, assembler, browser workbench and three game programs with browser peripherals.

首个可运行版本包含 8 位 CPU、汇编器、片上逻辑观察界面及三款游戏。显示和存储外设由浏览器提供。

Dates above record GitHub publication. Historical tags import the original project snapshots. 以上日期为 GitHub 发布日，历史标签根据留存源码包建立。
