<div align="center">

# BITFOX 8  ·  赤狐 8

**给芯片四帧画面。它能看出一个圆环在往哪儿移动、变大还是变小吗？**

赤狐 8 是一台从 Verilog 电路、指令集、编译器一直做到操作系统内核的实验计算机。你可以打开浏览器，看四核 CPU、可编程 GPU 和神经网络处理器协作推理，逐拍检查任意一条指令，也可以回到最初的 8 位主机，玩一局 3D 赛车。

[**打开异构计算实验台**](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&task=motion) · [**English**](README.md) · [80 秒双语演示](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-tour.mp4) · [离线实验台](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-system.html) · [FoxOS SDK](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-system.zip) · [完整主机](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1.html) · [全部下载](https://github.com/liduo111/Bitfox8/releases/tag/v8.1.0)

[![Verify](https://github.com/liduo111/Bitfox8/actions/workflows/verify.yml/badge.svg)](https://github.com/liduo111/Bitfox8/actions/workflows/verify.yml)
[![V8.1](https://img.shields.io/badge/V8.1-RTL_simulation-17735b)](https://github.com/liduo111/Bitfox8/releases/tag/v8.1.0)

[跳到第 4,166 拍](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&task=motion&tab=trace&tick=4166) · [16 个任务](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&task=tasks) · [超时重试](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&task=relay&recover=1) · [比较调度策略](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&tab=bench) · [四核矩阵](https://liduo111.github.io/Bitfox8/q8.html?task=matrix&v=8.1.0) · [玩游戏](https://liduo111.github.io/Bitfox8/?v=8.1.0)

</div>

## V8.1 · 四帧视频怎样穿过六个计算单元？

[运行 Motion-4](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&task=motion)。第一段视频里，圆环向右上方移动，同时逐渐放大。点四张小图来回看，再点「六单元同拍」和「逐拍查看」。你能在同一个时钟沿看到四个 CPU 核分别发出点积指令，同时 GPU 和 NPU 都在进行乘加。把鼠标移到时间轴上，逐拍查看程序计数器、内核切换、中断和共享内存的可读范围。

[![Motion-4 对第一段视频的四项预测，以及 144 段视频在四个 CPU 核、G7、N75 和 DMA 上的执行时间轴](docs/images/os81-motion.png)](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&task=motion)

### 从单张图片到运动识别

旧的数字识别只需读一张图。新任务要同时判断**形状、水平运动、垂直运动、尺度变化**。把每段街景的第一帧连续播放四次，四项全对的片段从 1,152 个降到 59 个。点「看雨幕错例」还能找出模型在哪段视频上判断错了，并对照所有 16 个原始分数。

- [训练程序](experiments/motion/train.py)用 41,472 段合成视频训练五层 INT8 网络。独立测试采用 1,152 条运动轨迹，每条分别渲染为清晰、街景、雨幕和遮挡四个场景。正常顺序下，**4,589 / 4,608 段四项全对**。[倒放与重复首帧对照](reports/motion-accuracy.csv)保留各项结果。自然视频上的表现尚未评估。
- [独立 NumPy 验证](reports/os81-numpy.log)覆盖 13,824 次推理，逐项比对 6,912,000 个中间值和输出。即使模型认错了图案，电路也应精确算出同样的分数。标签留在主机端。
- 打开「更多设置」导出像素，修改后再读入。每段恰好 1,024 字节，包含四张 16 × 16 单通道图，像素范围 0–127。自定义输入没有标签，界面只检查算术一致性。

### 怎样减少等待？

[N75](site/motion.fox4) 对每一帧提取特征。[G7](site/temporal.g7) 把四帧的特征按时间重排，计算两层时序网络。四个 Q8 核领取已就绪的视频段，计算最后的四组输出。GPU 可以预先读取权重，遇到尚未写完的特征时，[硬件进度寄存器](rtl/bf_rt81.v)会暂缓这次读取。等 G7 写回结果，再通知 CPU。整批计算只需启动一次 NPU 和一次 GPU。

[同一份 4,124 字的 BFX2 程序](site/motion.fox4)在相同的四核电路上处理 144 段街景，共 10,985,472 次有效乘加。所有方式算出的 **2,304 个有符号分数完全相同**。表中单位为仿真时钟周期，冷启动包含上传程序与数据、启动、执行、排空和读回。

| [调度策略](reports/os81-bench.csv) | 每批段数 / GPU 波数 | 执行 | 冷启动总计 |
| --- | ---: | ---: | ---: |
| 只开一个 CPU 核 | — | 810,727 | 815,974 |
| 只用四核 CPU | — | 205,757 | 211,004 |
| 异构串行 | 16 / 2 | 39,629 | 44,876 |
| 软件流水 | 16 / 2 | 19,295 | 24,542 |
| 异构串行，各自调优 | 144 / 3 | 24,128 | 29,375 |
| 软件流水，各自调优 | 40 / 3 | 16,707 | 21,954 |
| **硬件流水** | **16 / 2** | **12,101** | **17,348** |

先在开发集上[搜索 216 种配置](reports/os81-search.csv)，再用保留的测试输入复测。硬件流水相对四核 CPU 的执行加速为 **17.00 倍**，冷启动总加速为 **12.16 倍**。相对调优后的软件流水，执行加速为 **1.38 倍**。GPU 和 NPU 同时忙了 9,159 拍，其中 3,072 拍双方同时发出乘加，21 拍六个计算单元都发出了运算。[逐拍看证据](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&tab=trace&tick=4166)。

### FoxOS 和 FoxRT 怎样分配资源？

[FoxOS 内核](site/foxos.b32)与可信程序一起编译装载。每核可运行四个任务，合计 16 个。[看抢占和唤醒](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&task=tasks)时可改变时间片，检查整数寄存器、独立栈、睡眠、超时、跨核通知和中断返回。每个核的任务 0 独占该核向量状态，其余任务运行标量代码。当前系统采用共享地址空间，尚无进程隔离、文件系统或 Linux 兼容层。

[FoxRT](site/lib/hetero.fox4) 允许程序提交异步任务，凭完成序号等结果。多个客户端可以共用[三条请求队列](site/lib/queues.fox4)。在 [Relay](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&task=relay) 中，12 个客户端共发出 60 个请求。固定 H0 负责调度，把同时在途的请求数从 1 提到 3，执行由 **63,928 拍降到 34,417 拍**。点任一色块看排队和设备处理时间，或[让一次 NPU 请求超时后重试](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&task=relay&recover=1)。另一个例子 [Pulse](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&task=pulse) 在处理传感器数据的同时用 DMA 备份 48 KiB 输入。

[![Relay 显示三个设备的请求、回执和四核调度时间轴](docs/images/os81-relay.png)](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&task=relay)

用 Node.js 22 或 24 在仓库或解压后的 SDK 里运行下列命令。第一条命令需要新的输出目录。

~~~sh
node tools/foxos.cjs demo motion --dir run01
node tools/foxos.cjs replay run01
node tools/foxos.cjs demo relay --placement split --width 3 --rounds 5 --retry
python scripts/os81.py
~~~

[编写第一个系统任务](guides/foxos.md) · [编辑源码](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&task=tasks&tab=code) · [独立 RTL 复核](reports/os81-native.log) · [形式验证](reports/os81-proof.log) · [综合估算](reports/os81-area.csv) · [离线四核实验台](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-quad.html) · [Fox 4 SDK](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-quad.zip)

同一版 RTL 的 XC7 综合估算显示，系统扩展让四核簇的逻辑单元增加约 3.26%，含异步外存桥的完整计算系统增加约 0.30%，DSP 与块 RAM 数量不变。浏览器使用片上共享内存。实板频率、能耗和外部 DRAM 性能仍待测量。

### 推理过程中再来一项工作怎么办？

[Duet](https://liduo111.github.io/Bitfox8/os81.html?task=duet&v=8.1.0) 让 144 段视频和一组独立的 320 点传感器滤波任务同时到达。用[同一份 4,375 字的程序](site/duet.fox4)比较四种安排。时间片为 2,048 拍时，把滤波分摊给 H1 到 H3 的第二个任务槽，视频完成时间只从第 12,076 拍移到第 12,096 拍。两项工作合计从 19,284 拍降到 12,191 拍，**提前 7,093 拍完成**。拖动波形查看每个采样点归哪个核，点击完成时间查看那一拍的指令。

[![三条传感器任务和视频推理共享四核，上图展示原始信号、滤波结果和各项工作的时间区间](docs/images/os81-duet.png)](https://liduo111.github.io/Bitfox8/os81.html?task=duet&v=8.1.0)

[把时间片缩短到 64 拍](https://liduo111.github.io/Bitfox8/os81.html?task=duet&duetSlice=64&v=8.1.0)再试一次，策略排名会翻转。此时分摊给三个核需要 17,673 拍，给滤波单留一个核只要 12,927 拍。[完整的 68 组对照](reports/os81-duet.csv)逐项检查了视频结果和所有滤波输出。

## V8.0 · 四颗 CPU 怎样一起执行一份程序？

[启动矩阵实验](https://liduo111.github.io/Bitfox8/q8.html?task=matrix&v=8.1.0)，把核数从 **1** 改成 **4**，再按「回放」。同一份机器码计算两个 128 × 128 矩阵的乘积。单核要写满整张图，四核各自负责一个 64 × 64 象限。颜色取自内存端口记录的写入核号。选中一个格子，可以检查它的结果、写入者和写入拍数。

[![四核执行同一份 Fox 4 矩阵程序，四种颜色标出 16,384 个结果各自由哪一颗核写回](docs/images/q8-matrix.png)](https://liduo111.github.io/Bitfox8/q8.html?task=matrix&mode=owners&v=8.1.0)

**四核能同时做不同的事吗？** 在[四路信号的逐拍追踪](https://liduo111.github.io/Bitfox8/q8.html?task=signal&view=trace&v=8.1.0)中点「找不同 PC」。同一条白线穿过四个核，各自可以在做平滑、估算斜率、计算包络和检测触发。每一列来自同一个时钟沿前的电路信号。[这个程序](site/signal.fox4)用 Fox 4 的 `parallel sections` 把四个函数分给四颗能独立取指的 B32。每核都有寄存器、16 KiB 私有数据 RAM、栈、定时器、中断和向量单元，通过 M76 共享 256 KiB 数据。

[![四核第 66 拍的指令、程序地址、Fox 行号与共享内存请求](docs/images/q8-signal.png)](https://liduo111.github.io/Bitfox8/q8.html?task=signal&view=trace&v=8.1.0)

### 单核升级和四核加速分别有多大？

先换硬件。保留旧版 32³ 小矩阵的 **123 个机器指令字**，B32 原核用 40,161 拍，Q8 单大核用 29,666 拍，快 **1.35 倍**。再让 Fox 4 重新编译[同一份源程序](site/matrix.fox2)，自动利用向量点积和分块复用，默认用 361 个字、4,403 拍。[单核对照表](reports/q8-compiler.csv)区分计算内核与完整程序。

下面改用之前测试 G7 和 N75 的大矩阵、数字识别网络，外加两种标量任务。每行固定输入和机器码，单核、双核、三核、四核分别单独生成电路。四核硬件上逐个开启 1 到 4 颗核的对照也得到相同结果。[全部测量](reports/q8-bench.csv)与[物理核数对照](reports/q8-scale.csv)可下载复查。

| 任务 | 1 核 | 2 核 | 3 核 | 4 核 | 执行加速 | 含装载与读回 |
|---|---:|---:|---:|---:|---:|---:|
| [128³ INT8 矩阵](site/panels.fox4) | 156,883 | 78,451 | 55,329 | **39,235** | **3.999×** | 3.444× |
| [2,000 张合成数字](https://liduo111.github.io/Bitfox8/q8.html?task=digits&v=8.1.0) | 389,448 | 194,968 | 130,238 | **97,797** | **3.982×** | 3.571× |
| [Q12 分形渲染](https://liduo111.github.io/Bitfox8/q8.html?task=fractal&mode=owners&v=8.1.0) | 2,022,383 | 1,011,567 | 674,479 | **505,736** | 3.999× | 3.977× |
| [四路信号处理](site/signal.fox4) | 68,669 | 35,151 | 35,617 | **20,768** | 3.306× | 3.065× |

矩阵四核平均每拍完成 **53.45 次有效乘加**，达到 64 路峰值的 83.5%。信号处理的三核反而比双核慢，因为四个任务长短不一。分形渲染则让先完成的核用原子计数器继续领取 16 个像素，避免某个核独自算完最难的一整片区域。

**只有一张图时呢？** [按图片分工](https://liduo111.github.io/Bitfox8/q8.html?task=digits&count=1&v=8.1.0)时三颗核没分到任务，四核和单核都要 561 拍。切到[按神经元分工](https://liduo111.github.io/Bitfox8/q8.html?task=latency&mode=owners&v=8.1.0)后，四核用 301 拍，回放能看到 24 个隐藏激活和 10 个输出分数依次写入。整批识别中，48,000 个激活值、20,000 个分数和 2,000 个预测都符合 NumPy 参考值。模型本身认对 1,984 张，点「下一张错例」可以检查另外 16 张。

### 四大核还是大小核？

[打开架构对比](https://liduo111.github.io/Bitfox8/q8.html?view=results&v=8.1.0)输入 DSP 上限。8 种真实电路各跑 28 种程序配置，共 [224 组测量](reports/q8-design.csv)。大核有 16 路 INT8 乘法，小核用 4 路分时完成相同指令。矩阵任务的三个预算点如下。

| CPU 集群 DSP 上限 | 最快实测组合 | 调优后执行拍数 | 估算 LC | BRAM36 |
|---:|---|---:|---:|---:|
| 40 | 2 大核 | 77,947 | 6,546 | 32 |
| 56 | 2 大核 + 2 小核 | 62,288 | 12,080 | 64 |
| 80 | **4 大核** | **38,983** | 12,894 | 64 |

默认四大核在三个调优任务上都最快。默认矩阵程序取 1,726 字的紧凑版本，含传输共用 48,136 拍。最快执行版只省 252 拍，却要加载 9,902 个指令字，完整用时上升到 56,060 拍。[资源估算](reports/q8-area.csv)按模块分列。加上 M76、G7、N75 和 DMA 后整机约为 177,427 LC、168 块 BRAM36 和 952 个 DSP。仍需在选定器件上验证时序与功耗。

### 亲自改一段 Fox 4

[在线编辑](https://liduo111.github.io/Bitfox8/q8.html?task=custom&view=code&v=8.1.0)或解压[开发包](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-quad.zip)，使用 Node.js 22 或 24。Fox 4 的裸机线程组支持循环分片、动态领任务、独立函数并行、屏障、核间通知和原子加。四颗核共享一份可装载的 BFX2 程序，各自沿独立的控制流执行。当前没有操作系统、虚拟内存或进程隔离。原来的 B8 主机和单核 B32 实验仍可独立运行。

```sh
node tools/fox4.cjs demo matrix --cores 1
node tools/fox4.cjs demo matrix --cores 4 --profile
node tools/fox4.cjs demo matrix --max-dsp 56
node tools/fox4.cjs demo digits --count 1
node tools/fox4.cjs run site/team.fox4 --fixture team --trace trace.json
```

[双语设计与复现手册](guides/q8.md) · [处理器集群](rtl/bf_q8_cluster.v) · [Fox 4 编译器](site/fox4.js) · [形式验证](reports/q8-proof.log) · [整机并发回放](reports/q8-native.log) · [从主机进入 Q8](https://liduo111.github.io/Bitfox8/?lab=quad&v=8.1.0)

## V7.6 · 三颗处理器如何共用一块内存？

[先看一张图](https://liduo111.github.io/Bitfox8/?lab=memory&tab=boot&program=fields&v=8.1.0)。左边把所有偶数行放在前面，奇数行放在后面。B32 启动 [Fox 2 固件](site/fields.fox2)，用五份 DMA 描述符把两组扫描行交错排好。每行 RGB 数据恰好 477 字节，多写一个字节就可能破坏行尾的填充区。点一下图中任意一行，可以追踪它的源地址和目的地址。右图显示的是仿真外存中实际读回的字节。默认设置下，**3,044 拍**完成，**15,264 个像素**逐一匹配。

[![左侧分场输入，右侧为 DMA 合帧后读回的图像，亮线标出同一行的两个地址](docs/images/m76-fields.png)](https://liduo111.github.io/Bitfox8/?lab=memory&tab=boot&program=fields&v=8.1.0)

[打开整机并发](https://liduo111.github.io/Bitfox8/?lab=memory&tab=joint&v=8.1.0)。在 **9,306 拍**中，B32、G7、N75 和五路 DMA 有 **607 拍**同时忙碌。M76 把原有的 256 KiB 共享内存分成八个区，每个区的读写分别仲裁。在[时间轴](docs/images/m76-joint.png)上点「看峰值」，可以逐一检查同一拍里获准的八次读和八次写。运行结束后校验整块共享内存。

| 实验 | 对照组 | M76 | 吞吐提升 |
|---|---:|---:|---:|
| [复制 128 KiB](reports/m76-transfer.csv)，只计搬运引擎 | 8,194 拍 | **1,027 拍** | 7.98 倍 |
| [两路 DMA，行距 64 字节](reports/m76-stride.csv)，原互连与 M76 双路提交 | 519 拍 | **138 拍** | 3.76 倍 |
| [128³ INT8 矩阵乘法](reports/m76-workloads.csv)，R16 串行传输与流水传输 | 3,774 拍 | **2,364 拍** | 1.60 倍 |
| [2,000 张数字图推理](reports/m76-workloads.csv)，同一组 R16 对照 | 7,464 拍 | **3,972 拍** | 1.88 倍 |

后两行使用同一个外存模型，读写共享每拍 64 字节，延迟 24 拍。从配置完成后搬入输入开始计时，到结果全部写回为止。[片上双向测试](https://liduo111.github.io/Bitfox8/?lab=memory&tab=copy&path=tile&v=8.1.0)用 1,025 拍同时读、写各 128 KiB，合计 **255.75 字节/拍**。整机混合任务平均每拍获准读写 44.50 字节。[切换 G7 的三种程序](https://liduo111.github.io/Bitfox8/?lab=memory&tab=gpu&v=8.1.0)还能看到，只换互连、保留原矩阵程序时，GPU 核心反而多花了 14 拍。

[点选外存延迟与暂停概率](https://liduo111.github.io/Bitfox8/m76.html?v=8.1.0#heat)。在这次固定种子的 224 对 NPU 实验里，流水方案全部更快，吞吐提升为 1.26 到 2.45 倍。每一格都可以跳到电路实验台复测。[670 组原始数据](reports/m76-sweep.csv)覆盖八个实时实验的全部可选组合。

**NPU 阵列翻倍一定更快吗？** [切换外存时钟](https://liduo111.github.io/Bitfox8/?lab=memory&tab=bench&v=8.1.0)。在连续执行八个任务的固件测试里，共享外存接口最快时 R32 胜出，最慢时 R16 反而早 **153 拍**完成。[XC7 综合估算](reports/m76-area.csv)显示，R16 子系统需要 167,869 个逻辑单元，比兼容配置增加 22.1%，仍使用 140 块 RAMB36 和 880 个 DSP48。V7.6 的存储实验保留一颗 B32 作为对照，另有[三个预留核接口](https://liduo111.github.io/Bitfox8/?lab=memory&tab=cache&v=8.1.0)用仿真请求验证缓存失效和原子操作。实板时序、真实外存带宽及功耗仍待测量。

[设计与复现](guides/m76.md) · [Verilog 源码](rtl/bf_m76_grid.v) · [下载独立实验包](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-memory.zip) · [独立引脚复核](reports/m76-native.log) · [NumPy 独立校验包](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-numpy.zip) · [形式验证](reports/m76-proof.log)

```sh
node tools/m76.cjs boot --program fields
node tools/m76.cjs flow --task 2000 --rows 32 --duplex true
```

下方 N75 实验台保留 V7.5 的访存路径，便于复现当时的三颗处理器对照。

## V7.5 · 同一个神经网络，交给谁跑最合适？

[手写一个数字](https://liduo111.github.io/Bitfox8/?lab=npu&task=draw&v=8.1.0)，或者直接[打开 2,000 张图的推理实验](https://liduo111.github.io/Bitfox8/?lab=npu&v=8.1.0)。点「错例」查看 24 个隐藏层激活值、10 个原始分数，以及处理这一批图片时阵列在做什么。三颗处理器连认错的 16 张图都一样。大任务默认实跑 G7 和 N75，B32 先展示回归记录，点「重测 B32」可完整执行。小任务会直接运行三颗处理器。

[![N75 实验台展示同一批图像在 CPU、GPU、NPU 上的运行结果及逐周期发射记录](docs/images/n75-digits.png)](https://liduo111.github.io/Bitfox8/?lab=npu&v=8.1.0)

| INT8 任务，首次运行 | B32 CPU | G7 GPU | N75 R16 | 相对 G7 加速 | 相对 B32 加速 |
|---|---:|---:|---:|---:|---:|
| [128 × 128 × 128 矩阵乘法](https://liduo111.github.io/Bitfox8/?lab=npu&task=matrix&v=8.1.0)，核心周期 | 2,431,761 | 8,799 | **2,141** | **4.11 倍** | 1,135.81 倍 |
| 矩阵乘法，含传输 | 2,438,005 | 15,016 | **8,356** | **1.80 倍** | 291.77 倍 |
| 2,000 张图，64 → 24 → 10，核心周期 | 9,444,390 | 30,142 | **3,836** | **7.86 倍** | 2,462.04 倍 |
| 2,000 张图，含传输 | 9,460,655 | 44,411 | **18,104** | **2.45 倍** | 522.57 倍 |

单位均为仿真时钟周期。核心时间已包含内部访存和首次装载权重。含传输还计入 AXI 上传、启动、等待及读回。[完整数据](reports/n75.csv)另列冷启动和权重驻留结果。G7 对每项任务使用实测最快的并发配置。逐项核对了 16,384 个矩阵结果、48,000 个隐藏值、20,000 个分数和 2,000 个分类编号，三者完全一致。模型答对 **1,984 / 2,000** 张合成图。

[按时延预算选批量](https://liduo111.github.io/Bitfox8/n75-batch.html?v=8.1.0)。从 [150 个实测批量](reports/n75-batch.csv) 中选含传输且每张耗时最少的配置。给定 1,000 拍，首次装载选 **97 张**，权重已驻留选 **118 张**。22 到 25 张时，提前读回会多用 3 拍。从 29 张起，所有已测批量都有收益。

[查看边计算边读回的传输实验](https://liduo111.github.io/Bitfox8/?lab=npu&tab=io&v=8.1.0)。主表统一等三个处理器各自算完再读。单独为 N75 打开流水读回，虽然访存竞争拉长了核心时间，主机拿到完整结果却更早。矩阵总周期从 8,356 降到 **6,706**，推理总周期从 18,104 降到 **14,859**。

| 单独综合的模块，XC7 | DSP48 | RAMB36 | 估算逻辑单元 | 批量推理每个 DSP 每拍有效乘加 |
|---|---:|---:|---:|---:|
| B32 | 8 | 0 | 1,634 | 0.047 |
| G7，含浮点单元 | 356 | 32 | 95,960 | 0.331 |
| N75 R8 | 256 | 8 | 22,491 | 1.834 |
| **N75 R16** | **512** | **8** | **32,707** | **1.809** |
| N75 R32 | 1,024 | 8 | 56,063 | 0.969 |

[切换四种硬件规模](https://liduo111.github.io/Bitfox8/?lab=npu&tab=area&v=8.1.0)。默认 R16 在两个任务上每千估算逻辑单元的有效吞吐都最高。它每拍最多做 **1,024 次有符号 INT8 乘加**。矩阵达到峰值的 95.66%，大批推理达到 90.43%，单张只有 1.93%。R32 的矩阵耗时已经碰到当前读写量的带宽下限 1,536 拍。含 R16、G7、DMA 和存储器的完整 B32 子系统合计 880 个 DSP 和 140 块 RAMB36。以上是综合估算，实板布局布线、频率和功耗尚待验证。

[在同一时间轴上比较四档波形](https://liduo111.github.io/Bitfox8/?lab=npu&tab=waves&v=8.1.0)，也可[下载 VCD 原始波形](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-waves.zip)。在 2,000 张图的 3,578 拍里，R32 用了 3,531 拍传输数据。所以相较 R16，DSP 翻倍只让这组任务的吞吐提高 7.2%。

[自定义网络](https://liduo111.github.io/Bitfox8/?lab=npu&tab=custom&v=8.1.0) · [N75 设计与用法](guides/n75.md) · [离线 NPU SDK](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-npu.zip) · [B32 驱动](site/n75.fox2) · [卷积示例](examples/n75-conv.json) · [资源效率](reports/n75-devices.csv) · [规模对照](reports/n75-scale.csv) · [原始综合报告](reports/xc7-npu.txt)

### 把自己做的赛车交给 NPU

打开[赛车视觉实验](https://liduo111.github.io/Bitfox8/?lab=npu&tab=vision&v=8.1.0)，点一下车尾或赛道边线，看看一个像素背后的 27 次乘加，再动手改一个 3 × 3 卷积核。B8 运行游戏，V6 绘制画面，主机缩放并排布像素，N75 算出八个通道。把六个相邻窗口合到一行后，80 × 60 画面的设备周期从 **40,099 降到 13,389**，含配置和传输。38,400 个结果与逐点展开和独立参考全部一致。[查看实测记录](reports/n75-vision.log)。

[![B8 和 V6 输出赛道画面，N75 算出八个卷积通道，选中像素可核对每个位置的贡献](docs/images/n75-vision.png)](https://liduo111.github.io/Bitfox8/?lab=npu&tab=vision&v=8.1.0)

## V7.4 · 省下的 384,000 字节去了哪里？

打开[数字识别实验](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=classify&tab=profile&v=8.1.0)，点「下一处误判」，看一张图片的十个分类分数。FoxNN 把每张图的 24 个隐藏层输出直接交给下一层乘法，2,000 张合成图就省去一次 192,000 字节的写入和一次等量的读取。两种实现的 20,000 个分数完全相同，都认对了 1,984 张。

[![误判样本、分类分数、完整执行时间线与源码热点](docs/images/foxnn-profile.png)](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=classify&tab=profile&v=8.1.0)

| 四组并行推理 | G7 核心周期 | 含传输 | 冷启动 | 共享内存读写 |
|---|---:|---:|---:|---:|
| V7.4 写回再读对照 | 45,541 | 59,810 | 60,782 | 610,544 B |
| V7.4 整组融合 | **30,142** | **44,411** | **45,299** | **226,544 B** |

用完全相同的输入和输出布局，B32 的 DOT8 版本含搬运需要 9,460,655 拍。此批量下，[六种实现对比](reports/classifier.csv)给出的 B32 与整组 FoxNN 仿真周期比为 **213.03×**。在源码目录执行 `node sim/g7-bench.cjs --stress` 即可重跑。

与[已经做过融合的 V7.1 程序](reports/fox3.csv)相比，核心从 36,346 拍降到 30,142 拍，**减少 17.1%**。表中的对照组专门测量中间结果写回和重读的开销。「性能分析」覆盖完整运行过程，点击热点就能跳转到相应的 Fox 源码。

也可以[换个矩阵尺寸，实测 FoxBLAS 最快方案](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=dense&tab=profile&v=8.1.0)，或者[让 B32 连续调用两次 BF16 网络](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=mlp&tab=profile&v=8.1.0)。默认的 FP16 全连接层三组最快，BF16 两层网络四组最快。源码、CPU 和 GPU 程序都能导出，离线运行。

[计算库用法](guides/libraries.md) · [逐项性能](reports/libraries.csv) · [12 个调优候选](reports/library-tuning.csv) · [B32 调度](reports/library-host.csv) · [XC7 综合估算](reports/xc7-libraries.txt) · [下载离线 SDK](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-fox-compute.zip)

## V7.3 · 同一张矩阵，两种精度

给 [FP16](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=mixed&tab=profile&v=8.1.0) 和 [BF16](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=bfloat&tab=profile&v=8.1.0) 喂入同一批浮点原始数据。在热图和误差之间切换，点击任意元素，比较芯片读回值与双精度参考。两个程序都执行 2,097,152 次融合乘加，累加保留 FP32 精度。三组并行达到 **98.81%** 的矩阵流水线利用率，核心 132,653 拍，含数据搬运 140,929 拍。

[![混合精度矩阵与逐元素误差](docs/images/mixed-error.png)](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=mixed&tab=profile&v=8.1.0)

[混合精度指南](guides/mixed.md) · [全部数据](reports/mixed.csv) · [FP16 源码](site/mixed.fox3) · [资源估算](reports/xc7-mixed.txt)

## V7.2 · 同一个公式为什么算出了两个答案

在 [FP32 实验](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=float&tab=profile&v=8.1.0) 选中第一个点。分开乘加得到零，融合乘加保留了 2⁻⁴⁶。两条路径都由 G7 执行。再试 [五次多项式](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=polynomial&tab=profile&v=8.1.0)，256 个值的核心计算从 336 拍降到 256 拍。

[![FP32 结果位模式与完整计时](docs/images/fp32-fma.png)](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=float&tab=profile&v=8.1.0)

[浮点指令与验证](guides/fp32.md) · [原始计数](reports/fp32.csv) · [四级流水线](rtl/bf_g7_fp_lane.v) · [单独综合](reports/xc7-fp32.txt)

## V7.1 · 用 Fox 编写 GPU 内核

在 [Fox Compute 工作台](https://liduo111.github.io/Bitfox8/?lab=compute&v=8.1.0) 改一行源码，运行编译后的机器码，点击右侧指令定位生成它的表达式。还可以查看任意一次 64 路向量写回，或让 B32 连续发起两次任务。高级语言与手写汇编使用各自独立的程序，同一套 Verilog 电路负责计算。

[![Fox 3 源码、矩阵结果与 G7 机器指令](docs/images/fox3-panels.png)](https://liduo111.github.io/Bitfox8/?lab=compute&v=8.1.0)

四组驻留时，2,000 张合成图片的推理从手写汇编的 37,555 拍降至 36,346 拍。128³ 矩阵的核心执行从 8,802 拍降至 8,799 拍，计入程序装载后反而多用 285 拍。 [25 组对照](reports/fox3-bench.log)覆盖 1 至 4 组驻留，[16 组原生复验](reports/fox3-native.csv)通过独立 Verilator 引脚运行。

[编程指南](guides/fox3.md) · [CPU 调用 GPU](site/dispatch.fox3) · [下载 SDK](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-fox-compute.zip) · [逐项周期](reports/fox3.csv)

## V7.0 · 从一条指令追到 64 个矩阵结果

[打开 G7 实验台](https://liduo111.github.io/Bitfox8/?lab=g7&mode=matrix&v=8.1.0)，在结果矩阵上任意点一下。时间轴会跳到这块数据写回的那一拍，右下角同时显示 **64 个整数**。把线程组从四组改成一组，再看乘加管线。乘法器数量不变，一组等待数据时，其他组可以接着计算。

[![128 × 128 结果矩阵，下面是逐拍信号和 64 路寄存器写回](docs/images/g7-matrix.png)](https://liduo111.github.io/Bitfox8/?lab=g7&mode=matrix&v=8.1.0)

| 同一份输入和输出格式 | B32 执行 | G7 执行 | B32 含传输 | G7 含传输 | 含传输加速比 |
|---|---:|---:|---:|---:|---:|
| [128 × 128 INT8 矩阵乘法](https://liduo111.github.io/Bitfox8/?lab=g7&mode=matrix&v=8.1.0) | 2,431,761 | 8,802 | 2,438,005 | 15,019 | **162.33×** |
| [单张数字](https://liduo111.github.io/Bitfox8/?lab=g7&mode=digits&batch=1&v=8.1.0) | 5,112 | 397 | 5,254 | 542 | **9.69×** |
| [10 张数字](https://liduo111.github.io/Bitfox8/?lab=g7&mode=digits&v=8.1.0) | 47,610 | 593 | 47,824 | 800 | **59.78×** |
| [2,000 张合成测试图](https://liduo111.github.io/Bitfox8/?lab=g7&mode=digits&batch=2000&v=8.1.0) | 9,444,390 | 37,555 | 9,460,655 | 51,824 | **182.55×** |

表中单位是**仿真时钟周期**，按相同频率计算加速比。「含传输」覆盖输入上传、提交到完成、结果读回。切换到「含装载」还能计入程序装载。B32 沿用带 DOT8 优化的 Fox 2 程序，G7 跑[手写汇编内核](site/panels.g7)。页面初始显示 B32 的复测记录，点「重跑 B32」即可在本机重算并核对 GPU 输出。[24 组配置](reports/g7-timings.csv)均通过[独立 Verilator 仿真](reports/nativeg7-test.log)核对。

**换成 B32 自己调用 GPU 呢？** 上表由主机直接提交。另一组[驱动测试](guides/g7.md#offload)让 B32 装载 G7 内核，换数据连续跑三次。单张识别从头装载两段程序，相对纯 CPU 的加速比为 **1.08×**。复用程序后，单张 **8.92×**、矩阵 **161.82×**、2,000 张 **182.38×**。上述加速比都计入输入上传和结果读回。[查看各阶段计时](reports/g7-offload.csv)。

**为什么图片越多，差距越大？** 一组可以同时处理八张图片。只送一张时，大多数行空闲，权重仍要装入。一次送入 2,000 张时，四组线程反复使用同一份权重，分别计算分配给自己的图片。两个处理器的 48,000 个隐藏层值和 20,000 个分类分数逐项一致。模型认对了 1,984 张，点「看错例」能看到它认错的 16 张。

| [神经网络推理](https://liduo111.github.io/Bitfox8/?lab=g7&mode=digits&v=8.1.0) | [整数分形渲染](https://liduo111.github.io/Bitfox8/?lab=g7&mode=fractal&width=256&v=8.1.0) |
|---|---|
| ![输入、隐藏层和预测分数](docs/images/g7-digits.png) | ![G7 输出的 Julia 分形](docs/images/g7-julia.png) |
| 点选隐藏层激活值，查看十个分类分数，导出整个批次。 | 四组线程通过原子操作取号。G7 用普通整数指令计算迭代次数和每个像素的 RGB。 |

### 这些电路怎样配合

[B32 配置](rtl/bf_b32_soc.v)中有一颗 CPU、一个 [64 路通用计算 GPU](rtl/bf_g7.v) 和原有的 [V6 图形引擎](guides/gpu6.md)。四组驻留线程共享同一组执行通道，峰值每拍可完成 **256 个有符号 INT8 乘积**。最快的 128³ 调度在 8,802 拍中有 8,192 拍在做乘加。加入两路 DMA 复制和 8,192 次竞争取号后，同一调度需要 [21,200 拍](reports/g7-stress.log)。默认的 B8 游戏机配置照常保留。

在[整机并发测试](reports/native32-g7.log)里，神经网络赛车、G7、DMA 和两个外部请求端同时工作。开启和关闭 G7 前后，[921,600 个像素和 2,400 个音频样本](reports/b32-g7.log)逐项相同。V7.0 的 G7 使用整数，后续加入了 [FP32](guides/fp32.md)。单独综合原版 G7 估算使用 64,581 个逻辑单元、324 个 DSP48E1 和 32 个 RAMB36E1。[资源报告](reports/xc7-blocks.txt)未覆盖布局布线和板上时钟。

[编辑内核](https://liduo111.github.io/Bitfox8/?lab=g7&mode=code&v=8.1.0) · [用 Fox 提交任务](https://liduo111.github.io/Bitfox8/?lab=fox2&example=dispatch&v=8.1.0) · [指令集与计时口径](guides/g7.md) · [命令行工具](tools/g7.cjs) · [实验包与 Python 复验程序](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-compute.zip)

## V6.9 · 改一个地址，四个存储体同时工作

[让两路 DMA 一起搬 4 KiB](https://liduo111.github.io/Bitfox8/?lab=soc&mode=banks&pitch=64&v=8.1.0)。先看 **64 B** 行距。四个端口都在争用 BANK 0，另外三个存储体闲着。切到 **80 B**，每行的起点顺延一个存储体，512 次读写正好四等分。复制内容不变，从提交到两路完成只用了 **138 拍**，原来是 519 拍。拖动时间轴可以查每一拍的地址、读写和等待。

[![在同一个时钟周期中处理四个端口的请求](docs/images/soc-banks.png)](https://liduo111.github.io/Bitfox8/?lab=soc&mode=banks&v=8.1.0)

**一颗 B32 怎样处理比本地内存大六倍的矩阵数据？** 两份 128 × 128 的 INT8 输入和一份 INT32 输出共 96 KiB。完整数据放在256 KiB 共享区。B32 领取一段行号，DMA 搬进一块数据。CPU 算这一块的同时，另一块缓冲区开始接收下一批输入。每算完 16 × 32 个元素，程序就把结果按行写回，热力图随之点亮。

| 动手试 | 可复查的结果 |
|---|---|
| [对照复制](https://liduo111.github.io/Bitfox8/?lab=soc&mode=copy&v=8.1.0) | 复制 1 KiB，含配置和完成轮询，从 1,551 拍到 93 拍。再计入上传、确认和读回，从 3,093 拍到 247 拍。 |
| [原子取号](https://liduo111.github.io/Bitfox8/?lab=soc&mode=tickets&v=8.1.0) | 两个测试端口共享一个计数器，取得 64 张互不重复的票。独立计数器更快，但各自从 0 开始。 |
| [逐块乘矩阵](https://liduo111.github.io/Bitfox8/?lab=soc&mode=matrix&v=8.1.0) · [改 Fox 源码](https://liduo111.github.io/Bitfox8/?lab=fox2&example=tiles&v=8.1.0) | 524,288 条 DOT8，2,431,761 个 CPU 周期。[独立 Verilator 仿真](reports/nativemem-test.log)逐项核对了 16,384 个整数。 |
| [批量识别](https://liduo111.github.io/Bitfox8/?lab=soc&mode=digits&v=8.1.0) | 一次上传权重和十张图片，上传、运行和读回共 47,824 拍。另用 2,000 张合成测试图核对全部 48,000 个隐藏层值和 20,000 个输出分数。 |

一次累加 128 项，省去了合并四段部分和的工作。这才是矩阵主要的加速来源。在这个布局里预取又省了 5,328 拍。换成 32 × 32 × 32 分块时，预取反而多用 96 拍。[四组测量](generated/fabric.json)都保留下来供比较。

在[第二轮 Verilator 测试](sim/nativemem.cpp)中，同一份 B32 程序与两个[软件测试端](sim/peers.hpp)共用一个取号器，按 4 + 2 + 2 分完八份矩阵任务，没有重复或遗漏。16,384 个结果再次全部吻合。这一轮只检验协作协议，上表的性能数字来自 B32 单独运行。

[顶层](rtl/bitfox_system.v)在 B8 与 B32 中选择一个单核 CPU。上述 SoC 实验使用 B32 的四个共享存储体、两条二维 DMA 队列、128 位 AXI4 突发数据接口和两个原生请求端口。G7 与外部请求端共享 P6 和 P7，原有控制总线和 V6 显存继续保留。

[接口与 Fox 示例](guides/fabric.md) · [实验包与 Python 校验器](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-fabric.zip) · [双 DMA 压力测试](reports/xmem-stress.log) · [后台搬运时的整机输出](reports/native32-test.log) · [资源估算](reports/xc7-blocks.txt)

## V6.8 · 当输入来自你的笔尖

[打开画板](https://liduo111.github.io/Bitfox8/?lab=fox2&example=digits&sample=3&v=8.1.0)，在例图上写一个 7，按 **识别**。浏览器通过六根输入线逐个送入 64 个灰度值。[Fox 源码](site/digits.fox2)编译成 BFX2，由 [B32 电路](rtl/bitfox32.v)执行 64 → 24 → 10 的 INT8 网络。你能看到十个原始分数、24 个隐藏层输出和最后写回寄存器的数值。

[![B32 识别画板输入，Fox 工作台显示分类分数与 24 个隐藏单元](docs/images/runtime-preview.png)](https://github.com/liduo111/Bitfox8/releases/download/v6.8.0/Bitfox8-V6.8-demo.mp4)

[自制训练集](experiments/digits/train.py)由 10,000 张合成笔画组成。另取 2,000 张合成测试图，模型识别正确 1,984 张。所有图都通过 B32 的输入口重放，每张图的隐藏层和输出分数都与独立计算相符。**99.2% 只适用于这批合成数据**，真实手写可能认错。用例图 7 比较，标量推理需要 11,600 个 CPU 周期，自动向量化后是 **3,608**，共执行 444 条 DOT8。

| 打开实验 | 直接观察 |
|---|---|
| [动态矩阵](https://liduo111.github.io/Bitfox8/?lab=fox2&example=buffers&phase=4&v=8.1.0) | 查看 1,024 个结果，再走一步释放两块输入，结果仍能导出。计算 43,219 拍，含准备与释放共 61,032 拍。 |
| [内存碎片](https://liduo111.github.io/Bitfox8/?lab=fox2&example=heap&phase=5&v=8.1.0) | 空闲 384 字节，最大的连续空间只有 256 字节。走到下一步，观察空隙合并。 |
| [三任务滤波](https://liduo111.github.io/Bitfox8/?lab=fox2&example=signal&phase=110&v=8.1.0) | 在同一颗核上按不同间隔采集、滤波与显示。三个任务共享 64 字节的环形缓冲区。 |
| [库内单步](https://liduo111.github.io/Bitfox8/?lab=fox2&example=buffers&break=dot&v=8.1.0) | 查看 `tensor.fox2` 中实际执行的第一条 DOT8，按 F10，核对 r8 的 20,863。 |

新[运行库](site/lib)同样用 Fox 编写。引入 `memory`、`math`、`tensor`、`tasks` 即可调用动态缓冲区、定点数学、向量和矩阵运算与协作调度。程序在原有 16 KiB 私有 SRAM 内运行，使用原来的指令集和装载口。调度器依靠各任务主动返回，单核即可运行这些程序。

[运行库指南](guides/runtime.md) · [26 个程序和源码](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-cartridges.zip) · [数字识别日志](reports/runtime-digits.log) · [214 次完整内存对照](reports/runtime-cross.log) · [三种赛车与矩阵的 32 秒实录](https://github.com/liduo111/Bitfox8/releases/download/v6.7.0/Bitfox8-V6.7-demo.mp4)

[**第 30 次决策**](https://liduo111.github.io/Bitfox8/?lab=fox2&decision=30&v=8.1.0) · [单步看 DOT8](https://liduo111.github.io/Bitfox8/?lab=fox2&break=dot&v=8.1.0) · [点开矩阵结果](https://liduo111.github.io/Bitfox8/?lab=fox2&example=matrix&v=8.1.0) · [比较七种实现](https://liduo111.github.io/Bitfox8/?lab=fox2&tab=compare&v=8.1.0) · [玩 8 位主机](https://liduo111.github.io/Bitfox8/?v=8.1.0)

## V6.7 · Fox 编译出来的程序，离手写汇编还有多远？

[![同一次决策，Fox 和两版手写汇编的耗时](docs/images/fox2-preview.png)](https://github.com/liduo111/Bitfox8/releases/download/v6.7.0/Bitfox8-V6.7-demo.mp4)

打开[神经网络赛车](site/ridge.fox2)和[矩阵乘法](site/matrix.fox2)的源码，能看到的都是普通乘加循环。Fox 2.0 自动检查数组边界、分配寄存器，在能证明地址对齐的地方把四对有符号字节合成一条 DOT8，再让相邻输出共用输入。[编译器](site/fox2.js)生成 BFX2 卡带，与手写程序在同一份 [B32 电路](rtl/bitfox32.v)上运行。

| 仿真 CPU 周期，越少越好 | V6.6 手写 | 手写优化版 | Fox 2 快速版 | Fox 相对手写优化版 |
|---|---:|---:|---:|---:|
| 475 次驾驶决策的平均值 | 550.73 | 377.73 | **380.73** | +0.79% |
| 从启动到最后一次提交画面 | 332,907 | 250,732 | **268,718** | +7.17% |
| 32 × 32 有符号矩阵乘法 | 87,171 | 40,035 | **40,161** | +0.31% |
| 包含两份输入生成的矩阵程序 | 103,567 | 56,431 | **56,563** | +0.23% |

为了公平比较，我们给手写汇编也做了[网络层展开](experiments/fox2/network.inc)和[四列分块](experiments/fox2/matrix-tiled.b32)。每次决策 Fox 多用 3 拍，整场比赛的大部分差距来自初始化、驾驶逻辑和场景提交。快速版的程序大小是 2,708 和 492 字节，手写优化版是 2,508 和 432 字节。七种实现的 475 次决策、29,245,440 个像素、380,800 个音频采样和 1,024 个矩阵结果逐项一致。计时排除了装载和 GPU 绘图，结果只适用于这两项仿真实验。

[![用实际 SRAM 写入时刻回放三种算法，同一时刻比较矩阵进度](docs/images/fox2-stores.png)](https://liduo111.github.io/Bitfox8/?lab=fox2&example=matrix&tab=compare&v=8.1.0)

点 **性能对比 → 本机复测**，浏览器会重跑赛车的三份 DOT8 程序。矩阵还会多测一份用动态缓冲区的 Fox 程序。切到矩阵乘法，点任意一个格子，再点右边的横条，就能核对这四个乘法。把 `N` 从 32 改成 31，按 **Ctrl + Enter**，看编译器在无法保证对齐时怎样回到标量路径。

```sh
node tools/fox.cjs compile site/matrix.fox2 -o generated/product.bfx2 --asm generated/product.b32 --map generated/product.json
node tools/fox.cjs run site/ridge.fox2 --frames 476 --profile
node sim/fox2-bench.cjs --video
```

[逐帧记录](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-updates.csv)显示，475 次决策每次都相差 3 拍。推理只占整场差距的 1,425 拍，另外 16,561 拍在初始化和其他更新逻辑中。[矩阵写入记录](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-stores.csv)给出八种实现分别在第几拍写出每个结果，包括使用动态缓冲区的版本。

**少算一行，为什么反而更慢？** 31 × 31 紧密存放时行首不总能对齐，完整程序要 206,729 拍。给相同输入[补一行和一列零](experiments/fox2/pad31.fox2)，用 378 字节额外的数组空间换取四路并行，连同初始化仅需 59,998 拍。基准包的 `layout` 目录提供两份源码和 [16 组输入的实测方法](guides/fox2.md)。

[语言、调用约定与计时方法](guides/fox2.md) · [14 份基准程序包](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-benchmarks.zip) · [原始计数](generated/fox2-stats.json) · [全程回放](reports/fox2-video.log) · [独立 Verilog 对照](reports/fox2-cross.log)

## V6.6 · 让 32 位 CPU 驾驶赛车

第 30 次决策时，神经网络给增压打了 **−32,812** 分。这个值刚好越过 16 位有符号数的下限。如果只保留低 16 位，它会变成 **+32,724**，车就会错误地请求增压。[打开这个瞬间](https://liduo111.github.io/Bitfox8/?lab=b32&decision=30&v=8.1.0)，看完四个分数后点 **继续**。按住方向键或触屏按钮可以接管，松开后模型继续驾驶。点击 **引擎声** 可以听到 Verilog 音效电路的输出。

[2,176 字节的卡带](generated/ridge32.bfx2)里装着[汇编版游戏](site/ridge.b32)和训练好的 **8 → 16 → 4** 网络参数。每次决策时，B32 从车况提取八个特征，做 192 次有符号乘加，选择方向和增压，再更新比赛状态。它用 OUT 把场景数据送给 V6 GPU，用 SHOW 提交画面。[汇编版实录](docs/images/b32-race.png)展示原始画面与各层激活值。

| 同一场比赛的 475 次决策 | 平均 CPU 周期 / 次 | 程序字节数 |
|---|---:|---:|
| 8 位核，共享内存权重 | 6,907.51 | 2,458 |
| 8 位核，固定权重 | 1,897.87 | 4,524 |
| B32，标量 MAC | 1,490.73 | 2,164 |
| **B32，四路有符号 DOT8** | **550.73** | **2,164** |

四种实现的隐藏层、分数、按键和比赛状态全部一致。赛车在第 440 次更新升到第一，第 476 次更新以 3 点耐久完赛。旧核用多字节运算保住了完整分数，同一颗 B32 上的标量算法则需要四路算法 **2.71 倍**的决策周期。表格只计算决策过程，排除启动、其他游戏逻辑和绘图。两种 B32 程序仍各用 21,084,512 个 GPU 周期绘制整场比赛。实板频率和帧率需要另测。

### 处理器内部升级了什么？

| | 赤狐 8 · 默认游戏机 | B32 · 可选的整机配置 |
|---|---|---|
| 执行结构 | 8 位累加器和索引寄存器 | 两级顺序流水线，16 个 32 位寄存器，按字节寻址的 PC |
| 程序空间 | 经典 ROM 或每槽 4,096 个 16 位字 | 两个 64 KiB 槽位，每槽 16,384 个 32 位字 |
| 数据空间 | 240 字节私有 RAM | 16 KiB 私有 SRAM，软件栈 |
| 计算 | 8 × 8 乘法，带进位运算 | 67 条指令，乘积高低位、除法、取余、MAC 和 DOT8 |
| 控制 | 返回栈，轮询设备 | 寄存器调用，定时器与 DMA 中断，异常定位到指令 |
| 工具 | Fox 1.0、汇编、BFX1 | 汇编、反汇编、源码映射、BFX2 |

[硬件顶层](rtl/bitfox_system.v)在构建时选定一种 CPU。两种配置都接入 4 KiB 共享内存、DMA 和 AXI4-Lite 总线。浏览器打开实验台时暂停原主机，启动独立的电路仿真实例。原菜单和六款游戏继续使用 8 位核，Fox 1.0 也继续为它编译。B32 可以运行 Fox 2.0 生成的程序和手写汇编。

1. [停在 DOT8 执行前](https://liduo111.github.io/Bitfox8/?lab=b32&break=dot&v=8.1.0)，切换到有符号十进制。点 **单周期** 观察运算等待，再点 **单指令**，看 r3 从 −100 变成 16,150。
2. 试试[递归调用](https://liduo111.github.io/Bitfox8/?lab=b32&example=stack&v=8.1.0)、[除法期间到期的定时器](https://liduo111.github.io/Bitfox8/?lab=b32&example=interrupt&v=8.1.0)和[搬运完成后发出中断的 DMA](https://liduo111.github.io/Bitfox8/?lab=b32&example=copy&v=8.1.0)。点行号设置断点，F10 单步，Ctrl + Enter 重新汇编。
3. 下载[卡带包](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-cartridges.zip)。在 B32 中打开 `.b32` 或 `.bfx2`，在 Fox 中打开 `.fox` 或 `.bfx`。用 Fox 2.0 打开 `.fox2`。离线 HTML 包含全部三个工作台。

[B32 架构、时序与指令表](guides/b32.md) · [两种 8 位算法的源码](experiments/b32/byte-kernels.cjs) · [逐周期交叉验证](reports/b32-cross.log) · [四路比赛回放](reports/b32-video.log) · [资源估算](reports/xc7-blocks.txt)

## V6.5 · 用自己的编译器改写一场 3D 比赛

打开 [Fox 工作台](https://liduo111.github.io/Bitfox8/?lab=fox&v=8.1.0)，点击 **改到 360 km/h**。第 4 行的 `BOOST_SPEED` 会从 10 变成 12。按 **Ctrl + Enter**，再点 **装载并运行**。看右侧时速表，再看冲线时刻。默认赛车在第 476 次更新夺冠，改过的赛车在第 426 次更新夺冠。按每秒 30 次更新折算，**15.87 秒缩短到 14.20 秒**。

[![编辑器左侧是 ridge.fox，右侧是独立 CPU 与 GPU 跑出的实况](docs/images/fox-editor.png)](https://liduo111.github.io/Bitfox8/?lab=fox&v=8.1.0)

[原版 300 km/h](https://liduo111.github.io/Bitfox8/?game=ridge&cpu=load&v=8.1.0) · [改装版 360 km/h](https://liduo111.github.io/Bitfox8/?game=ridge&cpu=turbo&v=8.1.0) · [手写汇编](https://liduo111.github.io/Bitfox8/?game=ridge&cpu=classic&v=8.1.0) · [对比 CPU 周期](https://liduo111.github.io/Bitfox8/?lab=fox&tab=compare&v=8.1.0) · [调试向量点积](https://liduo111.github.io/Bitfox8/?lab=fox&example=dot&v=8.1.0)

赛车的 [Fox 源码](site/ridge.fox) 经词法分析、类型检查和优化，生成[汇编](generated/ridge65.asm)、[机器码](generated/ridge65.bfx)和[源码地址表](generated/ridge65.map.json)。编辑器把 438 字节的程序写入仿真芯片。主机走 AXI4-Lite，逐字送入备用程序区。硬件核对字数与 CRC 后才切换程序。改规则不用重新综合硬件。点「指令调试」可以从一行源码追到寄存器和私有 RAM。

| 同一场 476 次更新的自动比赛 | 程序字数 | 执行指令 | CPU 周期 | 其中总线等待 |
|---|---:|---:|---:|---:|
| 原版手写汇编 | 239 | 46,802 | 86,830 | 40,028 |
| Fox 关闭优化 | 318 | 63,686 | 67,494 | 3,808 |
| Fox 默认优化 | **214** | **45,021** | **48,829** | **3,808** |

CPU 仍然是 8 位，每条指令占 16 位。可执行空间从每页 256 字增至每份程序 4,096 字。新增跨页跳转、16 层函数返回栈、8×8 乘法、带进位运算与单周期私有 RAM 指令。相对原汇编版，CPU 周期减少 **43.8%**。其中大部分收益来自减少总线等待。单看新指令集上的编译优化，周期减少 **27.7%**。这组测试保持原速，排除了装载和 GPU 绘制时间。上面的赛车提速来自修改游戏参数。

V6.5 同一速度下，原汇编、内置 Fox 和加载 Fox 三路各输出 146,227,200 个像素和 380,800 个音频采样，逐项一致。与旧版本归档对照时，[仪表修复](reports/hud-diff.log)让 16 帧的速度从错误的 014 显示为 270，其他像素和声音保持一致。

[上手与语言说明](guides/fox.md) · [CPU 指令集与装载协议](guides/isa65.md) · [看 222 笔装载访问](https://liduo111.github.io/Bitfox8/?bus=program&v=8.1.0) · [完整回放记录](reports/fox-video.log)

## V6.1 · 云脊竞速

落日照在跨海公路上。你从第 9 名出发，第一辆车就在正前方。先向右错开车身，再按住增压。40 个游戏秒，3 点耐久，超过 8 辆车就能率先冲线。**← →** 转向，**↑** 增压，**↓** 刹车，**R** 重新手动发车。空格暂停，**N** 看下一帧，**Esc** 返回。也支持 WASD 和触屏。点击「引擎声」，可以听到 Verilog 电路随车速、增压和碰撞生成的 24 kHz 声音。

默认启动 [Fox 版赛车](site/ridge.fox)，原有 [239 字的手写汇编](site/ridge.asm)仍可切换。转向、碰撞、增压、超车、胜负和默认的自动驾驶都在 8 位 CPU 上执行。V6 GPU 从 501 个局部三角形中取出可见部分，完成透视投影、屏幕边界处理和深度测试。车身、路面和路牌来自三维模型，海湾和城市来自随镜头移动的全景图。**这款游戏只使用 V6 渲染**，原有五款游戏保留 PPU、V5 与 V6 同帧对比。

[![云脊竞速的游戏画面、实时硬件计数和操作面板](docs/images/ridgeline.png)](https://liduo111.github.io/Bitfox8/?game=ridge)

| [拆开同一帧](https://liduo111.github.io/Bitfox8/?game=ridge&lab=race&slice=wire) | [让小网络开车](https://liduo111.github.io/Bitfox8/?game=ridge&drive=int8) |
|---|---|
| ![GPU 输出与顶点提交顺序](docs/images/race-layers.png) | ![8 个输入、16 个隐藏层数值和 4 个输出分数](docs/images/race-ai.png) |
| 点「查看 3D 分层」，逐个检查三角形，或者让同一帧显示深度、关闭遮挡测试。 | 点「查看 AI」，检查最近一次按键的依据。INT8 网络在**电脑端**计算，参数共 272 字节。 |

默认 CPU 自动驾驶用 **476 次更新**完赛。GPU 累计提交 179,443 个三角形，每帧绘制耗时 40,357 至 56,223 拍。另一次试验关掉固件自动操控，量化网络根据车况连续作出 475 次决策，同样满耐久夺冠。输入和结果经过仿真的 AXI 接口与共享 SRAM。此处保留 V6.1 的主机推理对照，B32 路径已把乘加移到自研 CPU 上。[同时看两场比赛](https://github.com/liduo111/Bitfox8/releases/download/v6.1.0/Bitfox8-V6.1-duel.mp4)。两条路线在 476 次更新中有 275 次横向位置不同，差距在第 6.8 秒首次达到最大值。[游戏与硬件细节](guides/ridge.md) · [神经网络实验与编译器路线](guides/compute.md) · [赛车回归记录](reports/race-regression.log)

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

**V8.1 已达到可交互的数字电路仿真阶段。** 目前尚未完成特定 FPGA 的布局布线、时序收敛和实板显示验证。

## 从 CPU 到整机

| 入口 | 推荐实验 |
|---|---|
| [N75 · 神经网络处理器](https://liduo111.github.io/Bitfox8/?lab=npu&v=8.1.0) | 对照 B32、G7 和 N75，查找错例、追踪总线、导出 B32 程序。 |
| [G7 · 通用计算](https://liduo111.github.io/Bitfox8/?lab=g7&mode=matrix&v=8.1.0) | 对比 CPU 和 GPU，点矩阵回看写回，编辑并运行自己的内核。 |
| [SoC · 共享内存](https://liduo111.github.io/Bitfox8/?lab=soc&v=8.1.0) | 逐拍看四个存储体，比较搬运速度，再运行分块矩阵和批量推理。 |
| [Fox 2.0 · 编译工作台](https://liduo111.github.io/Bitfox8/?lab=fox2&v=8.1.0) | 从源码跳转到 DOT8，检查矩阵热力图和栈，对比手写汇编。 |
| [B32 · 处理器实验台](https://liduo111.github.io/Bitfox8/?lab=b32&v=8.1.0) | 看 32 位神经网络推理、单步汇编程序和中断返回。 |
| [V7.0 · 完整游戏机](https://liduo111.github.io/Bitfox8/) | 进入《云脊竞速》看 3D 分层，或在原有五款游戏中切换三套显存。 |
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

## 默认 8 位主机的七段程序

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

| V7.0 已验证范围 | 结果 | 原始记录 |
|---|---|---|
| N75 张量处理器 | 两轮全量 INT8 三元组、四种规模、19 次独立回放及并发传输 | [乘法器](reports/nativen75-test.log) · [RTL 端口](reports/n75-native.log) · [系统测试](reports/n75-check.log) · [网页](reports/n75-ui.log) |
| G7 V7.0 通用计算 | 66 条指令、9 种故障、24 组计时、84 组页面布局、并发图形 | [压力测试](reports/g7-stress.log) · [RTL 端口](reports/nativeg7-test.log) · [图形](reports/b32-g7.log) · [网页](reports/g7-ui.log) |
| 共享内存 | 16,384 行逐字节核对、2,048 个随机描述符、独立 RTL 全矩阵 | [仲裁](reports/banks.log) · [突发](reports/fabric.log) · [程序](reports/xmem-workloads.log) · [网页](reports/soc-ui.log) |
| Fox 运行库 | 2,048 次内存操作、2,000 张合成测试图、214 次全 SRAM 对照 | [内存与算术](reports/runtime-stress.log) · [推理](reports/runtime-digits.log) · [Icarus](reports/runtime-cross.log) · [画板与调试](reports/runtime-ui.log) |
| Fox 2.0 | 55,296 项算术对照、七种实现、四份编译卡带独立 Verilog 验证 | [编译器](reports/fox2-check.log) · [随机测试](reports/fox2-stress.log) · [Icarus](reports/fox2-cross.log) · [浏览器](reports/fox2-ui.log) |
| B32 内核与工具 | 48,000 次寄存器运算，67 条指令，8 类异常，64 KiB 满容量程序 | [压力测试](reports/b32-stress.log) · [命令行](reports/b32-cli.log) · [浏览器](reports/b32-ui.log) |
| B32 整机 | Icarus 逐周期对照和全场 476 次更新。独立 Verilator 顶层核对 921,600 个像素、2,400 个音频采样 | [交叉验证](reports/b32-cross.log) · [顶层](reports/b32-capture.log) |
| B32 赛车 | 两种运算路径各核对 29,245,440 个扫描前像素和 380,800 个音频采样 | [完整比赛](reports/b32-video.log) |
| 8 位 CPU 与装载 | 65,536 组字节输入、16 层调用、满容量 4,096 字与失败恢复 | [指令](reports/isa.log) · [装载](reports/program65.log) |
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

直接下载 [离线 HTML](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1.html) 就能玩。要核对源码、固件与参考画面，准备 Python 和 Node.js 后执行以下命令。

~~~sh
git clone https://github.com/liduo111/Bitfox8.git
cd Bitfox8
node tools/n75.cjs matrix --stream -o generated/matrix
node tools/n75.cjs digits 2000 --stream -o generated/digits
node tools/b32.cjs run site/packed.b32 --trace
node tools/g7.cjs run site/digits.g7 --input generated/g7-examples.bin --range 131072,480 -o scores.bin
node tools/b32.cjs run site/ridge.b32 --frames 31 --peek 552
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

[后续实验](ROADMAP.md)将评估端侧预处理、紧凑输出、多程序隔离与实板上的资源和能耗。实板装载接口、板卡适配和时序验证仍待完成。

[硬件手册](guides/hardware.zh-CN.md) · [版本记录](CHANGELOG.md) · [协作流程](CONTRIBUTING.md) · [项目维护指南](guides/project-management.zh-CN.md)

赤狐 8 是一个借助 AI 共同开发的个人软硬件项目。仓库保留了可读源码、参考画面和复现命令，欢迎从任意一条指令开始检验。
