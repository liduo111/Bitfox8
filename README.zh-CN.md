<div align="center">

# 赤狐 8  ·  BITFOX 8

**从一条指令到一帧画面，构建一台可以逐层观察的 8 位计算机。**

[**在线玩 V6.5**](https://liduo111.github.io/Bitfox8/?v=6.5.0) · [English](README.md) · [28 秒改装实录](https://github.com/liduo111/Bitfox8/releases/download/v6.5.0/Bitfox8-V6.5-demo.mp4) · [离线单文件](https://github.com/liduo111/Bitfox8/releases/download/v6.5.0/Bitfox8-V6.5.html) · [版本与下载](https://github.com/liduo111/Bitfox8/releases)

[![自动验证](https://github.com/liduo111/Bitfox8/actions/workflows/verify.yml/badge.svg)](https://github.com/liduo111/Bitfox8/actions/workflows/verify.yml)
[![V6.5](https://img.shields.io/badge/V6.5-RTL_simulation-17735b)](https://github.com/liduo111/Bitfox8/releases/tag/v6.5.0)

[![两种增压速度，同一条赛道](docs/images/fox-tunes.png)](https://github.com/liduo111/Bitfox8/releases/download/v6.5.0/Bitfox8-V6.5-demo.mp4)

[**打开 Fox 编译器**](https://liduo111.github.io/Bitfox8/?lab=fox&v=6.5.0) · [**我来开**](https://liduo111.github.io/Bitfox8/?game=ridge&drive=manual) · [看 CPU 自动跑](https://liduo111.github.io/Bitfox8/?game=ridge) · [拆开三角形](https://liduo111.github.io/Bitfox8/?game=ridge&lab=race&slice=wire) · [看 INT8 网络开车](https://liduo111.github.io/Bitfox8/?game=ridge&drive=int8)

</div>

## V6.5 · 用自己的编译器改写一场 3D 比赛

打开 [Fox 工作台](https://liduo111.github.io/Bitfox8/?lab=fox&v=6.5.0)，点击 **改到 360 km/h**。第 4 行的 `BOOST_SPEED` 会从 10 变成 12。按 **Ctrl + Enter**，再点 **装载并运行**。看右侧时速表，再看冲线时刻。默认赛车在第 476 次更新夺冠，改过的赛车在第 426 次更新夺冠。按每秒 30 次更新折算，**15.87 秒缩短到 14.20 秒**。

[![编辑器左侧是 ridge.fox，右侧是独立 CPU 与 GPU 跑出的实况](docs/images/fox-editor.png)](https://liduo111.github.io/Bitfox8/?lab=fox&v=6.5.0)

[原版 300 km/h](https://liduo111.github.io/Bitfox8/?game=ridge&cpu=load&v=6.5.0) · [改装版 360 km/h](https://liduo111.github.io/Bitfox8/?game=ridge&cpu=turbo&v=6.5.0) · [手写汇编](https://liduo111.github.io/Bitfox8/?game=ridge&cpu=classic&v=6.5.0) · [对比 CPU 周期](https://liduo111.github.io/Bitfox8/?lab=fox&tab=compare&v=6.5.0) · [调试向量点积](https://liduo111.github.io/Bitfox8/?lab=fox&example=dot&v=6.5.0)

赛车的 [Fox 源码](site/ridge.fox) 经词法分析、类型检查和优化，生成[汇编](generated/ridge65.asm)、[机器码](generated/ridge65.bfx)和[源码地址表](generated/ridge65.map.json)。编辑器把 438 字节的程序写入仿真芯片。主机走 AXI4-Lite，逐字送入备用程序区。硬件核对字数与 CRC 后才切换程序。改规则不用重新综合硬件。点「指令调试」可以从一行源码追到寄存器和私有 RAM。

| 同一场 476 次更新的自动比赛 | 程序字数 | 执行指令 | CPU 周期 | 其中总线等待 |
|---|---:|---:|---:|---:|
| 原版手写汇编 | 239 | 46,802 | 86,830 | 40,028 |
| Fox 关闭优化 | 318 | 63,686 | 67,494 | 3,808 |
| Fox 默认优化 | **214** | **45,021** | **48,829** | **3,808** |

CPU 仍然是 8 位，每条指令占 16 位。可执行空间从每页 256 字增至每份程序 4,096 字。新增跨页跳转、16 层函数返回栈、8×8 乘法、带进位运算与单周期私有 RAM 指令。相对原汇编版，CPU 周期减少 **43.8%**。其中大部分收益来自减少总线等待。单看新指令集上的编译优化，周期减少 **27.7%**。这组测试保持原速，排除了装载和 GPU 绘制时间。上面的赛车提速来自修改游戏参数。

V6.5 同一速度下，原汇编、内置 Fox 和加载 Fox 三路各输出 146,227,200 个像素和 380,800 个音频采样，逐项一致。与旧版本归档对照时，[仪表修复](reports/hud-diff.log)让 16 帧的速度从错误的 014 显示为 270，其他像素和声音保持一致。

[上手与语言说明](guides/fox.md) · [CPU 指令集与装载协议](guides/isa65.md) · [看 222 笔装载访问](https://liduo111.github.io/Bitfox8/?bus=program&v=6.5.0) · [完整回放记录](reports/fox-video.log)

## V6.1 · 云脊竞速

落日照在跨海公路上。你从第 9 名出发，第一辆车就在正前方。先向右错开车身，再按住增压。40 个游戏秒，3 点耐久，超过 8 辆车就能率先冲线。**← →** 转向，**↑** 增压，**↓** 刹车，**R** 重新手动发车。空格暂停，**N** 看下一帧，**Esc** 返回。也支持 WASD 和触屏。点击「引擎声」，可以听到 Verilog 电路随车速、增压和碰撞生成的 24 kHz 声音。

默认启动 [Fox 版赛车](site/ridge.fox)，原有 [239 字的手写汇编](site/ridge.asm)仍可切换。转向、碰撞、增压、超车、胜负和默认的自动驾驶都在 8 位 CPU 上执行。V6 GPU 从 501 个局部三角形中取出可见部分，完成透视投影、屏幕边界处理和深度测试。车身、路面和路牌来自三维模型，海湾和城市来自随镜头移动的全景图。**这款游戏只使用 V6 渲染**，原有五款游戏保留 PPU、V5 与 V6 同帧对比。

[![云脊竞速的游戏画面、实时硬件计数和操作面板](docs/images/ridgeline.png)](https://liduo111.github.io/Bitfox8/?game=ridge)

| [拆开同一帧](https://liduo111.github.io/Bitfox8/?game=ridge&lab=race&slice=wire) | [让小网络开车](https://liduo111.github.io/Bitfox8/?game=ridge&drive=int8) |
|---|---|
| ![GPU 输出与顶点提交顺序](docs/images/race-layers.png) | ![8 个输入、16 个隐藏层数值和 4 个输出分数](docs/images/race-ai.png) |
| 点「查看 3D 分层」，逐个检查三角形，或者让同一帧显示深度、关闭遮挡测试。 | 点「查看 AI」，检查最近一次按键的依据。INT8 网络在**电脑端**计算，参数共 272 字节。 |

默认 CPU 自动驾驶用 **476 次更新**完赛。GPU 累计提交 179,443 个三角形，每帧绘制耗时 40,357 至 56,223 拍。另一次试验关掉固件自动操控，量化网络根据车况连续作出 475 次决策，同样满耐久夺冠。输入和结果经过仿真的 AXI 接口与共享 SRAM。目前网络乘加由主机软件执行。[同时看两场比赛](https://github.com/liduo111/Bitfox8/releases/download/v6.1.0/Bitfox8-V6.1-duel.mp4)。两条路线在 476 次更新中有 275 次横向位置不同，差距在第 6.8 秒首次达到最大值。[游戏与硬件细节](guides/ridge.md) · [神经网络实验与编译器路线](guides/compute.md) · [赛车回归记录](reports/race-regression.log)

## V6 · 转动一只赤狐，看 GPU 如何决定每个像素的颜色

[![赤狐 8 的 3D 实验台，106 个三角形组成一只赤狐](docs/images/mesh.png)](https://liduo111.github.io/Bitfox8/?lab=3d&mesh=fox&spin=1)

[打开 3D 实验台](https://liduo111.github.io/Bitfox8/?lab=3d&mesh=fox&spin=1)，拖动赤狐，观察耳尖、眼睛和口鼻之间的遮挡。模型由 106 个三角形组成。浏览器把顶点数据和相机参数经 AXI4-Lite 送入电路模型。Verilog 实现的 GPU 负责旋转、透视投影、面光照和逐像素深度判断。也可以换成[芯片模型](https://liduo111.github.io/Bitfox8/?lab=3d&mesh=chip)，点「深度」看远近，或点「导入 OBJ」载入自己的低多边形模型。

[试试两个交叉三角形](https://liduo111.github.io/Bitfox8/?lab=3d&mesh=cross)。保持初始角度，勾选「反转三角形提交顺序」，画面改变 **0 个像素**。关掉「深度测试」再改变顺序，这次有 **3,277 个像素**换了颜色。[自动化测试](sim/mesh-check.cjs)每次运行都会复现这个实验。

| [给像素写程序](https://liduo111.github.io/Bitfox8/?game=sky&shader=pulse&lab=shader) | [同一局赛车，两种渲染效果](https://liduo111.github.io/Bitfox8/?game=road&shader=neon) |
|---|---|
| ![着色程序的 A、B 寄存器和机器码](docs/images/shader-lab.png) | ![左边 V5，右边是加载了像素程序的 V6](docs/images/programmed.png) |
| 点选一个像素，看每条指令执行后的 A、B 寄存器。程序最多八条，按 Ctrl + Enter 预览，点「写入 GPU」提交。 | 从专用 PPU、标量 V5、八路并行 V6 中任选两路。空格暂停，按 N 单帧推进。「图形检查器」会列出实际的绘图命令。 |

### 速度提高了多少？

[同一段整机回放](reports/native-test.log)包含 17 帧实际游戏绘制。从 SHOW 到最后一组输出，V5 累计 **2,175,073** 拍，V6 用了 **168,152** 拍。按同频计算，V6 的绘制速度约为 V5 的 **12.94 倍**。原色模式下，包含消隐区在内的 36,540,000 个扫描位置全部一致。原有五款游戏的程序 ROM 保持不变。与 V6.0 对照，两个旧渲染器各 20 帧游戏画面逐像素一致，菜单布局和设置入口已更新。

这次加速来自两处。八条并行通道一起处理相邻像素。背景命令只用 960 拍清除覆盖标记，等到最终输出时，才把贴图与前景合成 7,680 组像素。《天空邮差》第一帧的 PPU、V5、V6 分别用了 61,441、130,578、10,240 拍。四条着色指令可以在原有流水线中完成，八条需要再跑一遍，耗时增至 17,920 拍。

**这里测的是 GPU 绘制时钟。** 三路显示电路会等待同一帧完成后一起换页，浏览器还要模拟三路硬件。游戏节奏、网页帧率和上板后的最高频率需要分别衡量。详见 [V6 图形架构、指令集与性能表](guides/gpu6.md)、[分模块综合报告](reports/xc7-blocks.txt)和 [V5 二维图形接口](guides/gpu.md)。

![图形检查器里的三路绘制时钟、双页显存和逐条命令](docs/images/inspector.png)

## 沿着总线追踪一条着色程序

[打开着色器总线实验](https://liduo111.github.io/Bitfox8/?bus=shader)，外部主机向 `40003000–4000300C` 写四条机器码，再向 `40003020` 写入长度完成提交。回到[游戏的总线记录](https://liduo111.github.io/Bitfox8/?game=road&bus=game)，CPU 在 `4000001C` 选择显示列表，在 `40000020` 启动绘制。GPU 在 SHOW 时锁定程序，画到一半改代码也不会让一帧出现两种效果。

[DMA 搬运](https://liduo111.github.io/Bitfox8/?bus=dma)和[异常应答](https://liduo111.github.io/Bitfox8/?bus=fault)都在独立模型上运行，保留当前游戏现场。点击色条能定位每笔访问，也可导出 CSV。三路主设备共用 4 KiB 共享 SRAM 和外设窗口，取指和像素扫描继续走独立通路。详见[地址表](guides/bus.md)和[裸机 DMA 实例](site/dma.asm)。

## 按下 Enter，屏幕上为什么会出现一辆车？

按键稳定后，输入电路记住这次操作。CPU 读取事件，离开只有 83 条指令的开机菜单，切换到赛车程序。程序写入几个字节，确定赛车位置、道路弯曲程度和远处晶体的距离。图形处理器接手，把场景画成 61,440 个像素。显示电路等到合适的时刻，才把新画面交给屏幕。

赤狐 8 希望把这条完整的路径呈现在你面前。你可以从一行汇编出发，观察一次写入怎样改变道路上的赛车。也可以从屏幕上的一粒像素出发，查看它的颜色、所在的扫描位置和最终的数字视频编码。

为此，项目从零定义了一套指令集，围绕它实现了 CPU、Fox 编译器、两遍汇编器、双槽程序存储器、输入控制器、二维光栅器、三维几何单元、像素着色器、视频输出电路和六款裸机游戏。另一条开发线负责把电路转换成可在浏览器运行的模型，再用独立的整机仿真检验它。

**V6.5 已达到可交互的数字电路仿真阶段。** 目前尚未完成特定 FPGA 的布局布线、时序收敛和实板显示验证。

## 三种体验，三种观察尺度

| 入口 | 推荐实验 |
|---|---|
| [V6.5 · 完整游戏机](https://liduo111.github.io/Bitfox8/) | 进入《云脊竞速》看 3D 分层，或在原有五款游戏中切换三套显存。 |
| [V3 · 双屏图形实验台](https://liduo111.github.io/Bitfox8/compare/) | 暂停，选择「滑动对比」，把白线拖过车尾灯。两侧读取同一局游戏的状态，绘制方式各有不同。 |
| [V1 · CPU 实验台](https://liduo111.github.io/Bitfox8/cpu/) | 打开汇编编辑器，修改程序，逐条执行指令，观察寄存器、总线和逻辑单元。 |

**方向键**选择或接管游戏，**Enter / Z** 确认或暂停，**Esc / X** 结束本局并返回。也可以直接点卡带。「系统设置」能切换自动操控、扫描线与游戏速度，切换卡带会保留偏好，复位恢复默认值。

## 六张卡带怎么玩

默认打开自动操控，按一下方向键即可接管。想从第一秒开始手动玩，可以先点「系统设置」关掉「自动操控」。结算后按 **Enter** 重玩，按 **Esc** 回到刚才的卡带。

| 卡带 | 按键 | 获胜条件 |
|---|---|---|
| **云脊竞速** | ← → 转向，↑ 增压，↓ 刹车 | 在 40 个游戏秒内超过 8 辆车，保住至少 1 点耐久。 |
| **天空邮差** | ↑ ↓ 调整高度 | 穿过信标得 1 分，正中得 2 分。累计 12 分获胜，漏掉 3 次结束飞行。 |
| **极光守卫** | ← → 移动炮台 | 持续瞄准 8 帧自动开火。击落 12 架获胜，漏掉 3 架防线失守。 |
| 暮色飞驰 | ← → 转向 | 接蓝晶、躲红叉，连续接到第 3 颗加 1 分。漏蓝或碰红扣一格护甲，三格耗尽前拿到 12 分。 |
| 月面双打 | ↑ ↓ 移动左拍 | 球拍边缘可以改变回球方向，回合越长球速越快，先得 3 分获胜。 |
| 光轨花园 | 点按 ← → 切换频比 | 把右上角频比调到目标值并保持 24 帧。黄条倒计时，绿条记录锁定进度，完成 5 次获胜。 |

| 天空邮差 | 极光守卫 |
|---|---|
| ![海面上方的飞机和信标](docs/images/sky.png) | ![极光下追踪目标的炮台](docs/images/guard.png) |

## 一条 SHOW 指令，三个时间尺度

CPU 的数据通路宽 8 位，每条指令占 16 位。经典格式用高 8 位选择操作，低 8 位提供操作数。扩展格式还能在一条指令中放下 12 位跳转地址，或同时放下地址和立即数。下面截取了 [赛车固件](site/road.asm) 中向左转弯和提交画面的两段代码。

~~~asm
LDA $02       ; 读取赛车的横向位置
SUBI 4        ; 向左移动四个单位
STA $02       ; RAM 和图形处理器都能看到本次写入
; ……继续更新晶体、得分和其他场景状态……
LDI 0         ; 选择赛车绘图列表
STA DRAW      ; 把列表号写到 $F7
SHOW          ; 机器码 0x3000，三路同时开始绘制
~~~

1. **指令执行。** [CPU](rtl/bitfox8.v) 提交一次写操作。[系统总线](rtl/bf_fabric.v) 更新数据 RAM，图形处理器也记住了新的车位。CPU 只改了一个字节，整辆车就能移动。
2. **画面生成。** 执行 [SHOW](rtl/bf_ppu.v) 后，CPU 暂停提交新指令。PPU、[V5](rtl/bf_gpu.v) 与 [V6](rtl/bf_gpu6.v) 各自绘制一幅 320 × 192 的 RGB565 画面。不同场景耗时不同，例如光轨首次出现或改变频比时要先清空余辉缓存。
3. **视频扫描。** [显示控制器](rtl/bf_scan.v) 从一页读取像素，另一页接收新画面。每页占 120 KiB。只有整幅画面写完，才能在帧边界换页。如果最后一个像素恰好在边界到达，旧画面会多显示一次。

~~~mermaid
flowchart LR
    Keys[按键] --> Pad[同步与消抖]
    Pad --> Bus[AXI4-Lite 控制总线]
    DMA <--> Bus
    Host[外部主机] <--> Bus
    Bus <--> SRAM[4 KiB 共享区]
    Bus <--> Device[外设窗口]
    ROM[七页经典 ROM 与 Fox 固件] --> CPU[赤狐 8 CPU]
    CPU <--> Bus
    Bus <--> Loader[双槽程序存储器]
    Loader --> CPU
    CPU <--> RAM[240 字节私有 RAM]
    Bus <--> RAM
    RAM -->|场景参数| PPU[图形处理器]
    Bus -->|SHOW| PPU
    Bus -->|SHOW| GPU[V5 GPU]
    Bus -->|F7| FIFO[Display list + FIFO]
    FIFO --> GPU
    Art --> GPU
    FIFO --> Wide[V6 SIMD8]
    RAM --> Ride[赛道投影]
    Ride --> Wide
    RAM --> Audio[24 kHz PCM]
    Bus -->|模型与程序| Wide
    Art --> Wide
    Wide -->|128 bit| Triple[V6 A/B]
    Triple --> Hold[同步换页与选择]
    GPU -->|RGB565| GFB[GPU A/B]
    GFB --> GS[GPU scanout]
    GS --> Hold
    Art[纹理与系数 ROM] --> PPU
    PPU -->|RGB565| FB[双页显存]
    FB --> Scan[视频扫描]
    Scan --> Hold
    Hold --> TX[三路 TMDS 编码]
~~~

以设计目标 25.2 MHz 的像素时钟计算，每帧包含 800 × 525 个时钟位置。原始画面放大两倍，在 640 × 480 有效区中间占据 640 × 384 像素。即使游戏每秒只更新 30 次或 15 次，显示电路仍按每秒 60 次的节奏扫描。浏览器中的实际仿真速度取决于电脑性能。

![视频探针可以选择像素位置，查看行场同步和三路 TMDS 编码](docs/images/signal.png)

## 七段程序，共用一颗处理器

| 程序页 | 固件 | 已用指令 / 页容量 | 值得观察的实现 |
|---|---|---:|---|
| 0 | [暮色飞驰](site/road.asm) | 143 / 256 | 定点数透视、卷动天际线、车辆精灵与道路标线 |
| 1 | [月面双打](site/orbit.asm) | 170 / 256 | 球拍、球体、冲击闪光、尾迹和比分叠加 |
| 2 | [光轨花园](site/bloom.asm) | 115 / 256 | 64 个顶点、整数插值和逐像素衰减的余辉 |
| 3 | [开机菜单](site/menu.asm) | 83 / 256 | 游戏选择、偏好设置和程序页切换 |
| 4 | [天空邮差](site/sky.asm) | 117 / 256 | 动态信标、气流、邮件与飞机精灵 |
| 5 | [极光守卫](site/guard.asm) | 134 / 256 | 移动目标、锁定进度、光束与命中效果 |
| 6 | [云脊竞速 · 默认](site/ridge.fox) | 214 / 4,096 | Fox 源码、私有写入、16 位运算和函数调用 |
| 6 · ASM | [云脊竞速](site/ridge.asm) | 239 / 256 | 转向、弯道、增压、碰撞、超车和冲线 |

这里没有操作系统。启动时选中第 3 页，菜单把游戏编号写到 F3，硬件负责切换程序页、清空工作 RAM，并让 CPU 从镜像入口（通常是地址 0）开始运行。偏好寄存器和正在显示的画面独立保留。按返回键时，游戏也通过相同的总线接口回到菜单。

<details>
<summary><strong>展开查看 V3 原版 JavaScript 与电路模型的画面对比</strong></summary>

![三张卡带的两种绘制效果](docs/images/comparison.png)

左边由原版 Canvas 绘制，右边由 Verilog 导出的图形电路模型生成。颜色精度、透明叠加、光晕和余辉算法不同。下面的逐像素验证比较的是同一套 Verilog 电路在两条仿真路径下的输出。

</details>

## 浏览器为什么能运行一颗 Verilog CPU？

[模型生成器](sim/emit.py) 读取 Yosys 展平的网表，将项目用到的电路结构转换成两态、逐时钟执行的模型。Zig 把它编译成 WebAssembly。[浏览器桥接代码](sim/bridge.c) 推进 CPU、三条图形路径和三套显示电路，省略空闲等待和重复刷新，按需要计算被选中的 TMDS 码字。交互模式会复用经过验证的扫描位置表。链接加上 `?scan=full` 可以切换到逐拍扫描。

网页直接输入消抖后的事件。[独立的 Verilator 测试](sim/native.cpp) 则从原始按键、时钟和复位引脚开始，运行完整硬件顶层。这样可以单独检查网页简化过的环节。

| V6.5 已验证范围 | 结果 | 原始记录 |
|---|---|---|
| CPU 与装载 | 65,536 组字节输入、16 层调用、满容量 4,096 字与失败恢复 | [指令](reports/isa.log) · [装载](reports/program65.log) |
| Fox | 11,490 次算术和条件检查、跨页程序、断点及程序文件往返 | [编译器](reports/fox-check.log) · [CLI](reports/cli-check.log) · [浏览器](reports/fox-ui.log) |
| V6 八路光栅器 | 标量逐像素对照，包含背压、翻转和缩放 | [对照日志](reports/wide.log) |
| 可编程着色 | 103 组 RTL 程序，另有 491,520 次像素对照 | [流水线](reports/shader.log) · [数值参考](reports/shader-check.log) |
| 三维几何 | 19 组姿态与输入、逐像素深度、顺序反转和 OBJ 导入 | [几何](reports/mesh-check.log) · [深度](reports/depth.log) |
| AXI4-Lite 与 DMA | 游戏序列 2,653 次读、1,604 次写。另测三路争用和裸机搬运程序 | [总线日志](reports/bus.log) |
| 整机扫描 | 87 个扫描周期、3,654 万个时钟、10,962 万个 TMDS 码字 | [整机日志](reports/native-test.log) |
| 浏览器与整机仿真 | 41 对画面、共 25,190,400 个 RGB565 像素，**两路各自与参考输出零差异** | [像素对照](reports/comparison.log) |
| GPU 绘图 | 61,440 个像素，覆盖裁剪、翻转、透明与缩放 | [图形测试](reports/raster.log) |
| 云脊竞速 | 对照 486 帧赛车画面，独立整机再核对三帧完整视频和 2,400 个声音采样 | [赛车](reports/race-regression.log) · [浏览器](reports/ridge-ui.log) |
| 主机 INT8 网络 | 16 组数值向量，475 次按键在 CPU 上独立重放 | [推理](reports/inference.log) · [CPU](reports/ridge.log) |
| 原有游戏固件 | 五款游戏分别通关和失败，验证暂停、重玩、退出和光标恢复 | [游戏日志](reports/gameplay.log) |
| 按键与显存边界 | 抖动、长按、过晚写入、画面未完成、重复显示 | [边界测试](reports/edges.log) |
| 独立串行参考电路 | 每通道 1,028 个码字，覆盖 4 种控制码 | [串行验证](reports/serial.log) |

这些结果覆盖已测输入。[顶层电路](rtl/bitfox_system.v) 提供并行视频码字，[串行参考模块](rtl/bf_serial.v) 单独验证。真实开发板还需要匹配的时钟、引脚、串行器和物理接口。

## 本地运行与复现

直接下载 [离线 HTML](https://github.com/liduo111/Bitfox8/releases/download/v6.5.0/Bitfox8-V6.5.html) 就能玩。要核对源码、固件与参考画面，准备 Python 和 Node.js 后执行以下命令。

~~~sh
git clone https://github.com/liduo111/Bitfox8.git
cd Bitfox8
node tools/fox.cjs run site/dot.fox
node tools/fox.cjs run site/ridge.fox --frames 500
python scripts/check.py
~~~

要从硬件和固件重新生成模型，请先阅读 [中文硬件与构建手册](guides/hardware.zh-CN.md)，再运行完整回归。

~~~sh
npm ci --ignore-scripts
python reproduce.py --rebuild --rtl --browser
~~~

## 接下来想验证什么？

赛车现在使用 214 个程序字和 24 字节私有 RAM。下一步可用[无符号点积](site/dot.fox)与[主机 INT8 试驾](guides/compute.md)界定带符号计算单元的精度和访存需求。物理装载接口、像素表达式编译器和实板适配仍待验证，验收条件见[路线图](ROADMAP.md)。

[硬件手册](guides/hardware.zh-CN.md) · [版本记录](CHANGELOG.md) · [协作流程](CONTRIBUTING.md) · [项目维护指南](guides/project-management.zh-CN.md)

赤狐 8 是一个借助 AI 共同开发的个人软硬件项目。仓库保留了可读源码、参考画面和复现命令，欢迎从任意一条指令开始检验。
