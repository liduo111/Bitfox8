<div align="center">

# 赤狐 8  ·  BITFOX 8

**从一条指令到一帧画面，构建一台可以逐层观察的 8 位计算机。**

[**在线玩 V5.5**](https://liduo111.github.io/Bitfox8/) · [English](README.md) · [35 秒演示](https://github.com/liduo111/Bitfox8/releases/download/v5.5.0/Bitfox8-V5.5-demo.mp4) · [离线单文件](https://github.com/liduo111/Bitfox8/releases/download/v5.5.0/Bitfox8-V5.5.html) · [版本与下载](https://github.com/liduo111/Bitfox8/releases)

[![自动验证](https://github.com/liduo111/Bitfox8/actions/workflows/verify.yml/badge.svg)](https://github.com/liduo111/Bitfox8/actions/workflows/verify.yml)
[![V5.5](https://img.shields.io/badge/V5.5-RTL_simulation-17735b)](https://github.com/liduo111/Bitfox8/releases/tag/v5.5.0)

[![暮色飞驰同帧对比，左侧为原 PPU，右侧为命令式 2D GPU](docs/images/road.png)](https://liduo111.github.io/Bitfox8/)

</div>

## V5.5 · 从一笔写入看懂总线

打开[赛车的总线记录](https://liduo111.github.io/Bitfox8/?game=road&bus=game)，看最后两笔写入。CPU 先向 `4000001C` 写入 GPU 显示列表编号，再向 `40000020` 写入 1，通知两条绘图通路开始工作。现在这颗 8 位 CPU 也能通过 32 位地址访问共享内存，指挥 DMA 搬数据。

点 [DMA 搬运](https://liduo111.github.io/Bitfox8/?bus=dma)，看 DMA 读写和外部主机轮询怎样交错进行。点[异常应答](https://liduo111.github.io/Bitfox8/?bus=fault)，看越界访问后如何定位错误。两个实验都在独立芯片模型中运行，保留游戏现场。点击色条可以定位到一笔访问，也能导出 CSV。

[![DMA 与外部主机交替使用总线](docs/images/bus-dma.png)](https://liduo111.github.io/Bitfox8/?bus=dma)

三路 AXI4-Lite 接口共用轮询仲裁器、4 KiB 共享 SRAM 和一套寄存器地址。新外设可以接入预留的同步端口。取指和像素扫描继续走独立通路。六页程序 ROM 和两组 V5.0 参考画面逐字节一致。**固件兼容性提醒** · F8–FF 已分配给指针和四个数据字节，旧的自制程序若在这段地址放变量，请改用 00–EF。

[接口规范与地址表](guides/bus.md) · [CPU 配置 DMA 的汇编实例](site/dma.asm) · [争用测试日志](reports/bus.log)

## 同一局游戏，两颗图形处理器

先打开[天空邮差 · 共用背景](https://liduo111.github.io/Bitfox8/?game=sky&art=shared)。空格暂停，按 **N** 前进一帧。点「滑动」把分界线移过飞机，再点「差异」看哪些像素发生了变化。打开「图形检查器」能看到这帧真正执行的命令、显存、寄存器和耗时。

左边的 PPU 直接用飞行场景电路计算像素。右边的 GPU 用 8 项 FIFO 接收通用绘图命令。两边读取同一份 CPU 状态。《天空邮差》首帧 PPU 用了 61,441 个时钟，GPU 用了 130,578 个时钟。GPU 需要先绘制再读出工作区，换来的好处是五张卡带能复用同一套图形电路。切换背景还能把美术差异和运动图层差异分开看。

[五款游戏的实测数据与命令格式](guides/gpu.md) · [图形测试](reports/raster.log) · [像素对照日志](reports/comparison.log)

![GPU 命令明细和双页显存](docs/images/inspector.png)

## 按下 Enter，屏幕上为什么会出现一辆车？

按键稳定后，输入电路记住这次操作。CPU 读取事件，离开只有 83 条指令的开机菜单，切换到赛车程序。程序写入几个字节，确定赛车位置、道路弯曲程度和远处晶体的距离。图形处理器接手，把场景画成 61,440 个像素。显示电路等到合适的时刻，才把新画面交给屏幕。

赤狐 8 希望把这条完整的路径呈现在你面前。你可以从一行汇编出发，观察一次写入怎样改变道路上的赛车。也可以从屏幕上的一粒像素出发，查看它的颜色、所在的扫描位置和最终的数字视频编码。

为此，项目从零定义了一套指令集，围绕它实现了 CPU、两遍汇编器、存储器、输入控制器、二维图形处理器、视频输出电路和六段裸机程序。另一条开发线负责把电路转换成可在浏览器运行的模型，再用独立的整机仿真检验它。

**V5.5 已达到可交互的数字电路仿真阶段。** 目前尚未完成特定 FPGA 的布局布线、时序收敛和实板显示验证。

## 三种体验，三种观察尺度

| 入口 | 推荐实验 |
|---|---|
| [V5.5 · 完整游戏机](https://liduo111.github.io/Bitfox8/) | 进入赛车游戏后按方向键接管。在「图形检查器」切换两套显存，再点「查看视频信号」。 |
| [V3 · 双屏图形实验台](https://liduo111.github.io/Bitfox8/compare/) | 暂停，选择「滑动对比」，把白线拖过车尾灯。两侧读取同一局游戏的状态，绘制方式各有不同。 |
| [V1 · CPU 实验台](https://liduo111.github.io/Bitfox8/cpu/) | 打开汇编编辑器，修改程序，逐条执行指令，观察寄存器、总线和逻辑单元。 |

**方向键**选择或接管游戏，**Enter / Z** 确认或暂停，**Esc / X** 结束本局并返回。也可以直接点卡带。「系统设置」能切换自动操控、扫描线与游戏速度，切换卡带会保留偏好，复位恢复默认值。

## 五张卡带怎么玩

默认打开自动操控，按一下方向键即可接管。想从第一秒开始手动玩，可以先点「系统设置」关掉「自动操控」。结算后按 **Enter** 重玩，按 **Esc** 回到刚才的卡带。

| 卡带 | 按键 | 获胜条件 |
|---|---|---|
| **天空邮差** | ↑ ↓ 调整高度 | 穿过信标得 1 分，正中得 2 分。累计 12 分获胜，漏掉 3 次结束飞行。 |
| **极光守卫** | ← → 移动炮台 | 持续瞄准 8 帧自动开火。击落 12 架获胜，漏掉 3 架防线失守。 |
| 暮色飞驰 | ← → 转向 | 接蓝晶、躲红叉，连续接到第 3 颗加 1 分。漏蓝或碰红扣一格护甲，三格耗尽前拿到 12 分。 |
| 月面双打 | ↑ ↓ 移动左拍 | 球拍边缘可以改变回球方向，回合越长球速越快，先得 3 分获胜。 |
| 光轨花园 | 点按 ← → 切换频比 | 把右上角频比调到目标值并保持 24 帧。黄条倒计时，绿条记录锁定进度，完成 5 次获胜。 |

| 天空邮差 | 极光守卫 |
|---|---|
| ![海面上方的飞机和信标](docs/images/sky.png) | ![极光下追踪目标的炮台](docs/images/guard.png) |

## 一条 SHOW 指令，三个时间尺度

CPU 的数据通路宽 8 位，每条指令占 16 位。高 8 位选择操作，低 8 位提供立即数、地址或保留字段。下面截取了 [赛车固件](site/road.asm) 中向左转弯和提交画面的两段代码。

~~~asm
LDA $02       ; 读取赛车的横向位置
SUBI 4        ; 向左移动四个单位
STA $02       ; RAM 和图形处理器都能看到本次写入
; ……继续更新晶体、得分和其他场景状态……
LDI 0         ; 选择赛车绘图列表
STA DRAW      ; 把列表号写到 $F7
SHOW          ; 机器码 0x3000，两边同时开始绘制
~~~

1. **指令执行。** [CPU](rtl/bitfox8.v) 提交一次写操作。[系统总线](rtl/bf_fabric.v) 更新数据 RAM，图形处理器也记住了新的车位。CPU 只改了一个字节，整辆车就能移动。
2. **画面生成。** 执行 [SHOW](rtl/bf_ppu.v) 后，CPU 暂停提交新指令。PPU 和 [GPU](rtl/bf_gpu.v) 各自绘制一幅 320 × 192 的 RGB565 画面。不同场景耗时不同，例如光轨首次出现或改变频比时要先清空余辉缓存。
3. **视频扫描。** [显示控制器](rtl/bf_scan.v) 从一页读取像素，另一页接收新画面。每页占 120 KiB。只有整幅画面写完，才能在帧边界换页。如果最后一个像素恰好在边界到达，旧画面会多显示一次。

~~~mermaid
flowchart LR
    Keys[按键] --> Pad[同步与消抖]
    Pad --> Bus[AXI4-Lite 控制总线]
    DMA <--> Bus
    Host[外部主机] <--> Bus
    Bus <--> SRAM[4 KiB 共享区]
    Bus <--> Device[外设窗口]
    ROM[六页程序 ROM] --> CPU[赤狐 8 CPU]
    CPU <--> Bus
    Bus <--> RAM[256 字节 RAM]
    Bus -->|场景参数| PPU[图形处理器]
    Bus -->|SHOW| PPU
    Bus -->|SHOW| GPU[2D GPU]
    Bus -->|F7| FIFO[Display list + FIFO]
    FIFO --> GPU
    Art --> GPU
    GPU -->|RGB565| GFB[GPU A/B]
    GFB --> GS[GPU scanout]
    GS --> TX
    Art[纹理与系数 ROM] --> PPU
    PPU -->|RGB565| FB[双页显存]
    FB --> Scan[视频扫描]
    Scan --> TX[三路 TMDS 编码]
~~~

以设计目标 25.2 MHz 的像素时钟计算，每帧包含 800 × 525 个时钟位置。原始画面放大两倍，在 640 × 480 有效区中间占据 640 × 384 像素。即使游戏每秒只更新 30 次或 15 次，显示电路仍按每秒 60 次的节奏扫描。浏览器中的实际仿真速度取决于电脑性能。

![视频探针可以选择像素位置，查看行场同步和三路 TMDS 编码](docs/images/signal.png)

## 六段程序，共用一颗处理器

| 程序页 | 固件 | 已用指令 / 页容量 | 值得观察的实现 |
|---|---|---:|---|
| 0 | [暮色飞驰](site/road.asm) | 143 / 256 | 定点数透视、卷动天际线、车辆精灵与道路标线 |
| 1 | [月面双打](site/orbit.asm) | 170 / 256 | 球拍、球体、冲击闪光、尾迹和比分叠加 |
| 2 | [光轨花园](site/bloom.asm) | 115 / 256 | 64 个顶点、整数插值和逐像素衰减的余辉 |
| 3 | [开机菜单](site/menu.asm) | 83 / 256 | 游戏选择、偏好设置和程序页切换 |
| 4 | [天空邮差](site/sky.asm) | 117 / 256 | 动态信标、气流、邮件与飞机精灵 |
| 5 | [极光守卫](site/guard.asm) | 134 / 256 | 移动目标、锁定进度、光束与命中效果 |

这里没有操作系统。启动时选中第 3 页，菜单把游戏编号写到 F3，硬件负责切换程序页、清空工作 RAM，并让 CPU 从地址 0 开始运行。偏好寄存器和正在显示的画面独立保留。按返回键时，游戏也通过相同的总线接口回到菜单。

<details>
<summary><strong>展开查看 V3 原版 JavaScript 与电路模型的画面对比</strong></summary>

![三张卡带的两种绘制效果](docs/images/comparison.png)

左边由原版 Canvas 绘制，右边由 Verilog 导出的图形电路模型生成。颜色精度、透明叠加、光晕和余辉算法不同。下面的逐像素验证比较的是同一套 Verilog 电路在两条仿真路径下的输出。

</details>

## 浏览器为什么能运行一颗 Verilog CPU？

[模型生成器](sim/emit.py) 读取 Yosys 展平的网表，将项目用到的电路结构转换成两态、逐时钟执行的模型。Zig 把它编译成 WebAssembly。[浏览器桥接代码](sim/bridge.c) 推进 CPU、两条图形路径和两套显示电路，省略空闲等待和重复刷新，按需要计算被选中的 TMDS 码字。

网页直接输入消抖后的事件。[独立的 Verilator 测试](sim/native.cpp) 则从原始按键、时钟和复位引脚开始，运行完整硬件顶层。这样可以单独检查网页简化过的环节。

| V5.5 已验证范围 | 结果 | 原始记录 |
|---|---|---|
| AXI4-Lite 与 DMA | 游戏序列 2,646 次读、1,601 次写。另测三路争用和裸机搬运程序 | [总线日志](reports/bus.log) |
| 整机扫描 | 85 个扫描周期、3,570 万个时钟、10,710 万个 TMDS 码字 | [整机日志](reports/native-test.log) |
| 浏览器与整机仿真 | 40 对画面、共 24,576,000 个 RGB565 像素，**两路各自与参考输出零差异** | [像素对照](reports/comparison.log) |
| GPU 绘图 | 61,440 个像素，覆盖裁剪、翻转、透明与缩放 | [图形测试](reports/raster.log) |
| 游戏固件 | 五款游戏分别通关和失败，验证暂停、重玩、退出和光标恢复 | [游戏日志](reports/gameplay.log) |
| 按键与显存边界 | 抖动、长按、过晚写入、画面未完成、重复显示 | [边界测试](reports/edges.log) |
| 独立串行参考电路 | 每通道 1,028 个码字，覆盖 4 种控制码 | [串行验证](reports/serial.log) |

这些结果覆盖已测输入。[顶层电路](rtl/bitfox_system.v) 提供并行视频码字，[串行参考模块](rtl/bf_serial.v) 单独验证。真实开发板还需要匹配的时钟、引脚、串行器和物理接口。

## 本地运行与复现

直接下载 [离线 HTML](https://github.com/liduo111/Bitfox8/releases/download/v5.5.0/Bitfox8-V5.5.html) 就能玩。要核对源码、固件与参考画面，准备 Python 和 Node.js 后执行以下命令。

~~~sh
git clone https://github.com/liduo111/Bitfox8.git
cd Bitfox8
python scripts/check.py
~~~

要从硬件和固件重新生成模型，请先阅读 [中文硬件与构建手册](guides/hardware.zh-CN.md)，再运行完整回归。

~~~sh
npm ci --ignore-scripts
python reproduce.py --rebuild --rtl --browser
~~~

## 接下来想验证什么？

赤狐 8 的前四个里程碑解决了如何从一颗 CPU 走到一台可交互的仿真游戏机。下一步有两条值得探索的路径。一条让处理器从可写程序存储器加载新卡带，另一条把现在的像素流送到真实显示器。两条路径的候选方案和验收条件都写在 [路线图](ROADMAP.md) 中。

[硬件手册](guides/hardware.zh-CN.md) · [版本记录](CHANGELOG.md) · [协作流程](CONTRIBUTING.md) · [项目维护指南](guides/project-management.zh-CN.md)

赤狐 8 是一个借助 AI 共同开发的个人软硬件项目。仓库保留了可读源码、参考画面和复现命令，欢迎从任意一条指令开始检验。
