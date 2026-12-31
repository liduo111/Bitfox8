# Changelog · 版本记录

[Downloads · 下载](https://github.com/liduo111/Bitfox8/releases) · [Roadmap · 计划](ROADMAP.md)

## V8.1.0 · FoxOS, FoxRT and Motion-4 / 操作系统基础、异构运行时与视频推理

- [FoxOS](guides/foxos.md) runs a preemptive scheduler on each of four Q8 P cores. [Fox 4.1](site/foxos.js) links tasks, the kernel and bounded stacks into a BFX2 image. System calls, wait for interrupt, deadlines, wakeups and vector ownership are opt-in. 每核运行四个可信任务，最多同时维护 16 组上下文。旧版 Q8 和游戏主机保留原有入口。
- [FoxRT](site/lib/hetero.fox4) handles tickets and interrupts for G7, N75 and DMA. [Relay](reports/os81-queues.csv) serves 12 clients with 60 requests in 34,417 clocks at width three, down from 63,928 at width one with H0 dedicated. [Pulse](reports/os81-pulse.csv) overlaps a 48 KiB backup with computation. 三条独立队列支持并发、回执和故障重试，进度寄存器阻止 GPU 提前读取 NPU 尚未写完的数据。
- [Motion-4](site/motion.fox4) runs a [trained five-stage network](experiments/motion/train.py). Four labels match on 4,589 of 4,608 synthetic clips across four paired scenes. [NumPy](reports/os81-numpy.log) independently checks 6,912,000 values including reversed and frozen inputs. 同一批 144 段视频在四核 CPU 和硬件流水上分别用 205,757 与 12,101 拍，计入装载和读回后为 211,004 与 17,348 拍，2,304 个分数逐项相同。
- [The bilingual lab](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0) includes per-cycle inspection, application editing, a [216-point search](reports/os81-search.csv), raw video I/O, failure injection and standalone boot packages. [The SDK](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-system.zip) rebuilds five examples. 网页导出的启动包可在命令行回放，下载包包含源程序、机器码、输入、输出和事件记录。
- [Four-state pins](reports/os81-pins.log), [native RTL](reports/os81-native.log), [formal properties](reports/os81-proof.log) and [paired mappings](reports/os81-area.csv) cover independent checks. 本版属于数字电路仿真和综合估算，尚无权限隔离、实板时序、功耗或自然视频准确率结论。
- [Duet](reports/os81-duet.csv) pairs video inference with a signed five-tap FIR. At 320 samples and a 2,048-clock quantum the two jobs take 12,191 clocks with three sibling tasks, down from 19,284 sequentially. 同一份程序对比四种任务分配，68 组实验覆盖短时间片下的调度代价和分段边界。

## V8.0.0 · Q8 quad-core CPU and Fox 4 / 四核 CPU 与多线程编译器

- [Q8](guides/q8.md) connects four independently sequenced B32 processors to M76. Two dual-port instruction copies, four private stacks and data RAMs, timers, interprocessor signals, barriers and atomic operations support a shared BFX2 image. 四核可以在同一拍执行四条不同指令，旧 B8 主机及单核 B32 保留原有启动方式。
- [P and E implementations](rtl/bitfox32.v) share an ISA. A P core forwards results, redirects fetch on taken branches and uses a 16-lane INT8 unit. E reuses four lanes. [Eight hardware profiles and 224 trials](reports/q8-design.csv) cover physical sizes and mixed designs. 默认四大核，另可按 LC、BRAM 和 DSP 上限复测最合适的电路与程序。
- [Fox 4](site/fox4.js) adds partitioned loops, dynamic queues, independent sections, collectives, direct vector operations, automatic vectorization and [CLI](tools/fox4.cjs) support. 32³ 矩阵原机器码从 40,161 降到 29,666 拍。用 Fox 4 重新编译同一源码，内核为 4,403 拍。
- [Physical 1P → 4P](reports/q8-scale.csv) with fixed binaries takes 156,883 → 39,235 cycles on 128³ INT8 and 389,448 → 97,797 on 2,000 synthetic digits. Including transfers, speedups are 3.444× and 3.571×. 单张图片按神经元拆分后四核用 301 拍。模型本身的 16 个错例可逐一查看。
- [The bilingual lab](https://liduo111.github.io/Bitfox8/q8.html?v=8.0.0) replays writes and exposes source lines, PC, instructions, waits, resource limits and exported traces. 六个程序、八套 RTL 模型、开发包和离线页面均可独立运行。[验证](guides/verification.md)包括 NumPy、Icarus、Yosys SAT、原生 Verilator、浏览器和解压后回放。
- [Full compute SoC](reports/q8-native.log) verifies 17,664 words, including a 125-cycle overlap of four simultaneous retirements with both G7 and N75 busy. [XC7 estimates](reports/q8-area.csv) separate CPU, shared memory and complete compute hardware. 已提供 Vivado 批处理入口。尚无指定器件的布线、频率、功耗或上板结果。

## V7.6.0 · M76 memory and interconnect / 存储与片上互连

- [M76](guides/m76.md) gives the B32 top eight independently arbitrated read and write banks, multicast reads, same-row exclusion, two cache levels and atomic operations. One B32 and three extra scalar ports share 256 KiB with the accelerators. 保留 B8 默认配置和 V7.5 对照，三个额外接口用请求发生器检验未来多核共享数据的行为。
- [Local transport](reports/m76-transfer.csv) adds a 128-byte tile port, paired DMA submission and a wide 2D copy/fill engine. 128 KiB 单向复制从 8,194 拍降至 1,027 拍。双向各传 128 KiB 用时 1,025 拍。[32 种行距](reports/m76-stride.csv)均有独立记录。
- [External memory](rtl/bf_m76_dma.v) supports simultaneous 512-bit AXI4 reads and writes, outstanding bursts, page splitting and optional asynchronous clocks. [N75 streaming](rtl/bf_m76_flow.v) overlaps loading, computation and readback. 同一共享外存模型下，R16 矩阵任务 3,774 → 2,364 拍，2,000 张推理 7,464 → 3,972 拍。[16 组异步整机测量](reports/m76-async.csv)展示 R32 何时受带宽限制。
- [B32 firmware](site/m76.fox2) boots eight matrix jobs and checks atomic tickets. [A second program](site/fields.fox2) interleaves odd and even RGB888 rows. [G7 schedule search](sim/m76-tune.cjs) separates resident and first-use costs. [实验台](https://liduo111.github.io/Bitfox8/?lab=memory&v=7.6.0)支持逐拍检查、点击图像追踪地址、导出轨迹和[命令行](tools/m76.cjs)回放。
- [The bilingual report](docs/m76.html) compares 16 dual-clock runs and 224 paired NPU tasks. [All 670 lab configurations](reports/m76-sweep.csv) are reproducible and all ten tables are downloadable. [独立 NumPy 校验](sim/numpy-check.py)复算 24 组 M76 任务和两组图像读回结果。
- [Verification](scripts/m76.py) covers four-state simulation, native pin comparison, formal properties with negative controls and browser replay. [XC7 estimates](reports/m76-area.csv) keep R16 at 140 RAMB36 and 880 DSP48, with 22.1% more estimated logic. 本版提供 Vivado 命令行预检，实板时序、DDR 和功耗尚未测量。

## V7.5.0 · N75 neural processor / 专用神经网络处理器

- [N75](guides/n75.md) adds a configurable signed INT8 array to the B32 subsystem. Packed DSP pairs, banked weights, streaming panels and two hidden buffers overlap movement, quantization and arithmetic. B32 或主机可提交单层、融合两层任务，复用权重，接收完成中断。N75 与 G7、双路 DMA、原子操作和 AXI4 通过了[并发测试](reports/n75-check.log)。
- [Yosys SAT checks](reports/n75-proof.log) cover descriptor bounds, control states, DMA and N75 arbitration and the gather protocol. 归纳证明覆盖读数据的完整拼接和任意长度停顿，另有可达性和故意注入错误的反例检查。
- [Exhaustive Verilator checks](reports/nativen75-test.log) cover every signed byte triple with one and eight active K positions. [Icarus](reports/n75-array.log)另测不同乘积、气泡、标签及最长归约。
- [First-run comparisons](reports/n75.csv) use the same B32 inputs and the fastest measured G7 schedule for each test. 128³ 矩阵和 2,000 张图分别用 2,141 和 3,836 个核心周期。加上传输是 8,356 和 18,104。独立 [Verilator 回放](reports/n75-native.log)核对结果与时序。
- [Overlapped AXI4 readback](https://liduo111.github.io/Bitfox8/?lab=npu&tab=io&v=7.5.0) cuts host time to 6,706 and 14,859 clocks on the two large tasks. 主机只读取已完成的输出，依次核对全部写入和读取地址，另保留三种处理器顺序读回的同口径对照。
- [Batch selection](https://liduo111.github.io/Bitfox8/n75-batch.html?lang=en&v=7.5.0) compares [150 sizes](reports/n75-batch.csv) with B32, all four G7 wave counts and four N75 modes. The viewer checks the device latency budget against measured points. 批量曲线可选择权重和读回策略，比较时延、每个 DSP 的吞吐与阵列利用率。
- [Aligned Icarus traces](https://liduo111.github.io/Bitfox8/?lab=npu&tab=waves&v=7.5.0) show 91,748 sampled clocks from 16 runs. 可放大到 32 拍或导出 CSV。默认配置的 11,892 拍另与网页模型逐拍对照。附 [VCD 录波和复现工具](https://github.com/liduo111/Bitfox8/releases/download/v7.5.0/Bitfox8-V7.5-waves.zip)。
- [Four array sizes](reports/n75-scale.csv) and [XC7 estimates](reports/n75-devices.csv) separate throughput, DSP cost and logic cost. 默认 16 行版用 512 个 DSP、8 块 RAMB36。另提供 4、8、32 行版，便于按资源和带宽选型。
- [The interactive lab](https://liduo111.github.io/Bitfox8/?lab=npu&v=7.5.0) links the clock trace to image predictions and matrix results. 可以手写输入、定位错例、编写任务及导出 B32 程序。[离线工具](tools/n75.cjs)支持自动分块和主机展开的 NHWC 卷积。附[张量测试](reports/n75-tensors.log)与[独立解压验证](reports/n75-kit.log)。
- [Race vision](https://liduo111.github.io/Bitfox8/?lab=npu&tab=vision&v=7.5.0) connects the B8 game and V6 rasterizer to eight N75 feature maps. [合并窗口](reports/n75-vision.log)将 128 × 96 卷积从 102,207 拍缩短至 32,997 拍，支持改卷积核、取样和导出。大张量自动选择复用输入或权重，1,281 × 256 → 64 → 158 算上传输从 194,308 拍降至 109,711 拍。

## V7.4.0 · FoxBLAS, FoxNN and full-run profiles / 计算库与全程性能分析

- [FoxBLAS and FoxNN](guides/libraries.md) generate Fox source, G7 kernels and optional B32 hosts for FP32 vectors, batched GEMM, dense layers and two-layer inference. 自定义输入、程序驻留及自动调优支持命令行复现，附[调优候选](reports/library-tuning.csv)和 [B32 时序](reports/library-host.csv)。
- Two row operations, ROA and ROB, preserve input checks while avoiding repeated unpacking. [2,000 张合成图](reports/libraries.csv)的核心周期从 V7.1 的 36,346 降至 30,142。与同版写回再读对照相比，融合省下 384,000 字节共享内存流量。
- The lab links full-run timing, source hotspots, error examples and download formats. [32 次独立 Verilator 回放](reports/libraries-native.log)核对 140,032 个输出字及周期。[综合估算](reports/xc7-libraries.txt)中 G7 的 DSP 和块 RAM 数量保持不变。

## V7.3.0 · Mixed precision / 混合精度

- [Ten instructions](guides/mixed.md) cover two 16-bit storage formats, full conversion and 8×8 outer products with a binary32 accumulator. The next operand read can overlap the last feed clock. 新增两种矩阵程序、输出热图、逐元素误差和矩阵专用计数器。
- [Measured](reports/mixed.csv) 132,653 core clocks for 128³, 140,929 including transfer, 141,451 cold. 仿真覆盖两种格式的全部 16 位输入、舍入边界、1 至 64 的所有 K 长度、末组缺行、超时和跨线程组连续发射。

## V7.2.0 · FP32 / 浮点流水线

- [11 new vector instructions](guides/fp32.md) include a single-rounding FMA. Four tagged pipeline stages feed 16 FP32 lanes. The compiler accepts f32, exact decimal parsing, explicit conversion, comparisons and selection. 保留原有的 66 条整数指令、G7 程序格式与图形通路。
- The [two examples](site/polynomial.fox3) report arithmetic and transfer clocks separately. 五次多项式逐项核对两种舍入路径，核心执行分别为 256 和 336 拍。新增 122,880 个单通道结果和 114,688 个整机输出字的逐位检查。

## V7.1.0 · Fox 3 and Fox Compute / GPU 高级语言

- One Fox source can generate a B32 cartridge and one or more G7 kernels. The compiler lowers expressions, uniform loops, lane predicates and tile operations to register-allocated G7 instructions. 支持多内核切换、驻留程序复用、主机缓冲区和有序队列。
- The [workbench and SDK](guides/fox3.md) run five editable examples. Click instructions to find source lines and inspect 64-lane writebacks. [25 组仿真](reports/fox3-bench.log)比较手写与编译程序，另有 16 组独立 Verilator 验证。矩阵稳态快 3 拍，冷启动慢 285 拍。

The v7.0.0 source tag retained the previous cartridge and compiler benchmark logs. [Corrected reports](guides/verification.md#release-archives) reflect the published V7.0 archives. CI now compares all four packaging logs with fresh runs. v7.0.0 源码包沿用了旧版卡带和编译器测试日志。这里附上 V7.0 的复验记录，四个发布包和 26 个程序内容均未改变。

## [V7.0.0](https://github.com/liduo111/Bitfox8/releases/tag/v7.0.0) · 2026-12-29

[G7 实验台 / Compute lab](https://liduo111.github.io/Bitfox8/?lab=g7&mode=matrix&v=7.0.0) · [指令与接口 / Contract](guides/g7.md) · [24 组计时 / Timings](reports/g7-timings.csv) · [实验包 / Experiment kit](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-compute.zip)

- The B32 build adds [G7](rtl/bf_g7.v), a programmable 64-lane integer GPU with four resident waves, 32 KiB of banked operands, predicates, atomics and 256 signed INT8 products per active dot beat. CPU 配置仍是 B8 或 B32 二选一。原有 PPU、V5 和 V6 图形路径继续保留，G7 与外部请求端共享 P6 和 P7。
- [Six kernels](site/panels.g7) run through the [assembler, image loader](site/g7.js) and [CLI](tools/g7.cjs). The [26th cartridge](site/dispatch.fox2) launches one from Fox 2. 运行时可替换程序，网页支持编辑汇编、逐拍查看 64 路写回、导出结果和重跑 B32。
- The 128³ product takes 15,019 clocks with transfers versus 2,438,005 on B32. A batch of 2,000 digits takes 51,824 versus 9,460,655. 两个任务的同频仿真加速比分别为 162.33×、182.55×，程序装载单列。48,000 个隐藏层值、20,000 个分数和 2,000 个类别逐项一致。模型识别正确 1,984 张。
- [B32-controlled submissions](reports/g7-offload.csv) also measure the cost of loading and reusing G7 programs. 一次装入，换数据连续执行三次。实验包附带四组线程的矩阵和推理驱动源码及 BFX2 文件。
- [Independent execution](reports/nativeg7-test.log) checks all 24 configurations. [Concurrency tests](reports/native32-g7.log) preserve 921,600 graphics pixels and 2,400 audio samples with active compute, DMA and atomic clients. [第八项 CI](.github/workflows/verify.yml)执行 G7 指令、RTL 和原始数据复验。板上频率和功耗尚未测量。

## [V6.9.0](https://github.com/liduo111/Bitfox8/releases/tag/v6.9.0) · 2026-12-29

[SoC 实验台 / Memory scope](https://liduo111.github.io/Bitfox8/?lab=soc&mode=banks&v=6.9.0) · [接口 / Contract](guides/fabric.md) · [Measurements / 计时](generated/fabric.json)

- B32 gains [256 KiB of banked SRAM](rtl/bf_banks.v), a [128-bit AXI4 burst target](rtl/bf_axi128.v), two native sockets and atomic add / swap. 旧控制总线、4 KiB 共享区与原有 DMA 保留。默认配置仍是 B8，两种配置各有一个 CPU 核。
- [Two queued DMA engines](rtl/bf_xdma.v) move 2D tiles with strides, tail masks, completion tags and interrupts. 在 1 KiB 对照中，配置到轮询完成从 1,551 拍降到 93 拍。包含主机输入和读回的往返从 3,093 拍降到 247 拍。
- [Fox 2](site/lib/fabric.fox2) adds shared transfers, tickets, locks and aligned DOT8 reductions up to 128 elements. 新增 [128 × 128 矩阵](site/tiles.fox2)和[批量推理](site/batch.fox2)，共 25 份可装载程序。批量推理需要主机提供输入。
- [Seven CI jobs](.github/workflows/verify.yml) now include [independent matrix execution](reports/nativemem-test.log), [stress traffic](reports/xmem-stress.log) and [five interactive experiments](reports/soc-ui.log). 在图形扫描期间同时运行 DMA 和两个取号端口，核对 [921,600 个像素和 2,400 个音频样本](reports/b32-capture.log)。
- [Resource estimates](reports/xc7-blocks.txt) cover separate modules. 模块综合数字未覆盖整机布线或板上时序。现阶段仍由 B32 执行神经网络和矩阵计算。

## [V6.8.0](https://github.com/liduo111/Bitfox8/releases/tag/v6.8.0) · 2026-12-29

[手写数字 / Sketchpad](https://liduo111.github.io/Bitfox8/?lab=fox2&example=digits&sample=3&v=6.8.0) · [运行库 / Runtime](guides/runtime.md) · [计时 / Measurements](generated/fox2-runtime.json)

- Two [benchmark tables](scripts/benchmarks.py) expose per-update costs and 8,192 timed matrix stores across eight builds. 增加逐次决策与整帧耗时、逐个矩阵元素写入时间，解压后由 Python 独立重算全部驾驶选择和乘积。
- A [31 × 31 comparison](experiments/fox2/layout.cjs) verifies two data layouts on 16 inputs. 基准包中的两份 Fox 源码演示补零对齐如何将这个例子的总周期从 206,729 降至 59,998。
- The [Fox 2 linker](site/fox2-link.js) includes reachable functions from four [libraries](site/lib). Checked buffers, Q15 math, signed INT8 tensor operations and up to eight cooperative tasks share the B32 program image. 新增按需链接、带代际标记的内存管理、定点运算、张量与协作调度，沿用 B32、BFX2 和现有 16 KiB SRAM。
- The [digit reader](site/digits.fox2) accepts freehand input through KEY. All 24 hidden activations and 10 scores match the scalar reference on [2,000 synthetic test images](reports/runtime-digits.log). 模型在这批合成测试图上识别正确 1,984 张。例图 7 的推理从标量 11,600 拍降至 3,608 拍，实测 444 条 DOT8。
- Range checks, loop rotation and shared address calculations help the [dynamic matrix](site/buffers.fox2) finish in [61,032 clocks](reports/runtime-replay.log), including a 43,219-clock kernel. 新增函数级周期统计、[碎片实验](site/heap.fox2)、[三任务滤波](site/signal.fox2)、库内断点、矩阵复测与输入回放。固定矩阵和赛车对照结果保持不变。
- The [23-program pack](https://github.com/liduo111/Bitfox8/blob/v6.8.0/reports/cartridges.log) includes the libraries and a sample KEY stream. CI adds [allocator and arithmetic checks](reports/runtime-stress.log), [214 full SRAM comparisons](reports/runtime-cross.log) and [browser tests](reports/runtime-ui.log). 所有计时均来自仿真。模型准确率只适用于本次合成数据。

## [V6.7.0](https://github.com/liduo111/Bitfox8/releases/tag/v6.7.0) · 2026-12-29

[Fox 2.0](https://liduo111.github.io/Bitfox8/?lab=fox2&v=6.7.0) · [程序与调用约定 / Language and ABI](guides/fox2.md) · [结果 / Measurements](reports/fox2-video.log)

- Fox 2.0 emits B32 assembly, source maps and BFX2. Signed and unsigned types, stack arrays, recursion, a four-argument ABI and guard traps share one backend. Fox 1.0 and BFX1 remain available. 新增 B32 后端、函数调用约定、栈与数组边界检查，保留 8 位编译路径。
- Fast builds use register allocation, load reuse, automatic DOT8, scalar tails, unrolling and four-column blocking. The [racer](site/ridge.fox2) and [matrix](site/matrix.fox2) use ordinary loops. 在相同硬件模型上比较七种实现，快速模式相对手写展开版的决策与矩阵周期分别多 0.79% 和 0.31%，完整 CPU 程序分别多 7.17% 和 0.23%。
- The [offline editor](site/fox2-lab.js) adds source-level stops, lane inspection, matrix CSV and local remeasurement. 增加 [19 份可装载程序](scripts/cartridges.py)和[包含 14 个对照程序的实验包](scripts/benchmarks.py)。
- Separate [Icarus](reports/fox2-cross.log), [BigInt](reports/fox2-stress.log), [browser](reports/fox2-ui.log) and [video](reports/fox2-video.log) checks run in CI. 逐项比较 475 次决策、每路 29,245,440 个像素与 380,800 个音频采样，并覆盖接管、撞车和超时。结果来自仿真。

## [V6.6.0](https://github.com/liduo111/Bitfox8/releases/tag/v6.6.0) · 2026-12-29

[B32 实验台 / Processor lab](https://liduo111.github.io/Bitfox8/?lab=b32&v=6.6.0) · [Architecture / 架构](guides/b32.md) · [Changes / 变更](https://github.com/liduo111/Bitfox8/compare/v6.5.0...v6.6.0)

- [B32](rtl/bitfox32.v) adds a selectable 32-bit, two-stage CPU with 16 registers, signed and unsigned arithmetic, four-lane DOT8, timer and DMA interrupts and eight precise fault codes. 新核提供 67 条指令、16 KiB 私有 SRAM 和 32 位地址。原 8 位游戏机仍是默认配置。
- [BFX2](rtl/b32_program.v) adds two 64 KiB program slots, entry and CRC checks, a 32-bit host window and a [Node CLI](tools/b32.cjs). 支持汇编、反汇编、源码定位、AXI 装载和断点调试。Fox 1.0 继续为 8 位核生成 BFX1。
- [Neural Ridgeline](site/ridge.b32) runs the entire 8 → 16 → 4 network and game on B32. Four implementations agree on all 475 decisions. 同核标量与四路实现每次决策平均消耗 1,490.73 和 550.73 个 CPU 周期。两路各核对 [29,245,440 个像素和 380,800 个引擎声采样](reports/b32-video.log)。
- [The workbench](site/b32-lab.js) adds live counters, editable examples, source breakpoints, cycle and instruction steps, signed register and memory views, trace CSV, keyboard and touch takeover. 新增[第 30 次决策](https://liduo111.github.io/Bitfox8/?lab=b32&decision=30&v=6.6.0)与[单步 DOT8](https://liduo111.github.io/Bitfox8/?lab=b32&break=dot&v=6.6.0)直达入口。
- [Icarus cross-checks](reports/b32-cross.log) cover 10,989 active clocks and 476 race updates. A separate [Verilator build](reports/b32-capture.log) captures three complete scanouts. 新增 B32 CI 作业和 Vivado 批处理选源。资源为 [Yosys 分模块估算](reports/xc7-blocks.txt)，尚未进行布局布线或实板验证。

## [V6.5.0](https://github.com/liduo111/Bitfox8/releases/tag/v6.5.0) · 2026-12-29

- [ISA 6.5](guides/isa65.md) adds 12-bit control flow, 16 hardware return levels, full byte products, carry chains, checked indexing and private loads and stores. 单份程序容量扩至 4,096 个 16 位字。保留经典模式、七页 ROM 和旧卡带参考画面。
- [BFX1](rtl/bf_program.v) uploads through a host-only AXI4-Lite window at 40004000. ABI 00060500. 双槽暂存和提交，校验长度、入口、顺序和 CRC。错误提交保留当前程序，复位恢复内置固件，实物传输待选。
- [Fox 1.0](guides/fox.md) compiles typed source to assembly, a source map and a binary on Node or in the offline workbench. 支持 u8、u16、数组、函数、循环和设备访问。可单步、断点、查看寄存器和 RAM，导入导出程序。
- [Ridgeline](site/ridge.fox) now boots a 214-word Fox image. Over the same 476 updates, classic assembly takes 86,830 CPU clocks, unoptimized Fox 67,494 and optimized Fox 48,829. 新硬件指令和编译优化合计减少 43.8% 的 CPU 周期，计入总线等待，排除装载和绘制。改一行增压参数可把自动驾驶完赛时间从 476 次更新缩短至 426 次。
- [V6.5 playback](reports/fox-video.log) matches every pixel and PCM sample across the classic, built-in and uploaded versions. 修复原时速表溢出。与 v6.1.0 版本对照，只有 16 帧中 3,136 个数字像素变化。[Historical comparison](reports/hud-diff.log)
- The [Vivado command-line preflight](tools/vivado-check/README.md) now selects the current CPU in a checkout. 完整工程使用 V6.5 CPU，独立工具包保留旧核。已检查脚本选源，未进行 Vivado 综合。
- CI adds the [Chrome workbench](sim/fox-ui.py) alongside replay and RTL. 新增算术、汇编、编译器、文件往返、装载失败、满容量和整机启动回归。所有性能结果为仿真计数，未上板。

[Open Fox · 编译赛车](https://liduo111.github.io/Bitfox8/?lab=fox&v=6.5.0) · [Demo · 实录](https://github.com/liduo111/Bitfox8/releases/download/v6.5.0/Bitfox8-V6.5-demo.mp4) · [Compare · 变更](https://github.com/liduo111/Bitfox8/compare/v6.1.0...v6.5.0)

## [V6.1.0](https://github.com/liduo111/Bitfox8/releases/tag/v6.1.0) · 2026-12-28

- [Ridgeline](guides/ridge.md) adds a sixth cartridge. A 239-word program on the Bitfox 8 CPU runs the race and the default pilot. 《云脊竞速》从第九名出发，40 秒内超越八辆车并冲线。支持方向键、触屏、增压和刹车。
- The V6 GPU projects road segments, vehicles and trackside objects from a 501-triangle scene ROM. It handles signed screen coordinates, viewport coverage, depth and a dashboard. 赛车使用 V6 单路输出。海湾与远山来自滚动全景图，三维分层视图可冻结当前帧查看顶点和深度。
- Top-level input grows to six bits. ABI 00060100 adds boost and brake on raw[4] and raw[5]. Board adapters can tie unused pedals low. 新增 24 kHz 单声道引擎、碰撞与超车音效，输出为 audio_pcm 和 audio_valid。尚无实板结果。
- [Optional INT8 driver](guides/compute.md) runs an 8 → 16 → 4 network on the host, with I/O through simulated AXI and shared memory. 关闭固件自动驾驶后，网络通过按键完成比赛。475 次决策在独立 CPU 测试中重放。神经网络运算仍在主机端执行。
- [486 race frames](reports/race-regression.log) match across browser simulation modes, including three full video captures and 2,400 PCM samples checked against Verilator. 原五款游戏程序未改，两条历史图形通路各 20 帧游戏画面[逐像素一致](reports/legacy.log)。菜单新增第六张卡带，设置移至上方。

[Play · 试玩](https://liduo111.github.io/Bitfox8/?game=ridge) · [Tests · 验证](guides/verification.md) · [Compare · 变更](https://github.com/liduo111/Bitfox8/compare/v6.0.0...v6.1.0)

## [V6.0.0](https://github.com/liduo111/Bitfox8/releases/tag/v6.0.0) · 2026-12-28

- An eight-lane GPU runs alongside the original PPU and V5. The same 17 game renders took 168,152 clocks versus 2,175,073 with V5. 三路同帧对比，原色模式下 V6 与 V5 逐像素一致，同频绘制加速约 12.94 倍。
- Four physical RGB stages run up to eight programmable 32-bit instructions. Seven presets, live assembly, pixel traces and atomic AXI uploads. 新增着色器编辑器、寄存器追踪、汇编导出和独立 CPU 装载示例。
- Mesh packets support fixed-point rotation, perspective, flat lighting and per-pixel depth. 本地 OBJ 导入、赤狐和芯片模型、遮挡实验、深度图和帧导出。最多 255 个三角形，越界整面跳过。
- The new 40003000 register window is visible to the host and CPU. Board wrappers must drive v6_select. All three displays defer late frames together. 六页游戏 ROM 和两套历史画面不变。显示、程序和几何路径有独立校验。
- Added optional Xilinx 7-series block estimates. 资源数字来自分模块综合，尚未做 FPGA 整机布局布线或实板测试。

[GPU guide · 图形手册](guides/gpu6.md) · [Tests · 验证](guides/verification.md) · [Compare · 变更](https://github.com/liduo111/Bitfox8/compare/v5.5.0...v6.0.0)

## [V5.5.0](https://github.com/liduo111/Bitfox8/releases/tag/v5.5.0) · 2026-12-28

- Three AXI4-Lite ports arbitrate CPU, DMA and external traffic. Ordered DRAW and SHOW, private control slots, 4 KiB shared SRAM, diagnostics and a local accelerator window. CPU、DMA、扩展主机共用总线，保留独立的取指和显示通路。
- F8–FF are now a pointer and four data lanes. Custom programs using these as RAM need adjustment. 六页原有 ROM 不变。自制固件注意迁移这八个地址的变量。
- Added a browser trace, CSV, isolated DMA and fault experiments, plus a verification-only CPU program. 新增总线分析、搬运与异常演示、裸机自测和 CI 回归。
- Both sets of 40 V5.0 captures and golden.csv are unchanged. 两路共 24,576,000 个像素对照通过。未做实板验证。

[Interface · 接口](guides/bus.md) · [Tests · 测试](reports/bus.log) · [Compare · 变更](https://github.com/liduo111/Bitfox8/compare/v5.0.0...v5.5.0)

## [V5.0.0](https://github.com/liduo111/Bitfox8/releases/tag/v5.0.0) · 2026-12-28

- All five games render the same CPU state through the V4.1 PPU and a command-driven 2D GPU. The original 40 PPU captures are byte-identical.
- Added an eight-entry FIFO, scene-parameter lookup, texture and sprite sampling, rectangles, lines, filled triangles, a working surface and an independent scanout.
- Compare both screens, wipe, isolate either engine or view a heatmap. Step a paused frame with N and inspect the issued commands, clock counts, memory pages and individual video samples.
- The two browser outputs matched 24,576,000 RGB565 reference samples in total. The new [raster test](reports/raster.log) checks an additional 61,440 pixels. This remains an RTL simulation with fixed drawing commands.

保留原 PPU，五款游戏共用一份 CPU 状态，同时运行新增的命令式 2D GPU。新增双屏、滑动、单路和差异热图、暂停单帧、命令跟踪、显存与性能检查。月面双打、天空邮差、极光守卫可以共用背景。两条路径分别与独立整机仿真结果相符。暂未实现可编程着色器，尚未上板。

[GPU design and benchmark · 设计与实测](guides/gpu.md) · [Changes since V4.1 · 完整差异](https://github.com/liduo111/Bitfox8/compare/v4.1.0...v5.0.0)

## [V4.1.0](https://github.com/liduo111/Bitfox8/releases/tag/v4.1.0) · 2026-12-28

- Fly through delivery gates in Sky Courier and track moving drones in Aurora Guard. Both games run on the original 8-bit instruction set, with a shared Verilog graphics pipeline.
- Sunset Run adds hazards and streaks. Lunar Court gains angled shots and a first-to-three match. Light Garden now has five timed frequency challenges.
- Six ROM banks hold a launcher and five games. The new two-row library remembers the last game. A retries after the result and B returns to the library.
- All five games passed win and loss tests. The full-system and browser simulations matched on 40 captures, totaling 12,288,000 RGB565 pixels. FPGA implementation remains untested.

新增《天空邮差》和《极光守卫》。赛车要吃蓝躲红、维持连击，月面球赛先得三分获胜，光轨花园要限时锁定五次频比。程序 ROM 由四页扩到六页，菜单改为两排。结算后按 A 重玩，按 B 回到刚才的卡带。新增五款游戏胜负回归，整机与浏览器逐像素核对 40 幅画面，均一致。尚未上板。

[Changes since V4.0 · 完整差异](https://github.com/liduo111/Bitfox8/compare/v4.0.0...v4.1.0)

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
