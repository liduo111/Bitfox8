# Fox 2.0 · B32 运行库与实验 / Runtime guide

V7.0 adds seven [G7 host functions](g7.md) to `use fabric;`. [Dispatch](../site/dispatch.fox2) loads the vector program, overlaps B32 work with G7 and checks every result after DMA. Existing BFX2 controls keep their measured images.

[V6.9 · 第五个库 / Fifth module](fabric.md) · `use fabric;` transfers complete static arrays between B32 local RAM and the new 256 KiB aperture. [Batch inference](../site/batch.fox2) accepts host-provided images. 下文的画板仍使用六位按键接口，批量推理使用 AXI4 上传同一个模型。

[手写数字 · Draw](https://liduo111.github.io/Bitfox8/?lab=fox2&example=digits&v=7.0.0) · [内存碎片 · Heap](https://liduo111.github.io/Bitfox8/?lab=fox2&example=heap&phase=5&v=7.0.0) · [定点滤波 · Signal](https://liduo111.github.io/Bitfox8/?lab=fox2&example=signal&phase=110&v=7.0.0) · [矩阵 · Matrix](https://liduo111.github.io/Bitfox8/?lab=fox2&example=buffers&phase=4&v=7.0.0) · [编译器 · Compiler](fox2.md)

## 在浏览器里试一次 / Start with a drawing

1. 打开[手写数字](https://liduo111.github.io/Bitfox8/?lab=fox2&example=digits&sample=3&v=7.0.0)。直接在例图上画第一笔，例图会自动清空。用鼠标或手指把一个数字写在格子中央。可以分多笔书写，点 **撤销** 回退一笔。
2. 点 **识别**，观察十个整数分数中最高的一项。紫色柱子表示 24 个隐藏层输出，绿色横条标记获胜类别。分数可以为负，零刻度在中间。空白输入会得到单独的空白标记。手写潦草或位置偏移时可能认错。
3. 选 **标量**，保留同一个输入，观察耗时和 DOT8 计数。切回 **快速** 后点 **看 DOT8**，再按 **单指令**。这里的乘法由 [B32](../rtl/bitfox32.v) 完成。网页负责送入按键值、读回寄存器与 SRAM、绘制仪表。
4. 点 **↓ 输入** 保存 `pixels.bin`。电脑键盘也可以操作画板，方向键移动，空格点亮，Delete 擦除，Enter 识别。触控设备点 **源码** 可以查看编辑器。

[![从灰度画板送入 B32 的输入和有符号分类分数 · Sketch input and raw B32 scores](../docs/images/runtime-prediction.png)](https://liduo111.github.io/Bitfox8/?lab=fox2&example=digits&v=7.0.0)

Draw over an example to start a new sketch. **识别** classifies, **清空** clears and **撤销** undoes the last stroke. Keys work on the focused canvas. The green row is the largest signed output. The bars are integer logits, so their lengths do not represent probabilities. Low-quality, shifted or unfamiliar writing can produce a wrong answer. An empty input returns sentinel 10. Try the same input with **标量** and **快速**, or save the bytes with **↓ 输入** to run the command below. Press **看 DOT8** to stop before the first four-lane operation that actually executes.

### 命令行 / CLI

Run in the project root with Node.js 20+. The bundled model and libraries work offline. 直接运行源程序即可。最后一条命令使用你在画板上导出的输入文件。

~~~sh
node tools/fox.cjs run site/heap.fox2 --frames 5 --profile
node tools/fox.cjs run site/buffers.fox2 --frames 7 --profile
node tools/fox.cjs run site/signal.fox2 --frames 130 --json
node tools/fox.cjs compile site/digits.fox2 -o generated/digits.bfx2 --asm generated/digits.b32 --map generated/digits.map.json
node tools/fox.cjs run site/digits.fox2 --frames 2 --profile
node tools/fox.cjs run site/digits.fox2 --keys pixels.bin --profile
~~~

`--frames` sets a dispatch limit. Stopping at SHOW preserves memory, registers and PC. One more dispatch after the final SHOW reaches HLT. `--keys` accepts a raw sequence of 1…9,999 bytes. Each must fit 0…63. It supplies one pressed-input value per dispatch, then zero. Its default dispatch limit is file length plus one. It cannot be combined with `--held`. An explicit `--frames` can shorten or extend a replay. The CLI prints typed variables and runtime metadata for a source build. A bare BFX2 only contains the program and header. The browser can restore the view of a bundled fast image by comparing every instruction and the entry PC.

`--profile` 按每批最多 64 条指令读取提交记录。`--json` 提供 `runtime.heap`、`runtime.scheduler`、变量与寄存器。输入为源码且开启统计时还会提供 `profile.functionClocks`。纯 BFX2 文件没有源码映射。工作台对内置快速版逐字核对机器码和入口，相同的程序即使改名也能显示运行面板。要直接调试库文件，请装入 `.fox2` 源码。

## 一次推理是怎样完成的 / A full inference

The [Fox program](../site/digits.fox2) schedules `task_scan` before `task_infer`. With no external stream it uses the built-in 7 and finishes at the first tick. With bit 5 of KEY set at launch, it waits for 64 row-major gray levels. The first byte of a sketch file is 32, followed by 64 bytes in 0…63. The trigger and each pixel use the regular input interface. At tick 65 the last pixel is stored before the inference task runs. Both modes execute all network math in B32 machine code. The next dispatch halts.

启动标记和 64 个像素通过原来的六位输入线进入。画板开始识别时冻结这一份输入，接下来每一次调度使用一个像素。每行八个像素，从左上到右下。主机没有把特征、预测结果或隐藏层直接写进 CPU 内存。没有接画板时，程序可以自行运行内置的 7。

| 输入 7，外部输入模式 / External sample 7 | 推理周期 / Kernel | 总周期 / Total | DOT8 | 代码字节 / Code bytes |
|---|---:|---:|---:|---:|
| 快速 / Fast | 3,608 | 11,669 | 444 | 6,828 |
| 紧凑 / Compact | 3,608 | 11,669 | 444 | 6,828 |
| 标量 / Scalar | 11,600 | 19,661 | 0 | 7,620 |
| 关闭优化 / Plain | 42,411 | 52,894 | 0 | 6,980 |

- [Training](../experiments/digits/train.py) uses 10,000 synthetic grayscale digits generated from original stroke paths. Training uses Adam, 36 epochs and batches of 100. The NumPy training program is separate from the inference application. The model is a dense 64 → 24 → 10 network with signed INT8 weights, INT32 biases and sums. Hidden values use `clamp((sum + 256) >> 9, 0, 127)`. Ties in the output keep the first class. There are 1,776 products per nonblank prediction, four per DOT8 in fast mode.
- 训练只使用自制笔画。训练集和测试集采用不同的随机种子，测试集沿用同一个笔画生成器。模型在训练集上确定量化比例，在 [2,000 张独立生成的测试图](../experiments/digits/test.bin)上识别正确 **1,984 张**。这个结果只说明对该生成器的适应程度，不能外推到真实手写数据。
- The [test set](../experiments/digits/test.bin) is 2,000 records of 64 bytes each, ordered by class with 200 records per class. The [confusion matrix](../generated/fox2-digits.json) has true classes on rows and predicted classes on columns. The [full check](../sim/fox2-digits.cjs) streams every test record to B32 and compares all 24 hidden outputs and 10 scores against separate scalar code. Model errors and processor errors are counted separately. The 16 misclassifications also agree with the scalar evaluation.
- 使用 `python experiments/digits/train.py` 可重新训练并核对所有文件。本次记录使用 NumPy 2.1.3。不同数学库可能导致浮点训练结果不同。常规复测使用已提交的定点权重和测试图，不需要 NumPy。`--write` 会替换权重、测试集和 Fox 源码末尾的表格，重新训练后先核对变化，再更新实测记录。

## 运行库怎样进芯片 / From imports to machine code

~~~c
use memory(512);
use tensor;

i32 result;

void main() {
    u32 a = alloc(5);
    u32 b = alloc(5);
    if (!a || !b) trap();
    fill(a, 0, 5, 3);
    fill(b, 0, 5, 0xfe);
    result = dot_i8(a, b, 5, 10);
    if (mem_error() != MEM_OK) trap();
    free(a);
    free(b);
}
~~~

This returns −20. Four pairs are processed together, followed by one scalar product. The initial sum is 10 and `0xfe` represents −2. 可以把这段代码粘进空白程序并编译，打开 **内存**，查看 `result` 的有符号值。检查计算结果时也检查错误码，因为零本身就是合法的点积结果。

- Put `use` clauses before other declarations. The [linker](../site/fox2-link.js) accepts four bundled modules. `tensor` pulls in `memory` and `math`. The default heap size is 4,096 bytes. Specify a capacity only on `memory`. With imports, `__fx_` is reserved for internal data and functions. Duplicate definitions, unknown libraries and arbitrary paths are rejected.
- 库文件都是 Fox 源码。编译器为指定容量调整常量，按源码顺序生成任务分派函数，完成同一轮类型检查、寄存器分配与指令选择。只有能从 `main` 调用到的函数才会生成机器码。导入模块的静态数组和元数据仍会占用空间。装载过程没有改变 BFX2、AXI 寄存器或默认 8 位主机。
- Source maps include the module name and `fileLine` where applicable. The **标准库** tab shows the exact source used for that compilation, including task dispatch calls and heap capacity. Set a breakpoint inside a library or follow a trace entry. **看 DOT8** probes the retirement stream, resets the model and replays to the first observed DOT8 PC. The search is bounded by 512 SHOWs and a roughly four-million-clock budget. It can skip an unused earlier function. Seek on the timeline restarts and re-executes through the selected SHOW. No simulated result is patched in.

## 16 KiB 里怎样分配内存 / Buffer contract

[![Inspect two non-adjacent holes before the sixth SHOW](../docs/images/runtime-heap.png)](https://liduo111.github.io/Bitfox8/?lab=fox2&example=heap&phase=5&v=7.0.0)

在[第 5 步](https://liduo111.github.io/Bitfox8/?lab=fox2&example=heap&phase=5&v=7.0.0)，空闲的 384 字节分散在两个位置，分别有 256 和 128 字节。请求连续的 320 字节会得到 `MEM_FULL`。向右走一步，释放 C 后相邻的空隙合为 384 字节，下一次申请就能成功。第 8 步尝试使用 B 的旧句柄，内存复用后仍能拒绝这次写入。选中色块能查看前 64 字节，再点击 **定位 SRAM** 查看相应的地址。调试器能读到空闲区的旧字节，重新分配时 B32 会把整块清零。

The [allocator](../site/lib/memory.fox2) reserves 16…15,360 bytes in multiples of 16 in the existing private 16 KiB SRAM. Its 362 bytes of descriptors and counters plus any alignment, program globals and a downward-growing stack share that limit. The compiler checks the static layout, and stack guards check each frame at run time. Heap capacity is a compile-time limit. Buffer sizes and lifetimes are chosen by the running program.

A sorted list of at most 32 live blocks chooses the first suitable gap. Each block starts on a 16-byte boundary. Gaps between live blocks coalesce without moving the data. Bytes past the requested size are inaccessible via the public API. On reuse the whole rounded extent is zeroed. A nonzero `u32` handle contains a 26-bit generation and a six-bit slot number. Generation exhaustion refuses new allocations until a fresh launch. Handles catch stale references within a run. They do not give memory isolation against assembly or privileged access.

| 函数 / API | 约定 / Behavior |
|---|---|
| `alloc(n)`, `free(h)` | 申请的长度必须为正。Returns a handle, or zero on failure. Free returns 1 on success. |
| `resize(h,n)` | 原地调整，或先分配新块再复制。Always save the returned handle on success. On failure the old block remains valid. Growing a block zeroes newly visible bytes. Relocation needs space for both blocks. |
| `load8(h,p)`, `store8(h,p,x)` | 按字节寻址。An 8-bit read returns an unsigned byte. Cast with `i8(...)` for signed data. |
| `load32(h,p)`, `store32(h,p,x)` | 小端读写。Offset `p` is in bytes and must be divisible by four. |
| `fill(h,p,n,v)`, `copy(dst,src,n)` | 先检查完整范围。Fill uses the low byte. Copy starts at offset zero in both buffers. |
| `move(h,dst,src,n)` | 同一块内的重叠搬移。Destination and source are byte offsets. |
| `mem_size(h)`, `mem_used()`, `mem_free()` | 申请长度与实际占用。Size returns the requested length. Used and free count rounded storage. |
| `mem_live()`, `mem_peak()`, `mem_largest()` | 存活块数、峰值、最大空隙。Largest is the greatest contiguous free extent. |
| `mem_error()`, `mem_errors()` | 最近一次操作的错误码和累计错误次数。Check immediately after an operation, especially when zero is also a valid result. |

成功的分配和句柄检查会清除最近一次错误，计数器保留累计值。读失败返回 0，写失败不修改目标。The error codes are `MEM_OK` (0), `MEM_SIZE` (1), `MEM_FULL` (2), `MEM_HANDLES` (3), `MEM_STALE` (4), `MEM_RANGE` (5), `MEM_ALIGN` (6), `MEM_SHAPE` (7), `MEM_ALIAS` (8) and `MEM_GENERATION` (9). The inspector can observe a partially updated list at an instruction breakpoint. Use a SHOW boundary for a consistent snapshot.

## 同一矩阵，比较固定数组和动态缓冲区 / Matrix costs

[![动态矩阵和两种手写汇编 · Matrix comparison](../docs/images/runtime-comparison.png)](https://liduo111.github.io/Bitfox8/?lab=fox2&example=buffers&tab=compare&v=7.0.0)

[动态版](../site/buffers.fox2)顺序申请 A、转置的 B 和 C。输入各占 1,024 字节，输出是 1,024 个 32 位整数。第 4 次 SHOW 可以[点击热图](https://liduo111.github.io/Bitfox8/?lab=fox2&example=buffers&phase=4&v=7.0.0)，第 5 步释放输入后依旧可以导出相同的 CSV。第 6 步释放 C，再运行到停机。点 **性能对比 → 本机复测**，重新编译两份手写汇编、固定数组版和动态版，检查全部输入、输出和计时。

| 32 × 32 · INT8 → INT32 | 计算 / Kernel | 启动到停机 / Total | 代码 / Code bytes |
|---|---:|---:|---:|
| [手写四列分块 / Tuned assembly](../experiments/fox2/matrix-tiled.b32) | 40,035 | 56,431 | 432 |
| [Fox 固定数组 / Static](../site/matrix.fox2) | 40,161 | 56,563 | 492 |
| [Fox 动态缓冲 / Dynamic](../site/buffers.fox2) | 43,219 | 61,032 | 3,904 |
| Fox 动态紧凑版 / Dynamic compact | 76,437 | 102,542 | 3,680 |

For these inputs, dynamic buffers cost **7.61%** extra kernel clocks and **7.90%** extra total clocks compared to fixed Fox arrays. The dynamic kernel includes handle and dimension checks, generic addressing and calls. All three fast implementations execute 8,192 DOT8 operations. Code size excludes the 12-byte cartridge header. The library image includes the general path and diagnostics. Measured B32 cycles exclude the host compiler, upload and page rendering. These are CPU simulations with no FPGA frequency or power measurement.

[![运行库成本拆分 · Allocation and compute costs](../docs/images/runtime-timing.png)](https://liduo111.github.io/Bitfox8/?lab=fox2&example=buffers&v=7.0.0)

`profile.functionClocks` charges each interval from one retirement to the next to the instruction that ends it, starting from launch. In this program, the exclusive `alloc` body accounts for 2,760 clocks and `random_i8` for 14,442. The 43,219-clock matrix window uses two CYCLES reads minus one and includes its own helpers. Neither of those two other routines executes in this window. The remaining 611 clocks cover auxiliary calls outside the window, releases, SHOWs and control flow. The [record](../generated/fox2-runtime.json) contains the complete table and every SHOW point in the order `[cycles, used, live, largest, errors]`. Counting cycles up to the last SHOW gives 61,030. The final HLT brings the total to 61,032.

- [张量库](../site/lib/tensor.fox2)提供 `dot_i8(a,b,count,seed)` 和 `matmul_i8(dst,a,bt,depth)`。右矩阵按列连续存储。矩阵形状由两个输入的**申请长度**和深度推导，不含分配时的对齐填充。目标至少需要 `4 × rows × cols` 字节，不能与任一输入使用同一句柄。输入可以共享只读缓冲区。
- At depth 32 with a multiple of four columns, one row loop computes four outputs per group. Other shapes use a packed dot product on aligned spans, with scalar tails or scalar fallback. Explicit `dot8` in the library stays explicit even in **标量**, which disables automatic vectorization. The separate [ordinary-loop matrix](../site/matrix.fox2) is the scalar-vs-automatic-vectorization control.
- `bounded(x, limit)` checks an unsigned index against an exclusive constant bound in 1…16,384. An out-of-range dynamic value traps. For an unmodified `u32` local and an affine expression with a proven in-range, nonwrapping result, the compiler can reuse the checked range and shared scaled base. A possible write invalidates this proof. This intrinsic is available with library imports.
- 点[动态矩阵的第一条 DOT8](https://liduo111.github.io/Bitfox8/?lab=fox2&example=buffers&break=dot&v=7.0.0)。`tensor.fox2` 第 43 行对应的结果是 `61 × (−2) + 117 × 119 + (−72) × (−49) + 38 × 93 = 20,863`。单步后检查 r8，再选 **标准库** 里的 `memory.fox2` 查看分配过程。

## 协作任务和定点信号 / Cooperative scheduling and fixed point

[![采集、低通滤波和显示任务 · Q15 signal on a single B32](../docs/images/runtime-scope.png)](https://liduo111.github.io/Bitfox8/?lab=fox2&example=signal&phase=110&v=7.0.0)

[信号程序](../site/signal.fox2)只有一颗处理器。采集任务每两轮生成一次输入，滤波任务每轮查看有没有新数据，显示任务每四轮读取队列。三个任务在同一个 tick 内依照声明顺序运行。第 129 轮收齐 64 个样本，各任务分别被调用 64、127、33 次。滤波状态的绝对峰值是 18,547。退出时 64 字节的环形缓冲区已释放。整个程序用 62,057 拍，栈峰值 96 字节。

The [task library](../site/lib/tasks.fox2) discovers one to eight functions with the signature `u32 task_name(u32 step)`. `step` counts invocations of that task starting at zero. Returning zero permanently completes it for this launch. A positive value N requests its next invocation N **logical ticks** later. Each scheduler tick ends with one SHOW. A host dispatch resumes the program where it yielded. A tick may contain any number of CPU cycles.

- `run_tasks(limit)` returns 1 when all tasks finish, otherwise 0 after the requested tick budget. Call again to resume. `ticks()` counts completed scheduler ticks. `tasks_left()` counts unfinished tasks. `task_id()` is zero-based, or `0xffffffff` outside a task.
- 使用者负责让每次任务调用及时返回。任务状态可以放在全局变量或缓冲区，普通局部变量在函数返回后失效。任务内调用 `show()` 会暂停整个 CPU，嵌套调用调度器会触发异常。当前是单线程协作调度，没有抢占、独立进程栈、文件系统或内存保护。
- [Math](../site/lib/math.fox2) supplies `clamp`, `abs_sat`, `sat8`, `sat16`, `relu8`, `q15_mul`, `q15_add` and `q15_sub`. Q15 represents x as a signed 16-bit integer divided by 32,768. Products round to nearest with ties away from zero, then saturate. Addition and subtraction also saturate. For the low-pass filter, round each product separately before adding. The sequence starts with state zero.

~~~c
state = q15_add(q15_mul(state, 24576), q15_mul(x, 8192));
~~~

## 复核结果 / Reproduce the evidence

~~~sh
node sim/fox2-runtime.cjs --stress
node sim/fox2-runtime-replay.cjs
node sim/fox2-digits.cjs --stress
node sim/fox2-vectors.cjs --runtime
cd rtl
iverilog -g2012 -s b32 -o ../generated/runtime.vvp *.v ../sim/b32.sv
vvp ../generated/runtime.vvp +cross +runtime
cd ..
python sim/runtime-ui.py
python sim/runtime-demo.py
~~~

在工程根目录执行。Icarus 命令使用支持 `*.v` 展开的终端，Windows 上可以用 `python reproduce.py --rtl --b32-only` 调用相同测试和原生顶层检查。浏览器测试需要 Playwright 与 Chrome，录制短片另需 imageio-ffmpeg。录像使用专门的演示布局，读数来自同一份离线工作台。时间经过抽样与停留处理，视频帧率无法推算硬件时钟。发布记录中的程序大小、完整测试和计时数据可以通过下面的文件核对。

| 记录 / Evidence | 覆盖 / Scope |
|---|---|
| [Allocator and arithmetic](../reports/runtime-stress.log) | Independent byte-level allocator, 2,048 transitions, 120 dots, 1,632 matrix elements, 600 Q15 checks, four compilation modes, 16…15,360 byte heaps. Generation exhaustion uses a separately initialized test fixture. |
| [Program replay](../reports/runtime-replay.log) · [Raw counters](../generated/fox2-runtime.json) | 145 SHOW points in heap, matrix and Q15 programs. Exact count checks and results through deallocation. |
| [Digits](../reports/runtime-digits.log) · [Class counts](../generated/fox2-digits.json) | All 2,000 synthetic test examples streamed to B32. All outputs and intermediate activations checked. |
| [Icarus](../reports/runtime-cross.log) · [Input vectors](../reports/runtime-vectors.log) | Four separate AXI uploads, 210 SHOWs and 4 halts including one streamed 3. Compare all GPRs, counters and every SRAM word at 214 stops. |
| [Workbench](../reports/runtime-ui.log) | Drawing, undo, keyboard and touch, imported code, binary and CSV round trips, memory inspection, live comparisons, library stepping, 320–1,360 px. |

[返回项目 · Project](../README.md) · [完整验证流程 · Verification](verification.md) · [后续计划 · Roadmap](../ROADMAP.md)
