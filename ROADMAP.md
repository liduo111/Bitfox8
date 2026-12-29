# Roadmap · 路线图

[V6.6 baseline · 当前基线](https://github.com/liduo111/Bitfox8/releases/tag/v6.6.0) · [What shipped · 已发布](CHANGELOG.md)

Completed work links to verification. Open items are proposals without a fixed schedule or board. 已完成的任务附验证记录，其余为候选实验。

## A · Load a cartridge without changing the hardware
## 让 CPU 运行后来才写好的程序

V6.5 delivers [two writable slots](guides/isa65.md) behind the AXI host port. The [Fox workbench](guides/fox.md) and CLI share the same file format. Physical transport remains open.

启动菜单留在 ROM，浏览器和测试台都能装载同一程序。选择实物板后再决定传输接口。

- [x] Define the word format, length limit, bank selection and reset rules. 定义程序格式、容量上限与复位行为。
- [x] Run two different short programs on the same hardware build. 同一份硬件运行两段不同程序。
- [x] Reject an oversized or incomplete load and preserve the previous program. 对非法长度或未完成传输保留旧程序。
- [x] Boot every existing cartridge and compare the reference frames. 回归现有卡带和参考像素。

- [ ] Choose a board transport, test power interruption and measure throughput. 验证实际传输与断电行为。

[4,096-word boot](reports/program65.log) · [Host files](reports/cli-check.log) · [Three race paths](reports/fox-video.log) · [Classic images](reports/legacy.log)

## B · Bring a frame to a real display
## 把仿真画面送到真实显示器

Choose a target device and video path before writing board constraints. Preserve the board-independent top level so the same tests continue to run.

先选定器件和视频通路，再编写板级约束。保留现有的板卡无关顶层和回归测试。

- [ ] Record the part number, clock sources, button polarity and display interface. 记录器件、时钟、按键与显示接口。
- [ ] Implement the board adapter, build from a command line and review the timing reports. 用脚本构建板级工程并检查时序。
- [ ] Capture a real boot, game switch and return using physical buttons. 用实物按键完成开机、切换游戏和返回菜单。
- [ ] Publish measured results separately from simulation results. 将实测结果和仿真结果分开记录。

## C · Programmable pixels · V6.0
## 可编程像素实验

- [x] Keep the V5 [command processor](guides/gpu.md) and both renderers available. 保留现有双屏基线。
- [x] Specify shader registers, data widths and arithmetic rules. 定义着色寄存器和定点运算规则。
- [x] Compare eight lanes against a scalar reference on identical inputs. 八路并行与标量结果逐像素对照。
- [x] Change one shader without editing RTL and measure the cost. 只改着色程序并记录性能变化。

[V6 architecture and measurements / 架构与实测](guides/gpu6.md) · [Geometry / 三维](reports/mesh-check.log) · [Program tests / 着色测试](reports/shader-check.log)

## D · Compute and bandwidth / 计算与带宽

The [V5.5 interface](guides/bus.md) is the starting point. V5.5 已具备控制面、共享 SRAM 和 DMA。下面各项尚未实现。

- [ ] Connect one small signed INT8 dot-product unit through the device slot. 先定义溢出规则，对照软件结果，检查错误与完成状态。
- [ ] Measure host, DMA and accelerator latency under contention. 记录每帧等待拍数与数据量。
- [ ] Evaluate burst AXI4 for bulk memory and AXI4-Stream for continuous data if throughput demands it. 先测实际带宽，再决定突发或流式接口，保留现有控制地址。
- [ ] Check clock crossings and memory inference on the selected board. 验证跨时钟域、存储映射及显示截止时间。

## E · Graphics follow-ups / 图形候选实验

- [x] Clip race triangle coverage at all four viewport edges. 赛车支持跨界绘制。[Coverage checks](reports/depth.log)
- [ ] Extend this behavior to the OBJ lab, which currently discards out-of-view faces. 为通用模型查看器加入跨界绘制。
- [ ] Compare a single-renderer build with the three-way reference using post-route timing and memory reports. 比较单渲染器配置与三路对照版的时序和存储开销。
- [ ] Evaluate a programmable vertex stage and perspective-correct texture sampling. 评估可编程顶点和透视校正纹理采样。

## F · Ridgeline / 云脊竞速 · V6.1

- [x] Run the sixth cartridge on the 8-bit CPU, including the default driving policy. 第六张卡带在 CPU 上跑完比赛。[Firmware](reports/ridge.log)
- [x] Drive V6 graphics, engine audio and gameplay from the same state. 用同一份状态驱动三维画面和音效，核对完整比赛。[Video](reports/race-regression.log) · [Audio](reports/motor.log)
- [x] Collect a reproducible neural workload and validate the controller with firmware AUTO off. 保留主机端推理基线，记录 475 次决策。[INT8](reports/inference.log)

## G · Compilers and host runtime / 编译器与主机运行时

- [x] Compile [Ridgeline](site/ridge.fox) and [an unsigned dot product](site/dot.fox) to the extended CPU, check source maps, RAM, capacity and clocks. [Fox](guides/fox.md) 支持函数、数组、循环和显式寄存器访问，生成可装载的程序。[Tests](reports/fox-check.log)
- [ ] Measure signed fixed-point arithmetic, RAM pressure and spill cost on a second non-graphics workload. 用带符号的数值程序量化现有指令与内存的限制。
- [ ] Compile color expressions into the two temporary registers and eight slots of the fragment ISA. 像素表达式超出寄存器或指令容量时给出诊断。
- [ ] Define buffer layouts and upload, dispatch, wait and readback on one queue. 用同一接口切换软件参考与硬件实现，核对每一步的输出。
- [x] Replay all 475 decisions with signed [CPU DOT8](reports/b32-video.log). 已在同一颗 B32 上比较标量和四路实现，保留两个旧核基线。
- [ ] Count traffic and wait states on a second workload before choosing a GPU compute model or a dedicated tensor unit. 先测第二类任务的访存与等待，再决定通用计算和专用单元的分工。

[Arithmetic experiment and proposed API · 实验与接口草案](guides/compute.md)

## H · B32 processor and compiler / 32 位处理器与编译器

- [x] Deliver a [selectable CPU](guides/b32.md), [BFX2 loader](reports/b32.log) and [CLI](reports/b32-cli.log). 核对中断、精确异常、最大程序和双槽切换。
- [x] Cross-check the [browser model and RTL](reports/b32-cross.log) and preserve the default 8-bit console. 逐周期验证算术、递归和设备程序，逐次验证整场比赛。
- [ ] Proposed V6.7 milestone. Specify a B32 calling convention, argument and return registers, callee saves and stack alignment. 用递归、嵌套调用、溢出和栈边界测试约定。
- [ ] Add a Fox compiler target for signed and unsigned B32 arithmetic and arrays. Preserve explicit BFX1 output. 用小程序验证 32 位整数、数组偏移和函数调用，保留 8 位编译路径。
- [ ] Compare compiled and handwritten Ridgeline on identical weights and inputs. Check all hidden values, actions and frames. 编译器先生成标量代码，再尝试 DOT8，记录代码尺寸、栈峰值、溢出到内存的次数和周期。

## Later questions · 长期方向

Which second workload stresses 16 KiB of local memory? When would a dedicated accelerator save enough cycles to justify moving its operands?

哪种任务会先用完 16 KiB 局部存储？专用加速器节省的计算周期是否足以抵消搬运开销？
