# FoxOS, FoxRT and Motion-4 · 操作系统、异构运行时与视频推理

[中文实验台](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0) · [English workbench](https://liduo111.github.io/Bitfox8/os81.html?lang=en&v=8.1.0) · [Offline · 离线](../docs/os81.html) · [SDK](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-system.zip)

**先看一次计算。** 打开实验台，默认装载 144 段合成视频。点击「六单元同拍」，再点「逐拍查看」。四个 CPU 核各自发出一条点积，同时 G7 和 N75 也在做乘加。拖动到前一拍，检查程序计数器、中断和设备状态发生了什么变化。「看雨幕错例」会重新运行带雨幕的输入，定位四项预测中至少一项出错的片段。底部可以看隐藏层和全部 16 个分数。

**Watch a transaction.** The workbench boots 144 four-frame clips. Select **All six issue**, then **Inspect**. The cursor lands on one of 21 clocks with dot issues from all four CPUs alongside G7 and N75 MAC issues. Step in either direction. Select **Rain errors** to rerun in rain and inspect an actual misclassification. The activation grids and all 16 scores come from pins and result memory.

The browser and Node load a synthesis-derived [four-core SoC](../rtl/bf_q8_soc.v) with `SYSTEM=1`, `NPU_LG=4` and `ASYNC_DDR=0`. The 256 KiB shared RAM, G7, N75 and local DMA are live. The standalone circuit has no external DDR peer. The previous Q8 lab still uses the original bare-metal CPU profile. The arcade continues to boot independently.

系统实验台、旧 Q8 和游戏主机可分别运行。FoxOS 把内核与可信任务一起链接成一份 BFX2，由四核上的真实指令完成调度。它没有进程地址隔离、用户权限边界、通用文件系统、POSIX 接口或 Linux 兼容层。请只运行可信程序。CPU、GPU、NPU 与 DMA 的时间来自数字电路仿真，未测板级时钟、功耗或外部 DRAM 性能。

## Run and reproduce · 从源程序到启动包

Use Node 22 or 24. No package install is needed for the checked-in circuit. In the SDK, start in the unzipped directory. The editor runs in a worker. Reloading discards edits. Copying a link shares built-in inputs and settings only.

```sh
node tools/foxos.cjs demo motion
node tools/foxos.cjs demo motion --mode cpu --cores 1
node tools/foxos.cjs demo motion --mode cpu --cores 4
node tools/foxos.cjs demo motion --mode serial --batch 144 --waves 3
node tools/foxos.cjs demo motion --mode pipeline --batch 40 --waves 3
node tools/foxos.cjs demo motion --mode stream --batch 16 --waves 2 --dir run01
node tools/foxos.cjs replay run01
node tools/foxos.cjs demo motion --count 17 --scene rain --snapshot --trace events.json
node tools/foxos.cjs demo motion --order repeat-first --resident
node tools/foxos.cjs demo motion --fault gpu
node tools/foxos.cjs demo pulse
node tools/foxos.cjs demo duet --placement stripe --samples 320 --dir pair01
node tools/foxos.cjs demo duet --placement split --quantum 64
node tools/foxos.cjs demo relay --placement split --width 3 --rounds 5 --retry
node tools/foxos.cjs demo tasks --quantum 128
node tools/foxos.cjs help
```

`--dir` needs a fresh directory. A browser boot ZIP has the same files. Unzip it before `replay`. [FoxBundle](../site/fox-bundle.js) includes the initial XRAM bytes, linked assembly, BFX2, optional BFG7, source, boot pins, expected output, report and event log. G7 code reaches the device through XRAM and B32 stores. Replay uploads only the executable and input, runs to completion and compares the readback and clocks. The independent references stay on the host. Resident-only and unpublished runs have no standalone cold package.

**自己的视频输入。** 在「更多设置」中导出当前像素，修改后点击「读取像素文件」。每段按时间顺序放 4 帧，每帧行优先排列 16 × 16 个单通道字节，范围 0 到 127。文件长度为 1,024 的整数倍，支持 1 到 144 段。`node tools/foxos.cjs demo motion --pixels frames.bin --dir mine` 使用同一格式。运行时逐项核对设备与参考实现，无标签时不显示准确率。街景等场景是合成背景，模型没有针对自然视频训练。

**Bring your own clips.** Select **Options → Save pixels** for an example. **Open pixels** runs a local binary of 1–144 consecutive clips. Each clip holds four frames in time order. Each frame is 16 × 16 row-major grayscale bytes in the range 0–127. The labels are absent. You can inspect predictions and arithmetic agreement. The file stays in your browser unless you share an exported boot package, which contains the inputs. For built-in cases, **Copy link** on the trace tab saves the selected clock. [Jump to cycle 4,166](https://liduo111.github.io/Bitfox8/os81.html?task=motion&tab=trace&tick=4166&lang=en&v=8.1.0).

**Your own tasks.** Choose **16 tasks** → **Editor**, replace `switch.fox4` with the program below, then **Compile and run**. Rows at offsets 0, 16, 32 and 48 receive the values 42 through 45. Each hart has its own slot 0. Its sibling waits for a sticky event, even if the post precedes the wait.

```c
use os;
use threads;

void main() {
    if (!os_id()) {
        if (!os_spawn(1)) trap();
        if (!os_post(2, 256)) trap();
    } else {
        if (os_wait(256, 50000) != 256) trap();
        shared_set(thread_id()*16, 42 + thread_id());
    }
}
```

```sh
node tools/foxos.cjs compile site/switch.fox4 -o tasks.bfx2 --asm tasks.b32 --quantum 512
node tools/foxos.cjs run tasks.bfx2 --cores 4 --quantum 512 --range 0,256 --xmem-out result.bin
```

[The linker](../site/foxos.js) checks the bounded stack, emits the entry and traps, relocates application code and maps instructions back to source. A restored BFX2 must contain the identical kernel prefix, including its time slice. This is an ABI check. It does not establish who built an image or confine untrusted code.

## Scheduling · 一个核怎样运行四个任务

The [B32 system profile](../rtl/bitfox32.v) adds `SVC imm8` (opcode `0x6f`), `WFI` (`0x70`), `SVCID`, handler writes to `EPC` and a vector-ownership gate. The assembler selects `B32.system` explicitly. [Negative controls](../sim/os81-isa.cjs) run the new encodings against the older circuit as well. SVC resumes after the call. Asynchronous interrupts resume at the interrupted instruction. Pending interrupts wake WFI even across the transition into the wait.

[FoxOS](../site/foxos.b32) chooses a runnable task with a cyclic scan of four local slots. A timer tracks the nearest deadline. When at least two slots can run, the time slice also bounds that timer. An empty run queue with live sleepers executes WFI. When all tasks exit, the hart halts. Each enabled hart starts with task 0 at `main`. New siblings also start at `main`. They have independent registers and stacks, and share their hart's globals. A task stays on its original hart until exit.

| Private bytes per hart | Contents · 用途 |
| --- | --- |
| `0000–1fff` | 8 KiB of application data · 同核共享全局区 |
| `2000–21ff` | Four 128-byte task records with EPC and r1–r15 · 任务控制块 |
| `2200–23ff` | Scheduler and device mailboxes · 状态、持续时间与完成计数 |
| `2400–27ff` | Reserved · 预留 |
| `2800–3fff` | Four descending 1,536-byte stacks · 每个任务单独使用 |

任务切换时只保存整数状态和返回地址。每个核的任务 0 独占向量寄存器与累加器，切换到其他任务时硬件关闭向量访问。这样能让向量数据跨抢占保留，代价是同核的其他任务只能执行标量代码。重用任务槽会重建寄存器上下文，栈中的旧字节不会自动清空。`os_id()` 返回本核的任务编号，`thread_id()` 返回硬件核号。中断、让出和系统调用都可能导致调度。

| SVC | Fox 4.1 | Contract · 约定 |
| --- | --- | --- |
| 0 | `os_yield()` | Offer the next runnable slot a turn |
| 1 | `os_sleep(ticks)` | Relative delay up to 2³¹−1 clocks. Scheduling overhead can increase observed latency |
| 2 | `os_wait(mask,ticks)` | Consume matching bits, return zero on timeout. Zero timeout with a nonzero mask waits without a deadline |
| 3 | `os_spawn(slot)` | Start an inactive slot 1–3, return 1 on success |
| 4 | Return from `main` | Retire this slot |
| 5 | `os_post(slots,bits)` | Send software events to selected local slots. Use bits 8–31 |

Signals coalesce. A repeated post of the same bit does not count occurrences. Bit 0 is the interprocessor wakeup sent by `signal_threads(mask)`. Bits 1, 2 and 3 are G7, N75 and DMA. Waiters recheck a sequence number or a shared predicate. `os_status(i)`, `os_duration(i)` and `os_sequence(i)` use device indices 0, 1 and 2. The kernel captures these on H0 before acknowledging interrupts. The compiler excludes whole-team barriers and blocking hardware waits from preemptible tasks.

[The 16-task experiment](../site/switch.fox4) includes a ring of interprocessor notifications, a delayed task and live SIMD state. [All 32 combinations](../reports/os81-slices.csv) cover 1–4 harts and eight quanta. Four harts take 58,966 clocks at 64, 18,275 at 512 and 15,191 at 8,192. The larger quantum saves switching work in this batch test. The short slice gives other ready tasks earlier opportunities to run. [Return checks](../reports/os81-kernel.log) reconstruct all writable integer registers and the return PC from pins.

## Heterogeneous runtime · 三类处理器怎样交接

[FoxRT](../site/lib/hetero.fox4) supplies asynchronous submission and completion tickets to `use hetero;`. H0 configures the accelerators through MMIO. A call to `rt_gpu_start`, `rt_npu_start` or `rt_copy` returns the expected next completion sequence. `rt_join(device,ticket)` tests that sequence before waiting, so a completion that arrived early cannot get lost. Use one direct owner per device and collect its result before another submission. Use the queues below for competing owners. No host callback starts the next network layer.

1. **N75** reads the frames and weights and runs both spatial layers. The quantized first layer stays inside N75. Its final panel completion advances a 64-byte exclusive frontier for the second layer.
2. **G7** can fetch independent weights while N75 works. The [timeline](../rtl/bf_rt81.v) holds only dependent, unpublished reads. The [persistent kernel](../site/temporal.g7) keeps 96 filters and 12 bias vectors resident, repacks feature bytes across four frames, runs two temporal layers, then uses a barrier and a scalar store to notify Q8.
3. **Q8** claims work atomically. Each worker waits until its index falls below the published prefix. Slot 0 uses the vector file for all four heads. H0 also runs a second slot to handle completion. The host reads the completion mailbox first. A failed device leaves the valid marker zero even if individual rows were already written.
4. **M76 DMA** can optionally copy the 80-byte records before publication. The default Motion schedule avoids this extra transfer. [Pulse](../site/pulse.fox4) instead overlaps a 48 KiB input backup with the NPU projection and [GPU normalization](../site/pulse.fox3). The CPU checks sensor data and performs a vector reduction. [Pulse results](../reports/os81-pulse.csv) include 12,288 activations, sum 293,779 at seed 81, 895 clocks of three-device activity and 7,761 execution clocks on four CPUs.

硬件进度寄存器位于 `0x400060E0`。软件只能在设备空闲时绑定下一次 N75 输出和一个 16 字节对齐的 G7 通知地址。该窗口以完整 64 字节块计数，阻止 GPU 提前读取尚未写完的 NPU 行。NPU 中断或异常结束导致数据不完整时，依赖它的 G7 命令会失败。软件还要检查两端状态和 CPU 完成计数。启动包中独立的结果文件用于执行后的比对。

| Byte offset from `0x400060E0` | Read | Write |
| --- | --- | --- |
| `00` | `0x544c8101` | `door_offset \| 1` to arm, zero to disconnect |
| `04` | First unpublished byte | — |
| `08` | Dependent read holds, in clocks | — |
| `0c` | Notification stores | — |
| `10` | Armed, tracking, poison in bits 0, 1, 2 | — |
| `14 / 18 / 1c` | First byte, exclusive end, notification address | — |

### Many clients · 多客户端请求队列

`use queues;` includes FoxRT. [The target library](../site/lib/queues.fox4) uses one 4 KiB aligned, initially zero XRAM page. Each of the 16 slots has one descriptor per device. A client can have one outstanding ticket per device. A broker on H0 leaves a maximum of 15 producers. The three independent FIFO rings each have 16 entries, so a client must consume its own receipt before the ring could lap an outstanding request. Ticket numbers are local to this boot and service. Collect them before reuse. Sequence fields wrap after 2²⁹ reservations per device.

- Configure the G7 kernel, waves and N75 weights on H0. Start `rq_serve(page,clients,width)` there. Width 1–3 limits hardware requests in flight. A rotating cursor grants available slots.
- `rq_prepare(page,device,a,b)` returns zero for an occupied descriptor. On success, `rq_post(page,device,c,d)` reserves a FIFO position atomically and publishes the four arguments. Do not abandon a prepared request or a reservation. The consumer observes the head in order, even when a producer is preempted. It announces the head it is waiting for before probing it. A hardware completion wakes the broker when more work is already in flight.
- `rq_ready(page,ticket)` is optional. `rq_wait(page,ticket)` blocks, returns the device status and frees the sender's slot. Status and duration remain at descriptor offsets 8 and 12 until reuse. Finish every registered client exactly once with `rq_done(page)`. Drain and release the devices before recycling the page. A task that never posts, retires or makes progress can eventually hit the software watchdog. Faulty or malicious clients are outside the trusted ABI.

| Device | a | b | c | d |
| --- | --- | --- | --- | --- |
| G7, 0 | ARG 0 | ARG 1 | ARG 2 | ARG 3 |
| N75, 1 | Input offset | Output offset | `(K << 16) + rows` | Clock budget |
| M76 copy, 2 | Source | Destination | Bytes | 16-bit tag |

[Relay](../site/relay.fox4) 的 12 个客户端分别提交 5 次请求。每条设备队列处理 20 个请求，超过一个环形周期。共享模式下每核有三个客户端。专用模式下 H0 处理中断与提交，H1 至 H3 各放四个客户端。交错模式把同类请求分散到各核，分组模式让一个核只提交同一类请求。`--retry` 在第一条指定 NPU 请求上注入超时并重新提交，保留原失败回执和新回执。点击界面里的色块能看到提交、取出、设备开始和完成回执的时刻。

| [Relay](../reports/os81-queues.csv) · 1,419 BFX2 words | 1 in flight | 2 | 3 |
| --- | ---: | ---: | ---: |
| Shared H0 · 共享调度核 | 78,092 | 53,058 | 49,658 |
| Dedicated H0, mixed · 交错 | 63,928 | 43,002 | **34,417** |
| Dedicated H0, grouped · 分组 | 64,073 | 43,263 | 34,578 |

These are execution clocks on a fixed four-core system, quantum 512, seed 81. Each engine processes an independent stream. Repeated rounds exercise contention on the same data buffers. Receipts and the final contents of each buffer are checked. The 34,417-clock run has 4,356 clocks with all three devices busy. Including 80 KiB of input, program loading, launch, drain and the 16 KiB receipt window gives 36,995 clocks. Independent full-buffer reads are diagnostic. Reserving H0 helps this mix of short requests. Motion-4 keeps H0 available for inference between interrupts.

## Duet · 两项工作同时到达

[Run Duet](https://liduo111.github.io/Bitfox8/os81.html?task=duet&lang=en&v=8.1.0). One launch delivers 144 clips and a separate noisy sensor signal. The [link step](../site/duet.js) renames the entry of the frozen Motion program to `video_task` and appends [a second application entry](../site/duet.fox4). It uses the same `KEY=3` and program in all four placements. At fixed sample count, quantum and seed, only word 10 of the input changes. The independent filter computes `floor((x[i]+4x[i+1]+6x[i+2]+4x[i+3]+x[i+4]+8)/16)`. All inputs are signed 12-bit samples stored in 32-bit words. Adjacent partitions share four read-only boundary samples and write disjoint output ranges.

H0 仍负责发命令、处理完成中断和执行视频分类。共享模式让 H3 的任务 1 执行滤波，独占模式将 H3 专门留给滤波，分摊模式让 H1、H2 和 H3 各拿一段采样交给任务 1。后者允许四核的任务 0 继续使用各自的向量单元。串行对照等待视频发布后才启动滤波。图里的视频和滤波结束位置来自 CPU 在程序中记录的时间戳，包含中间等待和抢占。点击任一时间戳即可定位到这一拍的指令。

| [Duet](../reports/os81-duet.csv) · 320 samples, 4,375 words, Q = 2,048 | Video stamp | Last filter stamp | All tasks retired | Cold total |
| --- | ---: | ---: | ---: | ---: |
| Video first · 串行 | 12,076 | 19,194 | 19,284 | 24,793 |
| Share H3 · 共享 | 12,066 | 15,047 | 15,137 | 20,646 |
| Reserve H3 · 独占 | 12,383 | 7,645 | 12,687 | 18,196 |
| Share H1–H3 · 分摊 | 12,096 | 5,687 | **12,191** | **17,700** |

At the default size the distributed policy moves video publication by 20 clocks while finishing both jobs 7,093 clocks sooner. With just 16 outputs, a single sibling takes 12,231 clocks, ahead of 12,323 for three. With [a 64-clock time slice](https://liduo111.github.io/Bitfox8/os81.html?task=duet&duetSlice=64&samples=320&v=8.1.0) and 320 samples, the dedicated core wins at 12,927 clocks. Distribution spends 41,374 aggregate core clocks in the kernel and takes 17,673 elapsed clocks. A core-clock sum can exceed wall cycles. [The 68 trials](../sim/os81-duet.cjs) cover sample sizes, quanta, input changes and signed reference outputs. The comparison table in the lab replays built-in controls. A custom sample count or quantum outside the table keeps its live result and shows a labeled 320-point reference.

`--samples` accepts multiples of 16 between 16 and 432. `--placement` takes `serial`, `shared`, `split` or `stripe`. In this workload the spare range at byte 26,880 holds up to 436 samples. Video results end at byte 240,896 exclusive. A 64-byte record follows with video time, count, policy, a tag and three filter intervals. Filtered words start at byte 240,960. Read both results after team retirement. The video marker alone covers only the first job.

## Motion-4 · What changed across four frames?

每段输入包含 4 帧单通道像素。四个输出头同时识别图形类别、水平运动、垂直运动与放大或缩小。图形有左箭头、上箭头、右箭头、叉号、加号、圆环、菱形和暂停符号。每 144 段覆盖全部 8 × 3 × 3 × 2 种标签组合。测试按完整组取样。

| Stage | Shape | Stream placement | Arithmetic |
| --- | --- | --- | --- |
| Per-frame projection | 4 × (256 → 64) | N75 | INT8 weights, INT32 accumulation, Q8 packing |
| Frame embedding | 4 × (64 → 16) | N75 → G7 | INT32 rows, round and clamp with shift 7 |
| Temporal mixing | 64 → 64 | G7 | Repack four bytes per feature, MM, bias, Q7, PACKA |
| Temporal projection | 64 → 32 | G7 | MM, bias, Q7, 32 packed bytes |
| Four heads | 32 → 8 + 3 + 3 + 2 | Q8 | DOT16, bias, 16 signed scores and four argmax results |

The [frozen model](../experiments/motion/model.json) has 24,064 weights and 192 biases. Spatial weights are shared across frames. Intermediate activations use `min(127,max(0,(x + 2^(q−1)) >> q))`, with an arithmetic shift. The CPU-only path uses [the same parameters](../site/motion-net.js) and packs to private SRAM with `pack_local`. It processes up to 32 clips per CPU tile. A clip contains 76,288 useful MACs. Accelerators pad to groups of eight, while the CPU computes final logits only for real clips. A 17-clip run pays for 24 clips in the first four stages.

**Train, select, freeze.** [Quantization-aware NumPy training](../experiments/motion/train.py) uses 41,472 examples with seed 811. The best of 72 epochs was epoch 45, selected on 1,728 development examples at seed 812. The [generator](../site/motion.js) produces a separate set of 1,152 trajectories at seed 813. Each is rendered four ways. The resulting 4,608 normal clips are paired across scenes. They are synthetic and do not establish accuracy on natural video. Labels and reference activations never enter the SoC input. Host training is separate from inference.

| [All four heads correct](../reports/motion-accuracy.csv) · denominator 1,152 | Normal | Reversed | Repeat first |
| --- | ---: | ---: | ---: |
| Clear · 清晰 | 1,152 | 1,152 | 58 |
| Street · 街景 | 1,152 | 1,152 | 59 |
| Rain · 雨幕 | 1,142 | 1,143 | 51 |
| Shade · 遮挡 | 1,143 | 1,142 | 55 |

正常播放时 4,589 / 4,608 段四项全对，联合准确率 99.59%。倒放会相应翻转运动和尺度标签。重复首帧仍保留原标签，用来检验去掉时间信息后的退化。三种顺序和四个场景共 13,824 次推理，[NumPy 对照](../reports/os81-numpy.log)逐项比较 6,912,000 个数值。每段包含 256 个第一层激活、64 个帧特征、64 个打包字节、64 和 32 个时间层激活、16 个原始分数和 4 个类别编号。数值一致性和分类正确率是两个不同的指标。

```sh
python experiments/motion/evaluate.py
python scripts/os81_reference.py
python experiments/motion/train.py --out candidate.json
```

Training writes a candidate. The existing frozen model remains the release input. Floating-point training can vary with the installed numerical library. All reported inference comparisons use exact integer equality.

### Same input, same binary · 可比的性能数据

[One 4,124-word program](../site/motion.fox4) takes the policy from KEY. The 144 street clips at seed 813 require 10,985,472 useful INT8 MACs. This is a comparison on the same four-P-core circuit. Selecting one worker leaves three CPUs inactive. Every schedule must match all 2,304 signed scores. `serial` prevents overlapping accelerator jobs. CPU submission, program transfer and device processing may still coincide.

| [Clock counts](../reports/os81-bench.csv) | Active CPUs | Clips per tile / waves | Execution | Cold total |
| --- | ---: | ---: | ---: | ---: |
| CPU only | 1 | — | 810,727 | 815,974 |
| CPU only | 4 | — | 205,757 | 211,004 |
| Serial | 4 | 16 / 2 | 39,629 | 44,876 |
| Software pipeline | 4 | 16 / 2 | 19,295 | 24,542 |
| Serial, tuned | 4 | 144 / 3 | 24,128 | 29,375 |
| Software pipeline, tuned | 4 | 40 / 3 | 16,707 | 21,954 |
| Hardware stream, tuned | 4 | 16 / 2 | **12,101** | **17,348** |

[The search](../reports/os81-search.csv) covers 3 policies × 18 tile sizes × 4 wave counts on development seed 812. Each winner reruns on seed 813. The software pipeline submits nine N75 and nine G7 jobs at the common tile size. The stream keeps one of each active across nine notifications. It issues both accelerator MACs on 3,072 clocks, has at least one CPU dot alongside both on 277 clocks, and all four CPU dots alongside both on 21 clocks. The 9,159 clocks when both accelerators are busy include stalls. A busy period alone does not imply arithmetic.

相同硬件上，硬件流水相对四核纯 CPU 的执行加速约 17.00 倍，包含装载和读回的冷启动总加速约 12.16 倍。相对各自调优后的串行与软件流水，执行加速约 1.99 倍与 1.38 倍。该结果只对应此组工作负载、处理器配置和接口。

- Dual-port cold total = 4,126 image + 1,376 input − 1,376 overlapped + 1,026 launch + 12,101 execution + 2 drain + 93 read = **17,348**.
- Keeping a successful image and identical constants resident still requires the control header, new pixels, launch and reads. The second launch totals **14,375**. The browser explicitly performs a preload before measuring this mode.
- [Transport accounting](../site/fox-transport.js) begins with the measured transaction. Host generation, compile time, four initial reset clocks, verification-only canaries, extra diagnostic reads, independent references and browser drawing are outside it. Timings do not predict a wall-clock duration or a board frequency.

### Input and output contract · 外部接口

The CLI and SDK use little-endian words. The CPU sees XRAM at `0x20000000`. Fox shared operations and the offsets below use byte offsets from that base. [The image builder](../site/motion-net.js) includes G7 code, tensors and pixels. A successful output is valid only after word 3 of the 64-byte mailbox is zero and word 4 equals `0x4d344f4b`. Device codes `0x108` and `0x208` identify injected G7 and N75 watchdog timeouts.

| XRAM offset | Region |
| ---: | --- |
| 0 | Magic, logical count, tile, padded count, G7 word count, waves, device budgets, copy and reuse flags |
| 64 | Ready prefix, next ticket, finished count, failure, valid marker, device and worker counters, stream statistics |
| 128 | Handoff of two stream completion sequences |
| 1,024 | G7 program |
| 2,048–26,879 | Five sets of weights and biases |
| 28,672 | Frame data, 1,024 bytes per clip |
| 176,128 | N75 results, 256 bytes per padded clip |
| 212,992 | G7 repack, 64 bytes per padded clip |
| 222,208 | G7 final features, 32 bytes per padded clip |
| 229,376 | Output, 80 bytes per real clip |
| 245,760 | Optional DMA snapshot |

Each record holds 16 signed 32-bit logits, a packed prediction word in shape / horizontal / vertical / scale byte order, the CPU ID, clip ID and a timestamp sampled by that CPU. The timestamp is an application observation. It precedes final batch publication.

## Verification and hardware boundary · 验证范围

The default check uses stored Wasm and Node. Full verification in a repository checkout needs Python 3.10+, Node 22 or 24, npm, Zig 0.14.1, Icarus, Verilator with C++20, native Yosys, NumPy, Playwright with Chrome, and Tcl. The SDK contains the device tests and sources. Use the repository for integrated arcade tests and SDK packaging.

```sh
python scripts/os81.py
npm ci --ignore-scripts
python scripts/os81.py --rebuild --stress --search --numpy --proof --pins --native --jobs 2
tclsh sim/q8-probe.tcl
python scripts/os81_area.py
```

In the full repository, `python scripts/os81.py --all --jobs 2` also builds and tests both launchers and the extracted SDK. The resource experiment runs separately. The browser lab records actual sampled flags, PCs and notification times. On long edited runs the event log can truncate. The interface flags this case.

| Check | What it establishes |
| --- | --- |
| [Kernel](../reports/os81-kernel.log) | 240 spawns and 6,274 audited returns in the time-slice sweep. Accounts for the SVC result in r1. Also tests all-hart sleep and 24 slot restarts |
| [Device protocol](../reports/os81-check.log) | Early and late watchdog expiry, withheld publication, retry without reset, partial tiles and inactive CPU partitions |
| [FIFO pressure](../reports/os81-queues.log) | Three issue limits, three placements, 15 concurrent DMA clients and repeated ring wraps |
| [Icarus](../reports/os81-pins.log) | 9,638 four-state clock samples including a padded tail, the hidden-layer packets and a DMA snapshot |
| [Verilator](../reports/os81-native.log) | 20 independent SoC replays, 128-cycle checkpoints over qualified pins, per-core counters, clock totals and direct word comparisons |
| [Duet](../reports/os81-duet.log) | One combined image at each time slice, 2,304 scores, 144 classifications and every filtered word on each run |
| [Formal checks](../reports/os81-proof.log) | Induction on the timeline handshake, a reachable stall at the top memory boundary and a failing inclusive-bound design. This is a local property proof |
| [Evaluation](../reports/os81-numpy.log) | Independent NumPy integer calculations for the full test corpus, plus CPU and both software schedules on a 19-clip tail |
| [UI](../reports/os81-ui.log) | Offline execution, source changes, traces, timeouts, mobile geometry, boot package replay and both launchers |

### XC7 mapping · 资源代价

[Paired Yosys mappings](../reports/os81-area.csv) use the same source revision and options on either side of the SYSTEM parameter. Each row is inclusive. [Raw counts and commands](../reports/xc7-os81.txt) include LUTs and flip-flops.

| Block | Estimated logic cells, base → system | RAMB36 | DSP48 |
| --- | ---: | ---: | ---: |
| One P core | 2,775 → 2,861 | 4 | 20 |
| Four-core cluster | 13,114 → 13,541 | 64 | 80 |
| Full compute SoC with DDR bridge | 177,745 → 178,275 | 168 | 952 |
| Offline SoC, no asynchronous bridge | 178,207 | 168 | 952 |
| Timeline alone | 146 | 0 | 0 |

综合结果中，系统扩展使四核簇逻辑单元估算增加约 3.26%，完整计算系统增加约 0.30%。各行有包含关系，不可直接相加。旧版资源表保留当时的源码和工具结果。这里没有执行 Vivado 布局布线、上板或功耗测试。整机规模明显大于单独 CPU 核的规模，选器件时需分别核对存储、DSP、逻辑、时钟、引脚与外部内存要求。

The [Vivado entry point](../tools/vivado-check/q8.tcl) uses the `system` profile with the asynchronous DDR bridge. Supply the actual target part and both periods in nanoseconds. The action can be `check`, `synth` or `route`. The portable Tcl probe checks file lists and elaboration with Icarus. A board still needs a pin map, clock and reset design, memory controller, boot interface and timing closure.

```sh
vivado -mode batch -source tools/vivado-check/q8.tcl -tclargs system 4 "$PART" "$SYS_NS" "$UI_NS" check
```
