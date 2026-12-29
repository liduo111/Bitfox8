# FoxBLAS · FoxNN · G7 profiler / 计算库和性能分析

[检查误判 / Inspect a miss](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=classify&tab=profile&v=7.4.0) · [实测调优 / Tune](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=dense&tab=profile&v=7.4.0) · [B32 调度 / Launch](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=mlp&tab=profile&v=7.4.0) · [离线 SDK](https://github.com/liduo111/Bitfox8/releases/download/v7.4.0/Bitfox8-V7.4-fox-compute.zip)

## 先看三次实验 / Try three experiments

1. **找出认错的一张图。** 点「下一处误判」，查看输入的 8×8 像素、标签、十个分数和写入的时间戳。G7 跑完 2,000 张合成图，1,984 张分类正确。换成中间结果写回再读取的程序，20,000 个分数与 2,000 个预测全部相同，时间戳会变化。16 次误判源于模型在这批样本上的表现。
2. **给不规则矩阵调优。** 在「全连接」里点「实测调优」，展开候选表。默认 63 个样本、61 个输入、51 个输出，三组驻留的含搬运时间最短。修改维度或精度后重新测量。生成和调优都会使用当前尺寸的标准源码，保留手工改动请先导出 Fox 文件。
3. **让 CPU 调度。** 在两层网络中点「B32 联跑」。B32 装载 G7 程序并执行两次，每次读回首字并停在 `SHOW`，外部测试端核对其余结果，最后释放。默认 BF16 网络的两次 B32 计时分别为 6,634 和 4,072 拍，每次已包含 3,953 拍 G7 执行。

The browser edits generated Fox source and compiles it to G7 instructions. The host packs inputs, drives the simulated registers, reads memory and draws the result. Matrix arithmetic, bias, activation, reduction and class selection all execute on the simulated chip. The classifier has a separate masked implementation for a final group with fewer than eight images.

## 离线复现 / Reproduce offline

Run from the source tree or the extracted Fox Compute SDK with Node.js 22 or later. No package installation is needed. The SDK contains the prebuilt Verilog model, inputs, compiler and command-line tests.

```sh
node tools/foxlab.cjs classify --split
node tools/foxlab.cjs classify --b32 -o generated/digits
node tools/foxlab.cjs dense --tune total -o generated/dense
node tools/foxlab.cjs mlp --tune total --b32 -o generated/mlp
node tools/fox3.cjs run generated/mlp.host.fox3 --host --input generated/mlp.input.bin
node tools/foxlab.cjs dot --waves 3 -o generated/dot
```

把以下内容保存为 `job.json`，执行 `node tools/foxlab.cjs gemm --job job.json --tune cold --b32 -o generated/tiny`。四个读回值应为 `[58,64,139,154]`。省略 `data` 时使用可重复的输入，`seed` 可改变生成序列。固定分类器使用随包权重和样本。

```json
{
  "options": {"m": 2, "n": 2, "k": 3, "type": "i8"},
  "data": {
    "a": [1, 2, 3, 4, 5, 6],
    "b": [7, 8, 9, 10, 11, 12]
  }
}
```

`-o` exports `.fox3`, `.g7`, `.bfg7`, packed `.input.bin`, physical `.raw.bin`, logical `.values.bin`, a `.json` report with instruction map and counters, and `.windows.csv`. With `--b32` it also writes a combined `.host.fox3` and CPU image `.bfx2`. Numeric output files use little-endian 32-bit words. The classifier's logical file contains just the predicted IDs. The raw file holds ten logits, a class ID and a clock stamp per sample.

## API · 以自己的张量运行

```js
const fs = require('node:fs')
const B = require('./site/fox-blas.js')
const C = require('./site/fox-compute.js')
const model = new WebAssembly.Module(fs.readFileSync('generated/bitfox.wasm'))
const ctx = C.attach(new WebAssembly.Instance(model).exports)
const p = B.gemm({m: 2, n: 2, k: 3, type: 'i8'})
const data = {a: [1, 2, 3, 4, 5, 6], b: [7, 8, 9, 10, 11, 12]}
const job = B.bind(ctx, p, data)
console.log(Array.from(job.run().values))  // [58, 64, 139, 154]
job.update({...data, a: [0, 0, 0, 1, 2, 3]})
job.enqueue()
console.log(ctx.wait()[0].cached)         // true
console.log(Array.from(job.read()))       // [0, 0, 58, 64]
job.free()
```

`bind` allocates a relocatable workspace. Independent bindings can share one queue. Wait before changing data or freeing a queued buffer. `ctx.wait()` drains pending submissions in order. Program reuse requires identical code, wave count and execution budget. Multiple buffers share 256 KiB of XMEM. The allocator rounds each up to 256 bytes. The device runs one kernel at a time.

对单次隔离测量，用 `G7Host.attach(exports)` 创建独立实例 `g`，再调用 `FoxBLAS.measure(g, plan, data, {capture: 19})`。返回值包括 `values`、`raw`、`stats`、`profile` 和 `record`。独立测量会复位设备，需与队列使用不同的 WebAssembly 实例。

| Plan | Inputs in row-major order | Device operation |
|---|---|---|
| `FoxBLAS.vector({op,n,alpha})` | `x[n]`, also `y[n]` for AXPY and DOT | FP32 `axpy`, `scal`, `dot`, `asum`. DOT and ASUM finish on G7 with cross-wave scratch and six lane shuffles. |
| `FoxBLAS.gemm({m,n,k,type})` | `a[m,k]`, `b[k,n]`, optional `c[m,n]` and `bias[n]` | `activation(alpha × A × B + beta × C + bias)`. Defaults are `alpha=1`, `beta=0`, `bias=false`, `activation='none'`. |
| `FoxNN.dense({samples,inputs,outputs,type})` | `a[samples,inputs]`, `b[outputs,inputs]`, `bias[outputs]` | Transposed weight storage, bias and ReLU by default. |
| `FoxNN.mlp({samples,inputs,hidden,outputs,type})` | `x[samples,inputs]`, `w1[hidden,inputs]`, `w2[outputs,hidden]`, `b1[hidden]`, `b2[outputs]` | Two linear layers with a quantized or narrowed hidden ReLU. Returns unnormalized logits. |
| `FoxNN.classifier({aligned,fused,waves})` | `FoxNN.classify(g, plan, model, images)` | Fixed 64 → 24 → 10 network, 1–2,000 images. Zero image returns ID 10, equal scores choose the smallest ID. |

- GEMM supports `batch`, `sharedB`, `transposeA` and `transposeB`. Batch data is concatenated. A shared B and the bias vector are stored once. Transpose flags describe the physical input order. Set `bias:true` to read the bias vector and supply C whenever `beta` is nonzero. `activation:'relu'` clamps negative results. Operands use `i8`, `fp16` or `bf16`. Integer accumulation wraps in INT32. Floating point narrows input values, accumulates in FP32 in increasing K order and keeps FP32 bias and output. The beta update uses FMA.
- 通用矩阵按 8×8 分块，自动补齐末行和末列。`unpack` 去除填充并恢复行优先顺序。每块 K 面板容纳 128 个 INT8 或 64 个半精度数。`resident` 在片上保留最多两个 K 面板，必要时将列分段。`stream` 逐段累加更长的 K。`tuned` 复用 128³ 无后处理、单批量专用内核。`auto` 根据形状选择初始策略。程序最多 256 条指令，布局会检查输入、临时空间、输出和 16 字节保护区。
- MLP inputs are limited to 128 INT8 or 64 mixed-precision features, up to 64 hidden units, and at most 128 combined hidden and output units after rounding both dimensions up to eight. XMEM and code limits still apply. For INT8, `shift` defaults to 9 and ranges from 0 to 30. For a positive shift, add half a unit before the arithmetic right shift, then clamp to 0–127. Mixed precision converts the hidden FP32 activation back to the selected input format on G7. Two lane permutations and byte packing feed layer two. No host arithmetic is inserted between layers.

## 调优和公平比较 / Reading the measurements

`FoxBLAS.tune(g, opts, data, {objective:'total'})` measures applicable GEMM schedules at one to four waves. `FoxNN.tuneMLP` takes the same form with the MLP options. The browser optimizes `total`. The CLI also accepts `--tune cycles` and `--tune cold` for GEMM, dense and MLP. Each candidate must agree on every logical output bit. The selected run minimizes the chosen count, with cold time as a tie breaker. Search cost is excluded from a single launch. Reuse a measured plan for repeated calls. Floating reductions have a wave-dependent sum order and are outside this search.

| Workload · 4 waves | Core, split → fused | With input and output | Cold | XMEM bytes during kernel |
|---|---:|---:|---:|---:|
| 63 × 61 → 51 dense, INT8 | 3,136 → 1,947 | 4,553 → 3,365 | 4,811 → 3,605 | 52,480 → 23,808 |
| 63 × 61 → 51 dense, FP16 | 16,806 → 15,689 | 18,708 → 17,589 | 18,972 → 17,835 | 60,160 → 31,488 |
| 31 × 39 → 23 → 24 MLP, BF16 | 4,184 → 3,953 | 4,754 → 4,526 | 5,612 → 5,300 | 15,616 → 9,472 |
| 2,000 images, aligned INT8 | 45,541 → **30,142** | 59,810 → **44,411** | 60,782 → **45,299** | 610,544 → **226,544** |

对照程序在同一个内核内写出中间结果、执行 `fence` 再读回，避免额外启动开销。分类器省去 2,000 × 24 × 4 字节的一次写和一次读，共 384,000 字节。核心时间比为 1.511×，含传输为 1.347×。这是同一版里对中间结果去向的实验。对比[已融合的 V7.1](../reports/fox3.csv)，同一批图的核心时间为 36,346 → 32,375 拍，若启用整组检查则为 30,142 拍，较 V7.1 减少 17.1%。`aligned:true` 在芯片内验证样本数能否被 8 整除，通用模式保留尾部掩码。

The two new instructions `ROA` (0x38) and `ROB` (0x39) bring G7 to 89 opcodes. Fox exposes `row_or_a(group)` and `row_or_b(group)`. A tile fill maintains the bitwise OR of all loaded bytes in each row, including any padding. The first part replaces the summary, later parts extend it. A row read broadcasts the unsigned byte to eight lanes, with inactive rows forced to zero. This preserves the classifier's blank-image and pixel-range checks without scanning each piece again. Missing groups, malformed fields and overlapping fills follow the tile validation and hazard rules.

[完整测试表 / All cases](../reports/libraries.csv) · [调优 / Candidates](../reports/library-tuning.csv) · [B32 调用 / Host counters](../reports/library-host.csv)

`cycles` counts active G7 clocks. `total` adds input, submission and output. `cold` adds GPU code upload. B32 timing is a separate interval that includes G7 execution and excludes external data transfers. Initial loading of B32 and the final release are separate columns. XMEM counts use 16 bytes per accepted read or write. This is port traffic, including masked beats. The host time to compile, pack and simulate is outside these counters.

## 读性能图 / Profiling a complete launch

点「性能分析」，拖动时间窗口，切换「运算输入拍」「候选等待拍」和「发射次数」。点击源码热点定位原语句，点「机器码」可以继续追到指令。时间轴按实际运行长度合并为最多 128 个区间。逐拍记录可容纳 32,768 拍，超长程序仍保留所有区间、全部指令地址与各组的完整计数。

Capture bit 16 enables a simulation observer. Each clock belongs to one of `issued`, `sleep` (no ready wave) or `blocked` (a candidate was selected but did not issue). Arithmetic feeds, memory and writeback can overlap. The feed counts attributed to a source line represent work initiated there. They cannot be added together to infer elapsed time. `overlap` counts clocks with both an arithmetic feed and a memory transfer. `gap` counts clocks without issue, arithmetic feed or memory transfer. A pending writeback can still occur. CSV windows preserve counts, including the shorter final interval. JSON also preserves PC, source line and per-wave issues.

## 验证与边界 / Verification and limits

```sh
node sim/library-check.cjs --stress
node sim/library-host.cjs
node sim/foxlab-cli.cjs
```

The test oracle works from the unpadded user tensors and independently implements rounding, matrix indexing, quantization and reduction order. The stress run covers 229,808 compared words, 12,980 checked bytes of generic hidden activations and 182 complete profiles spanning 891,989 clocks. The B32 test changes inputs between calls, overwrites old outputs and checks 61,440 words across six workloads. The source repository also runs `python reproduce.py --rebuild --g7-only --browser` to rebuild the RTL model, replay jobs through native Verilator ports and exercise the UI. The 32 library replays compare 140,032 physical output words, clock counters, activation packets and profile bins.

在完整源码仓库使用 `python scripts/area.py --floating` 重跑 XC7 单独综合。G7 估算为 95,960 个逻辑单元，比 V7.3 增加 1,406 个，仍为 356 个 DSP48E1 和 32 个 RAMB36E1。上层模块包含下层电路，不可叠加。这里的性能来自 RTL 仿真，未给出实板频率、功耗或布线结果。库实现了上表的运算子集，适合小型推理实验，不提供 CUDA 二进制兼容或训练框架。

[RTL replay](https://github.com/liduo111/Bitfox8/blob/v7.4.0/reports/libraries-native.log) · [Synthesis](https://github.com/liduo111/Bitfox8/blob/v7.4.0/reports/xc7-libraries.txt) · [Source](https://github.com/liduo111/Bitfox8/tree/v7.4.0/site)
