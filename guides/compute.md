# From a racing policy to a compute unit · 从赛车到计算单元

[V7.0 · G7 general compute / 通用计算](g7.md) runs a programmable integer GPU beside the independent V6 rasterizer. The [comparison](../reports/g7-bench.log) uses the 128³ matrix and the 64 → 24 → 10 digit model. This page documents the earlier host-side 8 → 16 → 4 racing policy. The [B32 racing program](b32.md) still runs its neural controller on the CPU.

V6.8 · [Fox libraries](runtime.md) add INT8 tensor operations, dynamic storage and cooperative tasks to B32. [Dynamic matrix](../reports/runtime-replay.log) uses 43,219 CPU clocks in the timed kernel and 61,032 from entry to halt. [Digits](../reports/runtime-digits.log) streams 2,000 held-out synthetic images through the same CPU. 这些是 CPU 上的基线。独立加速器还要另外核算传输、队列、同步和回读的开销。

V6.7 · [Fox 2.0](fox2.md) compiles the full neural racer and a 32 × 32 matrix product for B32. [Seven builds](../reports/fox2-video.log) exercise both workloads. 原始的主机端实验保留作参考，编译版由 B32 完成全部推理。

**V6.6 update / 新进展**　The [B32 racer](https://liduo111.github.io/Bitfox8/?lab=b32&v=7.0.0) now runs this entire trained network on the simulated CPU. The [four-way comparison](b32.md) checks 475 decisions from each path. A signed four-lane DOT8 instruction reduces the B32 average from 1,490.73 to 550.73 clocks. 开启主机端 AI 的入口仍用于复现早期实验。下文的八路设备和运行时是独立候选方案，当前已实现的是 B32 CPU 内部的四路乘加。

[AI 试驾 / Drive with the model](https://liduo111.github.io/Bitfox8/?game=ridge&drive=int8) · [Train](../experiments/driver/train.py) · [Weights](../experiments/driver/driver.json) · [Host runtime](../site/driver.js) · [Replay](../experiments/driver/check.cjs) · [Results](../reports/inference.log)

![Live features, hidden activations and INT32 scores in the host experiment](../docs/images/race-ai.png)

## 结论与边界

**保留图形 GPU。先做独立的八路有符号计算实验，再根据工作负载决定是否共享硬件。** 现有 V6 擅长按相邻像素处理颜色。神经网络需要跨输入维度归约、宽位累加、读写权重和中间结果。两者都用乘法器，数据流和数值要求却不同。独立原型让图形回归始终有一个稳定的对照，也能量化多一条数据通路的面积代价。

V6.1 已经有可运行的测试对象。进「AI 试驾」后，系统通过菜单关闭固件的自动驾驶。网络像手柄一样给出方向和增压。输入来自模拟器读取的 8 个车况值，模型和数据由主机经 Bitfox 的 AXI4-Lite 口传送。**当前乘加由电脑上的 JavaScript 计算**。硬件负责共享内存访问，Bitfox CPU 继续运行整场比赛，GPU 继续渲染。手动接管后网络停止发按键，回菜单会恢复原设置。

这是学习一条合成车道规则的游戏实验。它没有摄像头、视觉感知、真实车辆数据或现实驾驶用途。模型的表现只针对这个固定场景。直接在 CPU 上使用原有规则已经可以获胜。选择这张网络，是因为它容易逐层核对。

## A small executable contract

The reference is a fully connected **8 → 16 → 4** network, trained with synthetic lane selections and boost requests. [Training](../experiments/driver/train.py) uses integer forward passes and straight-through gradients for rounding. Its target chooses a position 36 game units to the left or right of center, coasts within three units and requests boost at a gap-progress value of 130 or higher. The game applies fuel and damage rules. The controller reads telemetry, never a future frame.

| Stage | Numeric rule |
|---|---|
| Input | Signed bytes. In order, twice the player and rival offsets from 128, gap minus 128, eight times steering offset, six times speed offset from 6, signed bend offset shifted right by two, twice the charge offset from 24 and twice the hit timer. |
| First matrix | 16 rows × 8 signed INT8 weights. Each row starts at its signed INT32 bias, adds all eight products, then clamps (sum + 32) shifted right by six to [0, 127]. |
| Output | 4 rows × 16 signed INT8 weights, with four INT32 biases. Retain the signed scores without narrowing. |
| Decision | Choose the largest of left, coast and right, keeping the first on ties. Request boost independently if score 4 is positive. |

The [NumPy vectors](../experiments/driver/vectors.json) include intermediate hidden values and final scores. The first game update sets up the scene. The next 475 decisions perform 91,200 integer multiply-accumulates. In the measured rollout the controller reached first place on update 440, finished on update 476 and retained all three hit points. [The four-state CPU test](../sim/ridge.sv) replays the 475 predicted pad levels independently. The high six bits of each [record](../experiments/driver/driver.mem) contain the level. The low 26 bits check HP, passes, speed, player position and gap after the update. Playback never writes those reference values into game memory.

### 同一场比赛的两条走线

[双路录像](https://github.com/liduo111/Bitfox8/releases/download/v6.1.0/Bitfox8-V6.1-duel.mp4) 中，左边按第 6 页程序的规则转向，右边关闭 AUTO，由主机端网络选择按键。每边各自有一份从复位开始运行的完整仿真。橙色与青色的位置曲线来自 RAM[02] 减去 128。左右声道分别取自两边的音效电路。图表和帧外标签由录制工具合成。

[对齐 476 次更新](../reports/duel.log) 后，两边的车速、里程、名次和耐久始终相同，横向位置有 275 次不同。第 204 次更新（6.8 秒）首次相差 8 个游戏单位。这是两种控制规则在固定赛道上的比较。把网络移到硬件时，应当逐层核对主机端网络的分数和按键，不能仅凭同样获得第一名就判断运算正确。

The [paired replay](../sim/ridge-duel.cjs) boots two independent instances. Equal finish times conceal 275 different lateral positions. Compare any future accelerator with the reference network's hidden values, scores and controller levels. A race win alone can miss arithmetic errors.

### What the bus actually did

The test borrows the beginning of the existing 4 KiB scratchpad on a single idle host port. Offsets below are relative to 0x10000000. This is an experiment's layout, with no new device registers or reserved system addresses.

| Bytes | Contents | Measured host transfer |
|---|---|---|
| 0–191 | Row-major W1 followed by W2 | Together with biases, 68 writes cost 204 clocks once. Test readback adds 204 clocks. |
| 192–271 | 16 + 4 little-endian signed 32-bit biases | Included above |
| 272–279 | Eight input features | Two writes cost 6 clocks per decision |
| 280–295 | Four signed 32-bit output scores | Four reads cost 12 clocks per decision |

The software reference additionally reads the input and writes the results through HOST in **18 more clocks**. It caches the weights after readback. These costs exclude observing game RAM, computing on the PC, moving weights within a future accelerator, synchronization and contention. They cannot predict device latency. A hypothetical unit sustaining eight MACs per clock needs at least 24 productive clocks for the 192 MACs, before reductions, loads, biases and control.

### 为什么现有 MAD 不能直接当神经网络乘加

[可复现实验](../sim/dot-check.cjs) 用像素汇编器发出一次 MOV 和四次 MAD，再从实际编译的 [bf_fragment](../rtl/bf_fragment.v) 读取每条指令后的 B 寄存器。颜色每通道按无符号数计算。乘积先除以 255 取最近整数，随后累加并饱和到 255。

| 每个通道做四次相同乘法 | 宽整数和 | V6 像素寄存器 B |
|---|---:|---|
| 8 × 8 | 256 | 0 → 0 → 0 → 0 |
| 255 × 255，演示无符号颜色饱和 | 260,100 | 255 → 255 → 255 → 255 |

两个例子分别暴露了精度损失和累加溢出。结论限于直接复用这条指令。其他编码或多步模拟可以单独研究。保留颜色语义能让既有着色程序和性能基线继续工作。

## What to build next · 后续设计提案

V6.5 adds a [typed CPU compiler](fox.md) and [writable program slots](isa65.md). The table below records the original accelerator proposals. V7 implements a separate 64-lane machine, shared memory and [Fox dispatch calls](../site/lib/fabric.fox2). A high-level G7 compiler, NPU and CUDA compatibility remain outside this release.

| 顺序 | 设计目标 | 第一项验收 |
|---|---|---|
| 1. 固定算子 | 独立 INT8 × INT8 → INT32 点积、带偏置的矩阵向量乘、移位舍入和 ReLU。先用八条通道，显式定义负数、饱和和尾部屏蔽 | 16 组样例逐层相符，再测随机矩阵、极值、非八倍长度和中途复位 |
| 2. 内存与调度 | AXI4-Lite 保留控制功能。在已有设备窗口尝试命令队列、完成标记和故障状态。数据通道需另接共享存储端口或扩展 DMA，现有设备从接口不能主动访存 | 记录上传、搬运、计算、等待和读回各自的时钟。和显示同时运行时验证无撕裂、无饥饿、无越界 |
| 3. 运行时 | 在电脑上先做 Python 调用层和可替换的软件、RTL 两种后端，再提供 8 位 CPU 的轻量驱动 | 同一份调用能换后端。475 个输出决策与每步状态逐一相符 |
| 4. 可编程化 | 先支持向量加、点积、矩阵向量乘，再看卷积或归约是否需要可编程寻址、寄存器文件和分支 | 同一份计算程序在参考解释器与硬件上逐元素一致，再比较吞吐、资源与显示截止时间 |
| 5. 选择硬件形态 | 对照独立计算单元、共享乘法器和固定矩阵阵列。若主要耗时在搬运，先改进分块与局部复用 | 用同一批工作负载和板级时序报告做决定，含赛车、较大矩阵和卷积 |

**First compiler target.** [Fox](../site/fox.js) emits CPU assembly and loads code over the existing bus. The extended PC covers 4,096 words. Static frames, explicit I/O and 16 return levels keep the cost visible. The 214-word racing program uses 24 RAM bytes. The [dot product](../site/dot.fox) gives 1,756 in 166 retired instructions. Eight unsigned products in this example fit a 16-bit sum. Eight maximal products need 19 bits. The signed INT8 host network still needs different sign, accumulator width and rounding rules. See the [test results](../reports/fox-check.log).

**编译目标。** Fox 2 编译 B32 程序。[G7 汇编器](../tools/g7.cjs)已经支持可装载的 BFG7 机器码。后续可将向量表达式映射到 G7，记录每次寄存器分配、访存和同步带来的开销，与手写内核逐项对照。现有 sim/emit.py 编译的是电路仿真模型。

**How much of a CUDA-like platform?** The useful starting point is the sequence of host buffer management, kernel dispatch and completion described in the [CUDA programming model](https://docs.nvidia.com/cuda/archive/13.3.0/cuda-programming-guide/01-introduction/programming-model.html). Bitfox can start with a short list of operations, static scratchpad allocation and one queue. A toolchain for arbitrary device functions and thread blocks would require a much larger hardware contract. No NVIDIA binaries or drivers are involved.

~~~python
# Proposed interface only. There is no Bitfox Python device API in V6.5.
weights = device.upload(model)
features = device.upload(frame)
scores = device.alloc(shape=(4,), dtype="int32")
event = device.dispatch("driver_i8", weights, features, scores)
event.wait()
decision = device.read(scores)
~~~

**先做能提交、等待和读取结果的最小运行时。** 等两种以上真实工作负载都需要通用内核，再设计线程模型、编译后端和更大的算子库。这样可以把“接口是否好用”和“硬件是否值得做”分别验证。

## Run the experiment · 复现

~~~sh
node sim/dot-check.cjs
node experiments/driver/check.cjs --race
python experiments/driver/train.py
~~~

The first two commands use the included WebAssembly and require Node.js. The optional last command uses NumPy (reference run 2.1.3), trains on generated examples and writes candidate driver.json and vectors.json to generated/. It leaves the reference model untouched. The reference seed is 610, the synthetic holdout uses 611. Use the checked-in parameter bytes for repeatable hardware tests. Retraining across numerical libraries may produce different bytes.

[Race hardware](ridge.md) · [Interconnect](bus.md) · [Tests](verification.md) · [Roadmap](../ROADMAP.md)
