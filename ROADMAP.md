# Roadmap · 路线图

[V6.1 baseline · 当前基线](https://github.com/liduo111/Bitfox8/releases/tag/v6.1.0) · [What shipped · 已发布](CHANGELOG.md)

Completed work links to verification. Open items are proposals without a fixed schedule or board. 已完成的任务附验证记录，其余为候选实验。

## A · Load a cartridge without changing the hardware
## 让 CPU 运行后来才写好的程序

Start with a writable instruction bank behind the existing UI. Keep the launcher in ROM. Use a testbench as the first loader, then choose a physical transport after validating the interface.

先做可写程序页，保留只读启动菜单。第一次实验用测试台输入机器码，验证后再决定是否接串口或存储卡。

- [ ] Define the word format, length limit, bank selection and reset rules. 定义程序格式、容量上限与复位行为。
- [ ] Run two different short programs on the same hardware build. 同一份硬件运行两段不同程序。
- [ ] Reject an oversized or incomplete load and preserve the previous program. 对非法长度或未完成传输保留旧程序。
- [ ] Boot every existing cartridge and compare the reference frames. 回归现有卡带和参考像素。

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

- [ ] Compile a small typed CPU program to existing assembly. Check RAM usage, bank capacity, execution cycles and state against a hand-written version. 从有变量、循环和显式寄存器访问的程序开始，输出源码位置、汇编和机器码。
- [ ] Compile color expressions into the two temporary registers and eight slots of the fragment ISA. 像素表达式超出寄存器或指令容量时给出诊断。
- [ ] Define buffer layouts and upload, dispatch, wait and readback on one queue. 用同一接口切换软件参考与硬件实现，核对每一步的输出。
- [ ] Replay the 475 decisions with a signed dot-product engine. Count transfers and stalls, then test a second workload before committing to a general compute ISA. 先测两类负载，再决定是否引入通用内核和线程模型。

[Arithmetic experiment and proposed API · 实验与接口草案](guides/compute.md)

## Later questions · 长期方向

How small can a compiler for this ISA be? Which operations would justify a dedicated accelerator? Start with a measured workload before changing the ISA.

最小的编译器可以做到什么程度？哪些计算值得加入专用加速器？先测量工作负载，再决定是否改变指令集。
