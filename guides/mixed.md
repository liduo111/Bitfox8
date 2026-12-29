# Mixed precision · 16 位输入，32 位累加

[FP16](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=mixed&tab=profile) · [BF16](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=bfloat&tab=profile) · [Fox](../site/mixed.fox3) · [RTL](../rtl/bf_g7_fp.v) · [CSV](../reports/mixed.csv)

## 从一个元素开始 / Follow one result

点击热图中的一个位置。C[i, j] 是 A 第 i 行与转置后的 B 第 j 行依次做 128 次融合乘加的结果。每步把两个短格式输入精确扩展成 FP32，乘积加上旧的 FP32 累加值，再舍入一次。到第 64 项时，中间值直接留在向量寄存器。点「显示误差」后橙色表示结果偏高，蓝色表示偏低。两张图各自按最大绝对值缩放。

[![Signed error on a mixed precision product](../docs/images/mixed-error.png)](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=mixed&tab=profile)

The status line compares raw output bits against the prescribed order using the same quantized inputs. The heatmap compares those outputs to a different reference using the original unquantized binary32 inputs with double-precision accumulation. Thus all 16,384 outputs can match the instruction contract while still showing quantization error. Recompile with edits to see which outputs change.

| Storage | Exponent | Fraction | Relative L2 error | Max absolute error |
|---|---:|---:|---:|---:|
| Binary16 | 5 | 10 | 0.0259504% | 0.0130650 |
| Bfloat16 | 8 | 7 | 0.211804% | 0.0752449 |

本组样本刻意限制了指数范围，FP16 的有效位较多。BF16 指数范围更宽。上述误差只针对这个固定输入分布。相对 L2 取误差矩阵与参考矩阵的二范数之比。

## Fox and ISA / 高级语言与指令

~~~c
// Fresh 8 x 8 result. Each row has 64 short inputs.
tile_a(0, 8, 0, 128);
tile_b(1024, 8, 0, 128);
f32 sum = hmm(0, 0, 64);
storef(2048, sum, 32);
~~~

| Fox expression | Opcode | Meaning |
|---|---|---|
| pack_f16(x,y), pack_bf16(x,y) | 60 VPKH, 61 VPKB | Two f32 vectors → v32. Lane x occupies bits 15…0, y occupies 31…16 |
| low_f16(v), high_f16(v) | 62 VLOH, 63 VHIH | Extract and widen one half of each lane |
| low_bf16(v), high_bf16(v) | 64 VLOB, 65 VHIB | Same layout, bfloat16 |
| hmm(a,b,k), bmm(a,b,k) | 68 HMM, 6A BMM | Fresh FP32 tile starting at positive zero |
| hmma(c,a,b,k), bmma(c,a,b,k) | 69 HMMA, 6B BMMA | Seed the tile from c. Machine encoding uses the old destination |

Opcodes are in hex. Source groups are scalar registers in the range 0…15. K is a compile-time count of **elements** in 1…64. Each bank has eight rows per group. An incomplete final group supplies zero for missing rows. The row pitch is a multiple of eight bytes from 8 to 128 and must cover 2 × K bytes. A fill starts at a 16-byte boundary and transfers a whole number of 16-byte beats. Pad the last row if necessary. Invalid, unloaded or undersized groups trigger fault 6. Vector zero cannot be a destination.

[转换单元](../rtl/bf_g7_convert.v)对有限值采用最近偶数舍入，支持次正规数、正负零和无穷大。NaN 规范化为 7E00、7FC0 或 7FC00000。若要把 CPU 数据放进共享内存，可用 [Half.pair](../site/half.js) 将相邻两个元素装成一个小端字。设备端用独立 RTL 执行转换。短格式本身只承担存储和矩阵输入。

## Scheduling and counts / 调度与计时

The matrix extension **shares** sixteen [FP32 lanes](../rtl/bf_g7_fp_lane.v). Each cycle broadcasts two A rows and eight B rows. Four consecutive clocks cover all 64 outputs for one K. The result returns exactly when the same pair of rows next needs its accumulator. Only the last four groups write the architectural vector. An independent tile can start its synchronous memory read during the previous tile's last beat. A pending destination blocks its own wave. Disjoint SRAM fills can still proceed. The scoreboard protects both operand groups, vector writeback and the single memory read path.

两个 128×128 输入各按 K 分成两个连续的 128×64 面板。A 从字节 0 开始，转置的 B 从 32,768 开始，FP32 输出从 65,536 开始。按左上、左下、右下、右上的顺序计算四块，复用下半块 A。先搬第一组 B，计算第一列分块时预取余下七组。两个格式都采用相同的访问顺序。

| Active waves | Core | Including I/O | Cold | Reads during compute / 5,120 | Useful beats / core |
|---:|---:|---:|---:|---:|---:|
| 1 | 141,414 | 149,692 | 150,214 | 0 | 92.69% |
| 2 | 133,200 | 141,478 | 142,000 | 3,409 | 98.40% |
| **3** | **132,653** | **140,929** | **141,451** | **4,035** | **98.81%** |
| 4 | 132,969 | 141,247 | 141,769 | 3,814 | 98.57% |

Each row performs 128³ FMAs across 512 instructions and 131,072 matrix feed beats. Utilization counts feed clocks divided by core clocks. I/O includes a fresh input upload, launch and polling, and result readback. Cold adds 522 program clocks. Host data generation, compiler time and visualization are excluded. On this workload the fourth wave overlaps fewer operand reads. Changing the layout or K can change the best launch.

G7 word 48 advertises capability bits 16…18 for FP32, FP16 and BF16. Words 49…51 retain total floating feeds, floating vector writebacks and explicit VFMA instructions. Words 52…54 report matrix feeds, instructions and concurrent read grants. The event word's bit 30 marks an active mixed feed. The trace viewer stores the first 32,768 event clocks, independently of the complete run counters. The [signed error view](../site/mixed-runs.js) always reads the completed output SRAM.

[XC7 独立综合](../reports/xc7-mixed.txt)估算 G7 使用 94,554 个逻辑单元、356 个 DSP48E1 和 32 个 RAMB36E1。共享流水线使 DSP 数量和 V7.2 相同。各级报告互相包含，不能相加。还没有指定器件的布局布线、时钟频率或功耗测量。

## Reproduce / 复验

~~~sh
node tools/fox3.cjs build site/mixed.fox3 -o generated/mixed
node sim/mixed-check.cjs --stress
python reproduce.py --rebuild --g7-only --browser
python scripts/area.py --floating
~~~

The [standalone conversion bench](../sim/convert.sv) covers both complete 16-bit domains and neighbors of rounding boundaries. The [system tests](../sim/mixed-check.cjs) exercise every K, poisoned padding, odd heights, seeds, specials, back-to-back tags and watchdog recovery. Small products and sampled full-length dots use an independent arbitrary-precision FMA. A separate [Verilator host](../sim/nativeg7.cpp) checks 28 packets including every output, guard words and exact timing. The SDK runs software and synthesized-model checks after extraction. The hardware rebuild additionally requires the tools in [verification](verification.md).
