# V7.5 compatibility profile · Shared memory and DMA / 共享内存与数据通路

For the V7.6 B32 system, see [M76](m76.md). 本页记录原四分区互连，便于复测旧实验。两个配置共用原来的地址空间和基础驱动。

[实验台 / Try it](https://liduo111.github.io/Bitfox8/?lab=soc&mode=banks&pitch=64&v=7.0.0) · [原始数据 / Data kit](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-fabric.zip) · [记录 / Measurements](../generated/fabric.json) · [RTL](../rtl/bf_xmem.v) · [Fox](../site/lib/fabric.fox2)

[G7 reference / 通用计算](g7.md) · The shared-memory interface keeps revision `0x60900`. The CPU-only workloads in `fabric.json` retain their V6.9 schema and cycle baselines. See [G7 counters](../generated/g7.json) for the compute workloads and [stress logs](../reports/g7-stress.log) for concurrent traffic.

## 先看四个存储体 / Start with four banks

选择 **行距 64 B**，再选 **行距 80 B**。每个通道依次取 128 行，每行复制 16 字节。时序图中每列是一拍，格内数字是获准的端口，橙线是尚未获准的请求。拖动滑块查看这一拍的地址。点击「轨迹 CSV」可下载所有非空采样。每拍可能有多个端口等待，所以等待拍数总和可以超过实际用时。

Two DMA channels copy disjoint rectangles. All four start addresses are multiples of 64. Each request transfers one 16-byte line. Bank selection is `(byte_address >> 4) & 3`. A 64-byte pitch advances by four lines, landing on the same bank. With 80 bytes, the next row advances one bank modulo four. The gain below depends on these pitches, base addresses and start times.

| Row pitch | Payload | Grants per bank | Lost grants | Both submits through final poll |
|---|---:|---|---:|---:|
| [64 B](https://liduo111.github.io/Bitfox8/?lab=soc&mode=banks&pitch=64&v=7.0.0) | 4 KiB | 512 / 0 / 0 / 0 | 1,514 | 519 clocks |
| [80 B](https://liduo111.github.io/Bitfox8/?lab=soc&mode=banks&v=7.0.0) | 4 KiB | 128 / 128 / 128 / 128 | 0 | 138 clocks |

[![Four banks serving four ports in the same cycle / 同一拍的四笔读写](../docs/images/soc-banks.png)](https://liduo111.github.io/Bitfox8/?lab=soc&mode=banks&v=7.0.0)

## Integration / 如何连接

The [top level](../rtl/bitfox_system.v) selects one CPU at elaboration. The default B8 leaves the new target and sockets inactive. `B32=1` instantiates one [B32 subsystem](../rtl/bf_b32_soc.v). Program storage, private data RAM, the [V5.5 control plane](bus.md) and the V6 renderer are separate. New external pins use the system clock. Tie unused input pins low. Named instantiation is recommended when migrating a board wrapper.

顶层二选一。默认配置仍运行 B8，B32 配置含一颗 32 位核。V6 图形管线继续使用独立显存。原来的 4 KiB 共享区、逐字 DMA、设备插槽、视频寄存器、BFX1 与 BFX2 的装载协议都保留。八个端口描述请求来源，P6 和 P7 分别让 G7 的读写单元和外部请求端轮流使用。[N75](n75.md) 通过 P1 至 P4 共享 DMA 通路，同一行的四段数据可分多拍完成。当前没有缓存一致性协议、外部 DDR 或多核处理器。

```mermaid
flowchart LR
  H["Host · AXI4-Lite"] --> C["32-bit control"]
  CPU["B32 × 1"] --> C
  CPU <--> L["16 KiB private RAM"]
  C --> OLD["Original 4 KiB + DMA"]
  C --> V["V6 graphics → VRAM → display"]
  C --> D0["DMA 0 · 4 credits"]
  C --> D1["DMA 1 · 4 credits"]
  D0 <--> L
  C <-->|P0| X["4 round-robin arbiters"]
  C --> T["N75 INT8"]
  T <--> S["4 DMA / N75 selectors"]
  D0 <--> S
  D1 <--> S
  S <-->|P1 to P4| X
  A["AXI4 · 128 bits"] <-->|P5| X
  C --> G["G7 compute GPU"]
  G <--> M["Two fair selectors"]
  N["2 native sockets"] <--> M
  M <-->|P6 / P7| X
  X <--> S["4 × 64 KiB SRAM"]
```

### Address map / 字节地址

Probe `FEATURES[6]` at `0x40002008` before using the extension. Addresses below are little-endian byte addresses. Register offsets are hexadecimal. [Constants](../rtl/bf_map.vh) and [decoder](../rtl/bf_fabric.v) are shared with the original map.

| Address | Access | Meaning / 含义 |
|---|---|---|
| `0x00000000..00003FFF` | CPU | 16 KiB private SRAM. A CPU-owned DMA 0 descriptor can name one local endpoint. |
| `0x10000000..10000FFF` | Legacy | Existing 4 KiB scratchpad, classic DMA at `0x40001000`. |
| `0x20000000..2003FFFF` | R/W | 256 KiB uncached shared SRAM. Scalar byte masks and 128-bit line masks. |
| `0x21000000..2103FFFF` | Read word | Fetch and add 1 modulo 2³². Returns the old word. |
| `0x22000000..2203FFFF` | Read word | Swap in 1, returning the old word. Unlock through the normal aperture with a zero store. |
| `0x40006000` | Control | Identification, live status and counters. |
| `0x40006100` / `0x40006200` | Control | DMA 0 / DMA 1. Same register layout. |
| `0x40006400..400064FF` | Control | [N75 descriptor, commands and counters](n75.md). Check the N75 ID word. |
| `0x40006800..40006FFF` | Control | [G7 program, commands, counters and readback](g7.md). Check `FEATURES[7]`. |

The two atomic windows address the same physical words. Each read has a side effect. No speculative reads. Writes, misaligned accesses and B32 subword reads to the atomic windows fail. A scalar aligned AXI4-Lite read is a word request. Bulk AXI4 accepts only the ordinary aperture.

普通地址和两个原子别名指向同一份内容。取号或加锁会改变内存，调试器应从普通地址读取。不要对别名做预读。启动程序会清空本地 SRAM。共享区不会随程序启动而清空，必须显式初始化计数器和有效数据。复位中断正在执行的任务，已经写入的字节不会回滚。

### Bank and native port protocol / 原生端口

| Port | Source | Contract |
|---|---|---|
| P0 | B32 or AXI4-Lite | A single scalar slot after control arbitration. |
| P1, P2 | DMA 0 or N75 stripes 0, 1 | Shared read, shared write. Local transfers arbitrate at [private SRAM](../rtl/b32_sram.v) separately. |
| P3, P4 | DMA 1 or N75 stripes 2, 3 | Shared read, shared write. |
| P5 | AXI4 | One shared beat slot for both directions. |
| P6, P7 | `acc_*` and G7 | External P6 uses the low slice. P6 also accepts G7 reads and atomics. P7 also accepts G7 stores. |

Each [bank](../rtl/bf_banks.v) has 4,096 synchronous 16-byte lines. The byte address uses row bits 17 through 6 and bank bits 5 and 4. The 16-bit `acc_word` per client is a **word index** from the start of the shared aperture. Its bottom two bits select the atomic word. Ordinary line operations ignore those two bits.

1. Hold `acc_valid` and the payload stable through the edge with `acc_ready` high. Ready depends on a request being present. Each port can win at most one bank per clock.
2. `acc_op` values 0 / 1 / 2 / 3 select line read, masked line write, fetch-add or swap. Bit 0 of `acc_be` enables the lowest byte of a normal write. An atomic takes its 32-bit operand from the bottom of the client's `acc_din` slice. It writes only the selected word.
3. A normal write completes at the grant. A read or atomic presents the old 128-bit line on `acc_dout` with `acc_rvalid` one clock after acceptance. Reserve space **before** asserting a request. There is no response stall input.
4. An atomic reserves its bank for the next clock's writeback. Requests to other banks continue. A rotating priority mask advances after each grant. Under continuous same-bank contention the [test](../reports/banks.log) observed at most 15 waiting clocks, including writebacks. This bound concerns bank requests only. An external peer may stall AXI or software indefinitely. The [socket selector](../rtl/bf_g7_ports.v) rotates supplier after acceptance. Each normal read or atomic response is tagged back to the chosen supplier. P6 and P7 fabric counters include both sources. G7-specific counters cover only G7 traffic.

普通读写以 16 字节为单位，低位字节对应低地址。读返回没有反压，接入模块必须先预留接收空间。原子操作会多占用该存储体一拍，其他存储体仍可继续服务。四个存储体可以在一拍内各接收一次独立的普通访问，理论合计 64 B/拍。复制 16 字节通常需要一次读和一次写，不能把这个上限直接当作应用复制速度。

### AXI4 bulk profile / 突发数据接口

[`bf_axi128`](../rtl/bf_axi128.v) implements the documented subset of the [Arm AXI transaction rules, chapter A3](https://developer.arm.com/-/media/Arm%20Developer%20Community/PDF/IHI0022H_amba_axi_protocol_spec.pdf#page=48). The `s_mem_*` port is a target. It does not initiate DDR transactions. It is separate from the 32-bit AXI4-Lite control port.

- 32-bit byte addresses, 4-bit IDs, `AxBURST=INCR`, `AxSIZE=4`, `AxLOCK=0`. Aligned 16-byte transfers, 1–256 beats per burst. Split at every 4 KiB boundary. Each write carries a 16-bit byte enable.
- One accepted burst per direction at a time. Four-entry data buffers. AW, W and AR handshakes are independent. W may arrive before AW. Read and write contend for P5 with alternating preference. The return channel holds payload and ID while stalled.
- An address outside the aperture returns DECERR. Unsupported size, burst, lock, alignment or boundary returns SLVERR. Invalid requests still drain or emit `LEN+1` beats, with zero data on failed reads. An inconsistent WLAST returns SLVERR and suppresses that beat and the remainder. Previously accepted writes stand. AWLEN defines the required count, so a manager that stops sending too soon will stall.

每个方向最多有一个在途突发，两个方向共享 P5。主机需要等写应答后再发布依赖数据的任务。总线错误不能当作回滚机制。这里没有宽窄转换器、多 ID 重排、缓存维护、跨时钟桥或完整 AXI 合规认证。

## DMA queues / 搬运队列

[`bf_xdma`](../rtl/bf_xdma.v) snapshots the staged fields on a successful SUBMIT. Four credits per channel cover **queued + running + completed but unpopped** commands. A [four-entry FIFO](../rtl/bf_fifo4.v) decouples the read and write sides. Commands and completions stay ordered within a channel. Across channels the application must order dependent buffers explicitly.

每个通道可以容纳四条尚未回收的命令。完成后需要读取队首记录并写 POP 归还名额。CPU 或主机首次写入参数后会取得这个通道的控制权。另一方只能读状态和结果。最后一个完成记录出队且没有暂存参数时释放所有权。放弃暂存参数不会取消已提交任务。CPU 重新启动或撤销时清理 CPU 所有的队列，主机持有的记录保留。装载器会拒绝在新 DMA 忙时启动程序。

| Offset | Access | Field |
|---|---|---|
| `00, 04` | R/W | Source, destination. Absolute byte addresses. Fill ignores source. |
| `08, 0C` | R/W | Row bytes and row count. Reset row count is 1. |
| `10, 14` | R/W | Source and destination row pitches in bytes. One-row commands ignore them. |
| `18` | R/W | 32-bit fill pattern repeated from each row start. |
| `1C` | W | SUBMIT. High 16 bits tag, bit 1 interrupt enable, bit 0 fill. Bits 15 through 2 must be zero. |
| `20` | R | Bit 0 busy, 1 completion available, 2 full, 3 IRQ, bits 6..4 credits used, 10..8 completion count, 11 staging dirty, 12 owned, 13 host owner, 14 executing. |
| `24` | R | Oldest completion. High 16 tag, bits 7..4 error, bit 3 local source, 2 local destination, 1 interrupt enabled, 0 fill. |
| `28, 2C` | R | Useful bytes written and active engine clocks. |
| `30, 34` | R | Read and write request clocks without a grant. |
| `38` | W | 1 pops the head, 2 abandons staging. |

Use full-word control writes. An empty POP, a full SUBMIT, nonzero reserved action bits or an unauthorized writer gives a bus error. A valid submit with a malformed descriptor instead produces an ordered error completion with zero bytes and no data requests. The first failing rule wins.

| Error | Rule / 检查 |
|---|---|
| 1 | Row length 1–262,144 bytes and count 1–4,096. |
| 2 | Bases are 16-byte aligned. Shared RAM only, except that a CPU-issued DMA 0 descriptor can name up to one private endpoint. |
| 3 | Multiple rows require 16-byte aligned pitches at least the row width and below 262,144. Fill ignores the source pitch. |
| 4 | `base + (rows−1) × pitch + width` must fit each endpoint. |
| 5 | Shared source and destination bounding intervals may not overlap. This also rejects some disjoint interleaved layouts. |

A partial last beat writes only the valid bytes of each row. The tail **read** may fetch the entire source line. The IRQ is a level from an enabled **head** completion, ORed with the other channel and classic DMA into B32 `CAUSE=2`. Inspect the sources, consume records and acknowledge the classic DMA if necessary before IRET. A non-interrupting head can hide a later interrupting record. A private RAM collision gives the CPU the first slot and a waiting DMA the next slot.

### Counters / 性能计数器

At `0x40006000` the read-only words `+00, +04, +08, +0C` return `0x584D454D`, `0x00060900`, `262144` and `0x08041004` (ports, banks, line bytes, credits). At `+10` bits 0–1 are busy and 2–3 IRQ, channel 0 first in each pair.

| Offset | Meaning |
|---|---|
| `14` | Write bit 0 to count and bit 1 to clear. Use 3 to clear and start, 0 to freeze. Bit 0 reads back. |
| `18, 1C` | Counted clocks, clocks with at least one grant. |
| `20 + 4b` / `30 + 4b` | Accepted requests / extra atomic writeback clocks for bank b. |
| `40 + 16p` | Four words for port p. Grants, lost grants, longest consecutive wait, ordinary writes. |
| `C0, C4` | Local DMA beats and lost local grants. |

Offsets are hex with decimal multipliers. Totals wrap at 32 bits. Atomic grants count once. The following writeback has its own count. The host freezes the counters before reading multiple registers. Its start and stop transactions add clocks to the hardware counter interval. The UI reports the explicitly sampled command window and independently checks the grant, wait, lock and write counts.

## Programming / Fox 与主机

`use fabric;` links [checked functions](../site/lib/fabric.fox2). Fox takes **byte offsets** relative to `0x20000000`. The assembler and AXI interfaces use absolute addresses. The following example uses both DMA channels.

```c
use fabric;
u32 tile[4] @ 0;
u32 old;
void main() {
    shared_write(256, 0);
    old = shared_ticket(256);
    dma_fill(1, 0, 16, 7);
    dma_wait(1);
    dma_load(tile, 0, 10);
    if (dma_wait(0) != 10) trap();
    tile[0] += 5;
    dma_store(tile, 64, 11);
    if (dma_wait(0) != 11) trap();
}
```

This writes `[12,7,7,7]` at shared offset 64. In a program with more workers, initialize the shared counter once before releasing workers. Explicitly publish only after all producer writes have completed. Wait for acquisition, use the data and then release through the ordinary mapping. A ticket assigns a unique task. It does not say the task is finished. Race-free use of non-atomic data remains the caller's responsibility.

| Fox function | Behavior / 约定 |
|---|---|
| `shared_read(offset)`, `shared_write(offset,value)` | Aligned 32-bit access. |
| `shared_ticket(offset)`, `shared_try_lock(offset)`, `shared_unlock(offset)` | Old counter, nonzero on successful lock acquisition, ordinary zero store. |
| `dma_load(array,offset,tag)`, `dma_store(array,offset,tag)` | Channel 0 copies an entire 16-byte-aligned static global array. Up to 65,535 for the tag. |
| `dma_gather(array,offset,tag,width,pitch)`, `dma_scatter(...)` | Channel 0 copies rows. Tag, row width and shared pitch must be compile-time constants. Width divides the array byte length and both strides are multiples of 16 below 65,536. The local side is packed. |
| `dma_copy(ch,src,dst,bytes)`, `dma_fill(ch,dst,bytes,word)` | Shared offsets only. Both channels. Tag 0. |
| `gpu_begin`, `gpu_emit`, `gpu_arg`, `gpu_launch`, `gpu_done`, `gpu_wait`, `gpu_release` | [G7 program upload, launch and completion](g7.md) on the CPU. |
| `dma_ready(ch)`, `dma_wait(ch)` | Check for a result, or wait for and pop the oldest result. Returns its tag. Empty wait, host ownership, invalid transfer or exhausted submit credits trap. |

DMA 函数发出命令后返回，复用数组前需要 `dma_wait`。提交不会隐式等待另一个通道。取号用于领任务，完成记录用于确认结果可用。Fox 不会把栈对象或任意裸指针交给 DMA。使用 CPU 和主机共同管理队列时要先协商通道归属，库中的状态检查不能代替两方之间的互斥协议。

### Replay / 复现

Run in the repository root with Node.js 20+ and Python 3.10+. The prebuilt model is checked in. Tool requirements for independent RTL execution are in [verification](verification.md).

```sh
node sim/xmem-axi.cjs --stress
node sim/xmem-check.cjs --stress
node sim/xmem-workloads.cjs --stress
python scripts/fabric_kit.py
node tools/fox.cjs run site/tiles.fox2 --frames 33
node tools/fox.cjs run site/tiles.fox2 --held 32 --frames 33 --xmem-in generated/tile-input.bin --xmem-out generated/replay.bin --range 32768,65536
node tools/fox.cjs run site/batch.fox2 --frames 11 --xmem-in generated/batch-input.bin --xmem-out generated/scores.bin --range 131072,480
python reproduce.py --fabric-only
python sim/soc-ui.py
```

The [host driver](../site/xmem.js) splits bursts at 4 KiB boundaries. CLI input starts at offset 0. Use a nonempty whole number of words. A download range is `byte_offset,byte_count` with 16-byte alignment at the start and a whole number of words. In `tiles` bit 5 of KEY selects host input, bit 0 disables prefetch. The self-contained version generates seed 13 on B32. In the CLI replay, the complete 98,308-byte input file includes space for C and the task counter. Upload takes 6,195 clocks. The browser benchmark uploads only A and Bᵀ plus one counter write in 2,067 clocks. CPU work and final results agree.

- [`tiles.fox2`](../site/tiles.fox2) places signed INT8 A at byte 0 and Bᵀ at 16,384, each row-major 128 × 128. C starts at 32,768 and contains 16,384 little-endian INT32 words. Initialize the counter at 98,304 to zero. One ticket covers sixteen rows and four 16 × 32 output blocks. Each SHOW publishes one block. The 33rd dispatch halts. The two 4 KiB B buffers alternate.
- [`batch.fox2`](../site/batch.fox2) needs a host. Write little-endian `0x39465842` and a count from 1 to 2,000 at offsets 0 and 4. Place 1,776 signed bytes of weights at 16, 34 INT32 biases at 1,792, and 64 bytes per image at 2,048, values 0–63. At offset 131,072 each output occupies 48 bytes containing ten INT32 scores, prediction and kernel clocks. Class 10 marks a blank. One SHOW per image, then HLT.

### Sharing a task / 多个执行者怎样分工

The [second Verilator pass](../sim/nativemem.cpp) restarts the exact same matrix image after replacing every output word with `0xDEADBEEF`. B32 and [two C++ test clients](../sim/peers.hpp) all atomically increment the word at shared offset 98,304. Each software client accepts two stripes, fetches the rows and weights from its own native socket and returns its products through that socket. B32 stops claiming work on ticket 8. Its 16 SHOWs and 262,144 DOT8 retirements account for the other four stripes. The host checks all eight owners, completion counts and all 16,384 results through AXI4.

第二轮由 B32 和两个软件测试端共同领任务，实际分工为 4 + 2 + 2，每份任务覆盖 16 行。原始输入只能从端口读取。原生端口与 DMA 在同一拍都获准的情况出现了 640 次。整个输出区会预先填入正常点积不可能产生的值，防止漏写被上一轮结果掩盖。测试端的乘法由 C++ 完成，没有建模运算延迟。这一轮只检验分工、端口和数据正确性。下面的性能数字来自 B32 独立运行。

## Reading the numbers / 如何解读性能

| Experiment | Simulation result |
|---|---|
| [Copy 1 KiB](https://liduo111.github.io/Bitfox8/?lab=soc&mode=copy&v=7.0.0) | Setup through final poll 1,551 → 93 clocks, 16.68×. New engine alone 66. |
| Same round trip | Legacy 768 + 1,551 + 6 + 768 = 3,093. New 66 + 93 + 21 + 67 = 247 clocks, 12.52×. |
| [Tickets](https://liduo111.github.io/Bitfox8/?lab=soc&mode=tickets&v=7.0.0) | 64 operations in 128 clocks on one counter, 64 clocks on two independent counters. Only the first produces globally unique tickets. |
| [Matrix](https://liduo111.github.io/Bitfox8/?lab=soc&mode=matrix&v=7.0.0) | CPU clocks for 32 × 32 × 32, serial 3,277,717 and prefetch 3,277,813. For 16 × 32 × 128, serial 2,437,089 and prefetch 2,431,761. |
| Best matrix | 2,067 input + 2,431,794 running (33 dispatch edges) + 4,144 readback = 2,438,005. Separate load and launch 7,242. |
| [Digit batch](https://liduo111.github.io/Bitfox8/?lab=soc&mode=digits&v=7.0.0) | 10 images, 170 + 47,621 + 33 = 47,824. Separate boot 5,277. For 2,000 synthetic inputs, 9,460,655 total excluding boot. |

The first copy compares classic B32 DMA over its 4 KiB scratchpad to the new path under identical host-driven payloads. The end-to-end comparison also changes the host transport from word accesses to bursts. The timestamp window excludes reset, instrumentation, rendering and human pauses. It says nothing about wall-clock throughput on a board.

[![完成 32 个分块 / completed matrix](../docs/images/soc-matrix.png)](https://liduo111.github.io/Bitfox8/?lab=soc&mode=matrix&v=7.0.0)

矩阵计算的主要收益来自改变分块形状。把 128 项一次累加完，省去四段部分和的合并。虽然输入读取从 8,192 个块增加到 9,216 个，指令数却显著下降。新布局里预取只省下 5,328 个 CPU 周期，旧布局反而多用 96 个周期。DMA 和 CPU 争抢本地内存时，盲目预取可能拖慢任务。批量识别仍由 B32 做点积，真实的计算内核没有因为总线升级而自动提速。

[Verilator](../reports/nativemem-test.log) loaded BFX2 over AXI4-Lite and checked all 16,384 products through the burst interface. The [full console test](../reports/native32-test.log) overlapped a 128 KiB transfer with graphics and active scan, while two native clients obtained 1,677,628 ordered tickets. The [display comparison](../reports/b32-capture.log) checks 921,600 pixels and 2,400 PCM samples. A [separate oracle](../experiments/fabric/verify.py) in the downloadable kit checks the actual traces and binary results.

[7-series out-of-context mapping](../reports/xc7-blocks.txt) estimates 72,166 logic cells, 96 RAMB36E1 and 328 DSP48E1 for XMEM including G7. The B32 subsystem **including XMEM** uses an estimated 75,515 logic cells, 132 RAMB36E1 and 336 DSP48E1. These nested counts overlap. V6 graphics, pins, placement, routing, timing and board measurements remain separate.

G7 已接入 P6 / P7。接入更多加速器需要复核端口竞争、响应归属与任务隔离。接入第二个 CPU 前还需要定义独立启动与故障隔离、每核中断、任务通知、内存顺序、队列所有权与缓存策略。当前无缓存、单时钟、可信请求源的约束必须在扩展时重新评估。
