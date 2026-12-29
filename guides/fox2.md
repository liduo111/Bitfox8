# Fox 2.0 · B32 编译器、调试与测量 / Compiler and runtime contract

[V7.0 · G7 dispatch](g7.md) · [Open cartridge 26](https://liduo111.github.io/Bitfox8/?lab=fox2&example=dispatch&v=7.0.0). The compiler targets B32. The G7 assembler emits a loadable image or a Fox upload function. 在 Fox 中完成装载、并发计算、等待和回读校验。

[V6.9 共享内存 / Shared arrays](fabric.md) · `use fabric;` adds checked DMA transfers, tickets and locks. The [128 × 128 example](https://liduo111.github.io/Bitfox8/?lab=fox2&example=tiles&v=7.0.0) boots independently. 批量推理需要上传输入包，在 [SoC 实验台](https://liduo111.github.io/Bitfox8/?lab=soc&mode=digits&v=7.0.0)直接运行。命令行可用 `--xmem-in`、`--xmem-out` 和 `--range`。

[工作台 · Editor](https://liduo111.github.io/Bitfox8/?lab=fox2&v=7.0.0) · [示例 · Programs](../site/ridge.fox2) · [B32](b32.md) · [8 位 Fox 1.0](fox.md) · [验证方法 · Verification](verification.md)

[V6.8 运行库与实验 / Runtime](runtime.md) · `use` 引入内存、定点数学、张量或协作任务库。调试时从 **标准库** 选择模块。The linker keeps reachable functions and maps compiled instructions back to each source file. `--profile` adds per-function counts. Use `--keys` with a byte stream for input replay.

## 从一行乘法开始 / Follow one multiply

1. 打开[五元素点积](https://liduo111.github.io/Bitfox8/?lab=fox2&break=dot&v=7.0.0)，停在 `sum += x[i] * w[i]`。查看右边四个乘积。两组 −128 相乘产生正数 16,384。
2. 点 **生成汇编**。这四组乘法和累加对应同一条 `DOT8`。点 **单指令**，r1 从 −100 变为 16,150。点 **继续**，第五项乘加 −7 × 6 后内存里的结果是 16,108。
3. 选 **标量**，同一段源码会使用单路乘加。点 **内存**，核对 `result` 所在的字。试试[递归](https://liduo111.github.io/Bitfox8/?lab=fox2&example=stack&v=7.0.0)，观察栈峰值 160 字节。

[![一次指令消耗四对有符号字节 · Four signed lanes in the debugger](../docs/images/fox2-step.png)](https://liduo111.github.io/Bitfox8/?lab=fox2&break=dot&v=7.0.0)

On that deep link the processor is stopped **before** the first DOT8. Toggle **生成汇编** for the generated listing. **F10** retires one instruction, including any wait cycles. **F9** or a line number toggles a breakpoint. With loop expansion a line can map to several PCs. The source breakpoint uses its first instruction or the next executable source line. Choose a specific occurrence in assembly to be exact. The trace CSV covers the most recent 64 retired instructions. **Ctrl + Enter** rebuilds the editor contents and **Ctrl + S** downloads the source. Save before refreshing the page.

断点对应具体 PC。同一行展开多次时，源码断点取第一条指令，空行向后找下一可执行行。要选某一次展开，在生成的汇编里设断点。调试导出的 CSV 保留最近 64 条已提交指令。手写对照和高级语言草稿分别保存在当前页面，刷新前请导出。

## 编译与装载 / Build and load

Node.js 20+ and the checked-in model suffice. No local HDL tools or third-party packages are needed for these commands. 在工程根目录执行即可。

```sh
node tools/fox.cjs compile site/ridge.fox2 -o generated/game.bfx2 --asm generated/game.b32 --map generated/game.json
node tools/fox.cjs inspect generated/game.bfx2
node tools/fox.cjs run generated/game.bfx2 --frames 31 --json
node tools/fox.cjs run site/ridge.fox2 --frames 476 --profile
node tools/fox.cjs run site/matrix.fox2 --profile --json
node tools/fox.cjs run site/matrix.fox2 --compact --profile
node tools/fox.cjs run site/dot.fox2 --scalar --profile
node tools/fox.cjs run site/stack.fox2 --no-opt --profile
```

| 输入 / Input | 目标 / Target | 作用 / Meaning |
|---|---|---|
| `.fox2` or `.fox --cpu b32` | B32 → BFX2 | Fox 2.0 |
| `.fox` or `.asm` | B8 → BFX1 | [Fox 1.0](fox.md) or the extended assembler |
| `.b32` | B32 → BFX2 | `node tools/b32.cjs assemble site/packed.b32 -o generated/packed.bfx2` |
| `.bfx2` | B32 | Inspect or run the binary without source metadata |

The [browser and CLI](../tools/fox2.cjs) share the parser, type checker, optimizer, assembler and [simulated AXI loader](../site/b32-host.js). The compiler runs on the host. Its output executes on the same B32 model as assembly. The CLI dispatches to SHOW, HLT, a fault or the execution budget. `--frames` is a maximum number of dispatches. Add `--held 16` to drive the boost input. `--profile` reads the hardware ring frequently enough to reconstruct a complete run. It adds no instructions. The report bounds individual CYCLES observations at 4,096 and reports drops beyond that limit. Per-line counts aggregate by source line. Binary-only input lacks variable names, source lines and spill annotations.

浏览器和命令行共用编译器、汇编器与装载接口。主机生成程序，B32 执行指令和全部网络计算。`--profile` 每次最多执行 64 条指令再读取硬件记录，汇总访存、等待、栈峰值和热点。硬件计时不包含主机取样的墙钟时间。单独的机器码没有变量名或行号，调试时保留源文件或映射表。

## 类型和存储 / Types and storage

- `void main()` 是入口。函数可递归，最多四个按值标量参数。支持 `const`、作用域、数组、条件表达式、短路逻辑、`if`、`for`、`while`、`break`、`continue` 和 `return`。`i8/u8/i16/u16/i32/u32` 是整数类型。基础语言没有指针、浮点、结构体和内联汇编。数组长度须在编译时确定，可变长度数据使用 [`memory` 库的缓冲区](runtime.md)。
- Expressions promote narrow integers to signed 32 bits. A `u32` operand selects unsigned arithmetic for binary integer operations. Shifts use the promoted left type. Constant counts outside 0…31 are rejected. Narrow assignments keep low bits. A signed load sign-extends, an unsigned load zero-extends. Integer add and multiply wrap to register width. A literal zero divisor is rejected and a variable zero divisor raises a CPU fault.
- `@` 以字节指定私有 SRAM 地址，变量按自然宽度对齐。未指定地址的全局变量放入可用空隙。常量下标越界编译失败，没有静态范围证明的下标生成无符号边界检查与陷阱。局部数组在栈帧内，每次执行声明时重新初始化。
- Each BFX2 image holds up to 16,384 32-bit words. The 12-byte header is separate. SRAM is a distinct 16 KiB address space. The loader clears it, then generated instructions in the entry function initialize nonzero global words. The code size and total-time measurements include this initialization. Typed globals appear in `layout` in the map.
- `KEY`、`EVENT`、`FRAME`、`HELD` 读取输入端口。`out(slot, value)` 的槽号是 0…255 的常量。`show()` 提交场景并等待下一次调度。`halt()` 停机，`trap()` 触发异常。`cycles()`、`retired()`、`stalls()` 和 `redirects()` 读取硬件计数器。
- Arithmetic helpers include `min`, `max`, `mulhi`, `clz`, `ror`, `sin8`, `mac(acc, x, y)` and `dot8(acc, x, y)`. DOT8 uses four signed byte pairs with a wrapping 32-bit accumulator. The benchmark Fox programs spell out the loops instead of invoking a dot intrinsic.

## B32 调用约定 / Calling convention

| 寄存器 | 约定 / Contract |
|---|---|
| r0 | 恒为 0 / hardwired zero |
| r1…r4 | 依次传参，r1 返回 / up to four arguments, result in r1 |
| r1…r8, r14 | 调用者保存 / volatile, including the optional frame-pointer alias |
| r9…r12 | 被调者保存 / preserved when used by a returning callee |
| r13 | SP，自 0x4000 向低地址生长 / fixed within one frame, 16-byte alignment |
| r15 | LR，非叶函数保存 / return link saved by non-leaf callees |

Arguments are evaluated before ABI moves. Each function reserves local arrays, spill slots and saved registers in one frame. The compiler rejects known call chains exceeding available memory. Recursion gives an unknown static peak, recorded as `null`. A frame checks the static boundary **before** decrementing SP. Failure executes TRAP. The program is bare metal, with a single stack and no protection from arbitrary assembly.

[分配器](../site/fox2-regs.js)建立基本块与活跃变量干涉图，把固定的调用寄存器也加入约束。优先合并拷贝，寄存器不足时为溢出分配栈槽并保留 r6…r8 作临时寄存器。栈帧按 16 字节对齐。递归每次分配前都先检查空间。主入口无需向宿主恢复被调者寄存器，B32 用停机结束程序。

## 何时能使用 DOT8 / Optimization boundaries

| 标志 / Flag | 生成策略 / Policy |
|---|---|
| default | Prove bounds and alignment, pack eligible groups, unroll small outer loops or tile four independent outputs. |
| `--compact` | Retain outer loops and avoid leaf inlining. Inner signed reductions can still use DOT8. |
| `--scalar` | Disable automatic DOT8. Eligible arithmetic can use MAC, including four-column tiles. Explicit intrinsics remain explicit. |
| `--no-opt` | Keep type checking, constant evaluation, ABI and register allocation. Disable structural loop rewrites, load reuse and store forwarding. |

[循环分析](../site/fox2-loops.js)要求可识别的从 0 开始、步长 1 的计数循环，循环体不能额外修改计数器。识别 32 位局部累加器上的两个连续 `i8` 数组乘积。对齐的四路向量路径内层最多 128 项，其他归约优化最多 64 项，证明两个输入的边界和起点对齐后才合并，剩余 1…3 项走标量路径。达不到条件就保留标量运算或普通循环。四列分块还要求独立、连续的输出和一份可共享的输入。当前这些规则只覆盖部分写法。

The [type checker](../site/fox2-check.js), [lowering](../site/fox2.js) and allocator share source locations. No optimized path depends on the sample name. Unrolling trades instruction memory for fewer branches and loads. Register pressure and code size can outweigh those savings in other programs. The compiler emits no floating-point, GPU or network-specific escape.

## 实测 / Measured on the B32 model

| Mode | Decision mean | Race total | Race code B | Matrix kernel | Matrix total | Matrix code B |
|---|---:|---:|---:|---:|---:|---:|
| V6.6 MAC | 1,490.73 | 779,407 | 2,164 | 332,931 | 349,327 | 148 |
| V6.6 DOT8 | 550.73 | 332,907 | 2,164 | 87,171 | 103,567 | 148 |
| Tuned DOT8 | 377.73 | 250,732 | 2,508 | 40,035 | 56,431 | 432 |
| Fox plain | 5,054.05 | 2,507,174 | 2,460 | 838,981 | 877,911 | 364 |
| Fox scalar | 1,448.73 | 776,018 | 2,272 | 150,753 | 167,155 | 1,356 |
| Fox compact | 584.73 | 370,852 | 2,096 | 59,490 | 75,892 | 280 |
| **Fox fast** | **380.73** | **268,718** | **2,708** | **40,161** | **56,563** | **492** |

- 赛车用同一份 272 字节的权重与偏置。每次计时从特征提取前的调用到按键选择后返回。总计 180,847 拍，对照 179,422 拍。差值 1,425 除以 475，恰好每次 3 拍。完整程序差 17,986 拍，其中 16,561 拍发生在推理窗口之外。总计含启动和最后一次 SHOW，排除上传、绘制、显示和主机调度。
- Matrix timing measures the signed 32 × 32 kernel. The CPU generates A and transposed B using the same seed (13) and high byte of each 32-bit LCG state. Both timed loops include address generation, loads, stores and loop control. The total covers initialization through HLT. Fox fast and the tuned control both retire 8,192 DOT8s, 10,240 loads and 20,480 stall clocks for the complete program. Fox stores its elapsed duration in SRAM, while hand assembly leaves it in r12.
- The difference is `100 × (Fox / control − 1)` using unrounded counts. For the two kernels, Fox fast needs 30.87% and 53.93% fewer clocks than the original DOT8 programs. Against the newly tuned controls it uses 0.79% and 0.31% more. Neither fast build spills. See [stats](../generated/fox2-stats.json). These comparisons describe the named inputs and model only.
- 计时用两次读取 CYCLES 的差再减一，排除计数器读取自身。用[提交记录](../site/fox2-profile.js)核对每次采样。两种模式的 CPU 调度差异不会自动改变 GPU 的 21,084,512 拍绘图时间。实际 FPGA 频率、功耗和帧率还没有实测。

[![按格子查看矩阵结果 · Inspect every signed dot product](../docs/images/fox2-matrix.png)](https://liduo111.github.io/Bitfox8/?lab=fox2&example=matrix&v=7.0.0)

## 复验与文件 / Reproduce

```sh
node sim/fox2-check.cjs
node sim/fox2-cli.cjs
node sim/fox2-random.cjs --stress
node sim/fox2-bench.cjs --video
node sim/fox2-timeline.cjs generated/fox2-timeline.json
python sim/fox2-ui.py
python scripts/benchmarks.py
python scripts/cartridges.py
```

[性能页](https://liduo111.github.io/Bitfox8/?lab=fox2&tab=compare&v=7.0.0)默认显示版本自带的回归数据。**本机复测** 会重编原始快速版和两份手写 DOT8 对照，核对状态与周期。矩阵还会重测动态缓冲区。修改过的源码只影响当前运行。矩阵格子里的分组和用实际输入重新计算，整格结果读取 SRAM。

### 少算一行，为什么会更慢？ / The cost of alignment

把 `N` 改成 31 后，一行 INT8 占 31 字节。第二行从第 31 字节开始，普通循环无法保证每行都对齐到四字节。编译器会选标量路径。打开[补零程序](../experiments/fox2/pad31.fox2)可以测试同一个问题的另一种布局。两组输入仍各有 961 个有效字节，最后一行和一列显式填零，随机数生成器只对有效位置推进。比较结果时只取左上角 31 × 31。

| 31 × 31, seed 13 | 紧密 / Dense | 补零 / Padded |
|---|---:|---:|
| 行跨度 / INT8 row stride | 31 | 32 |
| 数组字节总数 / Array bytes | 5,766 | 6,144 |
| 程序字节 / Code bytes | 560 | 596 |
| DOT8 | 0 | 8,192 |
| 读取指令 / Loads | 59,582 | 10,240 |
| 计算周期 / Kernel clocks | 191,335 | 40,161 |
| 其他周期 / Other clocks | 15,394 | 19,837 |
| 完整程序 / Total clocks | 206,729 | **59,998** |

This source-level choice trades 378 more bytes of array elements for aligned DOT8 instructions and four-column blocking. Even including extra initialization, the full program achieves a **3.45× speedup** in CPU clocks on this input. The intentionally added arithmetic on zeros is included. The generator writes the desired layout directly. Converting existing dense buffers would add a copy cost. This measurement does not predict speedups on arbitrary shapes.

从[基准包](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-benchmarks.zip)的 `layout` 目录依次打开 `dense31.fox2` 和 `pad31.fox2`，点 **继续**。也可以在工程目录运行 `node experiments/fox2/layout.cjs`。[独立整数计算](../experiments/fox2/layout.cjs)逐项检查 16 组输入、结果和所有补零区域。两个程序都直接生成所需布局，已有数据重新打包的额外复制时间没有计入。

### 时间差在哪里 / Where the clocks go

下载[逐帧表](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-updates.csv)。第一行只初始化。第 31 次更新对应第 30 次决策，增压得分为 −32,812。对比 `fast_decision` 与 `tuned_decision`，这次多 3 拍，475 次全部如此。`fast_update` 与 `tuned_update` 包含决策和本次游戏逻辑，不能把两列再次相加。整场多出的 17,986 拍里，决策占 1,425 拍，其余 16,561 拍用在初始化和决策之外的更新逻辑。

The [store table](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-stores.csv) includes the seven fixed builds and dynamic cartridge 21. Row and column start at zero. Each time is the store retirement clock relative to the first CYCLES read. The first output appears at clock 88 in the old DOT8 loop, 154 in the tuned version, 156 in Fox fast and 520 with buffers. Blocking four columns delays the first result but lets the kernel reuse loads. Compare the final stores at 87,167, 40,030, 40,156 and 43,173. The two tables also ship inside the [kit](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-benchmarks.zip) as `ridge/updates.csv` and `matrix/stores.csv`. [Python](../scripts/benchmarks.py) recomputes the signed actions and products from the extracted data and the original seed.

The [full suite](../sim/fox2-bench.cjs) checks all seven builds against the driver reference, four additional manual-input scripts and an independent matrix reference. The optional video pass checks every GPU frame and PCM block. [Icarus](../sim/b32-cross.svh) independently executes the four compiled examples. The [timeline](../sim/fox2-timeline.cjs) records store retirements for three implementations. Run `python sim/fox2-demo.py` with Pillow, NumPy, imageio-ffmpeg and a Chinese font to encode the 32-second replay. Its three heatmaps share one clock scale, slowed around the last 126 clocks separating the two leaders.

[Logs · 日志](../reports/fox2-video.log) · [Icarus](../reports/fox2-cross.log) · [Stress](../reports/fox2-stress.log) · [UI](../reports/fox2-ui.log) · [Benchmark kit](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-benchmarks.zip)
