# Roadmap · 路线图

[V8.1 baseline · 当前基线](https://github.com/liduo111/Bitfox8/releases/tag/v8.1.0) · [What shipped · 已发布](CHANGELOG.md)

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

The [original control path](guides/bus.md) and [V6.9 memory system](guides/fabric.md) coexist. 旧设备地址保留，B32 可用新端口连接计算单元。

- [ ] Connect one small signed INT8 dot-product unit through the device slot. 先定义溢出规则，对照软件结果，检查错误与完成状态。
- [x] Measure [eight competing ports](reports/fabric.log) and [native ticket streams](reports/native32-test.log) during background transfers. 记录等待、读写次数和存储体使用情况。
- [x] Test [128-bit AXI4 bursts](reports/fabric.log) with independent stalls and the existing control addresses. 兼容原有程序，验证突发传输与错误应答。
- [ ] Test a real compute client and evaluate AXI4-Stream if needed for continuous data. 评估连续流、跨时钟和片外存储接口。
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
- [x] Measure signed [Q15 arithmetic](reports/runtime-stress.log), stack use and [spill counts](generated/fox2-runtime.json) on the three-task signal program. 用定点采样、滤波和显示记录内存与计算量。
- [ ] Compile color expressions into the two temporary registers and eight slots of the fragment ISA. 像素表达式超出寄存器或指令容量时给出诊断。
- [ ] Define buffer layouts and upload, dispatch, wait and readback on one queue. 用同一接口切换软件参考与硬件实现，核对每一步的输出。
- [x] Replay all 475 decisions with signed [CPU DOT8](reports/b32-video.log). 已在同一颗 B32 上比较标量和四路实现，保留两个旧核基线。
- [x] Count [matrix loads and stalls](generated/fox2-stats.json) alongside neural racing. 在两项负载上对照访存量和等待周期。

[Arithmetic experiment and proposed API · 实验与接口草案](guides/compute.md)

## H · B32 processor and compiler / 32 位处理器与编译器

- [x] Deliver a [selectable CPU](guides/b32.md), [BFX2 loader](reports/b32.log) and [CLI](reports/b32-cli.log). 核对中断、精确异常、最大程序和双槽切换。
- [x] Cross-check the [browser model and RTL](reports/b32-cross.log) and preserve the default 8-bit console. 逐周期验证算术、递归和设备程序，逐次验证整场比赛。
- [x] Define a [B32 ABI](guides/fox2.md) and verify [nested calls, register pressure and the stack guard](reports/fox2-check.log). 明确寄存器保存和参数传递规则。
- [x] Compile signed and unsigned arithmetic, arrays and recursion to BFX2. 保留原有 BFX1 输出，交叉验证[随机算术](reports/fox2-stress.log)与[独立 RTL](reports/fox2-cross.log)。
- [x] Compare [neural racing and matrix multiplication](reports/fox2-video.log) against two generations of handwritten assembly. 比较七路实现，记录代码大小、访存、栈与执行周期。

## I · B32 runtime / 程序运行时

- [x] Measure [allocation, bounds checks, fragmentation and reuse](reports/runtime-stress.log) under the 16 KiB limit. 在静态数据和栈的边界内验证动态缓冲区。
- [x] Link [Fox libraries](guides/runtime.md) and observe startup, execution and cleanup on B32. 通过[动态矩阵](reports/runtime-replay.log)测量分配、输入生成、内核与其余开销。
- [x] Accept new input on KEY and check an entire [synthetic digit set](reports/runtime-digits.log). 核对 2,000 张合成图的 24 个隐藏层输出和 10 个分类分数。
- [x] Inspect and step through library routines in the [workbench](reports/runtime-ui.log). 在示波图观察三个任务的调度与滤波输出。

## J · Cost of data movement / 搬运成本 · V6.9

- [x] Measure [setup, copies, contention and readback](reports/xmem-workloads.log). 同一份输入对照四种分块与预取方式，独立验证每个输出元素和 CPU 周期。
- [x] Validate [ordered queues and transfers](reports/xmem-stress.log) and [the live display](reports/b32-capture.log) during active traffic. 保留已有游戏的画面和声音，校验两个端口的原子取号。
- [x] Deliver a [scope and downloadable traces](reports/soc-ui.log). 从总线状态、分块结果和模型分数回溯每次实验。

## K · Programmable computing / 可编程计算

Each comparison includes launch, synchronization and collection. 未完成的版本号用于规划，实际排序取决于测试数据与板卡资源。

- [x] V7.0 · [Programmable integer GPU](guides/g7.md) with two shared native ports. [24 组测量](reports/g7-timings.csv)覆盖三种矩阵调度和三种推理批量。另有[并发测试](reports/native32-g7.log)和 [Fox 主机调用](site/dispatch.fox2)。
- [x] V7.1 · [Fox 3 and Fox Compute](guides/fox3.md). 高级语言、双目标编译、程序驻留与 [25 组对照](reports/fox3-bench.log)。
- [x] V7.2 · [FP32 hardware, conversion and Fox operations](guides/fp32.md). 通过独立数值参考验证舍入和边界。
- [x] V7.3 · [Mixed precision](guides/mixed.md). FP16 和 BF16 输入，FP32 累加，测量分块重用和有效吞吐。
- [x] V7.4 · [FoxBLAS, FoxNN and profiling](guides/libraries.md). 2,000 张合成图的层间复用减少 384,000 字节读写，另有[实测调优](reports/library-tuning.csv)和 [B32 调度](reports/library-host.csv)。
- [x] V7.5 · [N75 neural processor](guides/n75.md). INT8 双路乘法、跨层复用、量化、[三芯片同题对照](reports/n75.csv)、[端口竞争](reports/n75-check.log)、[四档资源效率](reports/n75-devices.csv)、[协议验证](reports/n75-proof.log)和[赛车卷积](reports/n75-vision.log)。
- [x] V7.6 · [M76 memory and interconnect](guides/m76.md). 八区独立读写、两级缓存、[多请求者并发](reports/m76-concurrent.csv)、宽 DMA、[异步外存接口](reports/m76-async.csv)及[流水推理](reports/m76-workloads.csv)。[资源评估](reports/m76-area.csv)对照兼容版和两档阵列。
- [ ] Measure on-device preprocessing and compact results. 保留 M76 的完整输出作对照，测量只传回分类结果能节省多少带宽，并检验同一条数据流的端到端延迟。
- [ ] Place and route a board-sized configuration. 选板后验证最高频率、拥塞、功耗和外部接口，保留每种配置的时序报告。
- [x] V8.0 · [Four B32 cores and Fox 4](guides/q8.md). 真实四核接入 M76，支持私有栈、独立中断、核间通知、原子操作、屏障与多线程编译。[物理单到四核](reports/q8-scale.csv)、[大小核和调度](reports/q8-design.csv)、[CPU、GPU 与 NPU 并发](reports/q8-native.log)均有复现记录。
- [ ] Measure frequency and power at the same constraints for 2P, 2P + 2E and 4P. 同一器件实测三种配置的频率、板上功耗与每次任务能耗，再确定面向实物的默认方案。
- [x] V8.1 · [FoxOS and FoxRT](guides/foxos.md). 四核抢占式调度、16 个任务、睡眠与唤醒、[多客户端队列](reports/os81-queues.csv)、[五层时序网络](reports/os81-bench.csv)和[逐拍验证](reports/os81-pins.log)已完成。系统以可信任务共享一份程序和地址空间。
- [ ] Protect independent programs. 设计权限切换、可检查的内存访问范围、独立装载和设备权限，验证出错任务无法改写内核或其他程序的缓冲区。
- [ ] Test simultaneous streams under a latency budget. 让视频和传感器程序长期同时运行，对比优先级、尾延迟、背压与吞吐，并测试突发数据到来时的服务公平性。
- [ ] Scale the network beyond shared RAM. 使用外存桥按层流式加载权重，研究卷积、稀疏性和片上复用，用独立采集的数据检查泛化。
