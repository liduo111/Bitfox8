# Bitfox 8 V7.0 · SoC bus / 总线接口规范

[G7 command port / 计算单元](g7.md) · Probe `FEATURES[7]` before using `0x40006800..0x40006FFF`. G7 shares the P6/P7 arbiters with native requesters in the B32 configuration.

[V6.9 shared data path / 共享内存与高速通路](fabric.md) · Probe bit 6 of `FEATURES` before accessing `0x20000000` or `0x40006000`. The 32-bit control fabric below retains its original device map. B32 adds a separate 128-bit burst target and two native ports. 旧的 DMA 和 4 KiB 共享区仍按下文工作。

[看游戏记录](https://liduo111.github.io/Bitfox8/?game=road&bus=game) · [Run DMA](https://liduo111.github.io/Bitfox8/?bus=dma) · [Fault injection](https://liduo111.github.io/Bitfox8/?bus=fault) · [RTL map](../rtl/bf_map.vh) · [Tests](../sim/bus.sv) · [Report](../reports/bus.log)

## CPU configurations / 处理器配置

The default 8-bit target keeps its existing local registers and BFX1 window. The [B32 target](b32.md) uses the same AXI adapters, arbitration and shared devices. Its local 0x0000–0x3FFF byte range bypasses the bus for 16 KiB of private SRAM. Only SHOW reaches the old control window. B32 reads keys with IN and publishes scene bytes with OUT. Host loader windows are mutually exclusive. Read the monitor version and loader identity before programming a target.

B32 的程序槽和私有 RAM 各自独立，下面的指针窗口、菜单和页切换只适用于 8 位核。两种配置都能访问共享 SRAM、DMA、监视器、图形程序和外设。请按[装载顺序](b32.md)核对 BFX2 长度、入口和 CRC。

## 先看一次真实写入

在游戏里打开「总线分析」。从表格最后一行往前看，通常能看到 `DRAW` 和 `SHOW`。在《暮色飞驰》中，CPU 先用 `STA DRAW` 选中显示列表，再用 `SHOW` 通知绘图电路。前者写地址 `4000001C`，后者向 `40000020` 写 1。CPU 收到成功应答才提交相应指令。在等待期间，程序计数器和操作数保持不变。

点「DMA 搬运」后，独立的测试主机 HOST 配置好地址和长度，启动 DMA 并轮询状态。图中 DMA 的绿色和橙色条交替出现，每一对代表一次源读取和一次目的写入。HOST 最后逐字读回并核对 32 字节，清除完成标志。点「异常应答」可复现三次访问错误，并读回错误计数和芯片标识。两个实验各自复位测试用模型，游戏现场保留。

![DMA 访问与 HOST 轮询交错](../docs/images/bus-dma.png)

## Where the transactions go

The [system](../rtl/bitfox_system.v) uses one rising-edge clock and synchronous active-high reset. The three [AXI4-Lite ingress ports](../rtl/bf_axil.v) buffer requests before a shared [decoder](../rtl/bf_fabric.v). The [CPU wrapper](../rtl/bf_soc.v) and [DMA](../rtl/bf_dma.v) have separate initiating adapters. The third port is available on the system top as `s_axi_*`. A separate synchronous local interface, `dev_*`, accepts requests at the device window.

~~~mermaid
flowchart LR
    ROM --> CPU
    RR <--> Loader[Host program store]
    Loader --> CPU
    CPU <--> Local
    CPU <-->|0| AXI[AXI4-Lite ports]
    DMA <-->|1| AXI
    Host[External manager] <-->|2| AXI
    AXI <--> RR[Round robin + decoder]
    RR <--> Local[Private RAM and controls]
    RR <--> Shared[4 KiB scratchpad]
    RR --> Registers[DMA and monitor registers]
    Registers --> DMA
    RR <--> Device[Local device slot]
    Local -->|Scene + SHOW| Graphics[PPU and V5 and V6]
    Graphics --> Pages[Independent video RAM]
    Pages --> Scan[Scanout]
~~~

The design uses the five channels in [Arm's AXI protocol reference](https://developer.arm.com/documentation/ihi0022/hc/) and [Arm's AXI introduction](https://developer.arm.com/-/media/Arm%20Developer%20Community/PDF/Learn%20the%20Architecture/102202_0100_01_Introduction_to_AMBA_AXI.pdf). The following limits are Bitfox design choices. No vendor protocol checker or certification is claimed.

| Contract | Bitfox 8 implementation |
|---|---|
| Width | 32-bit byte address and data. Aligned 4-byte transfers. Little endian. WSTRB bit 0 controls bits 7–0. |
| Acceptance | A channel transfers at a rising edge with VALID and READY. AW and W can arrive in either order. PROT is stored and forwarded to the device slot. It does not enforce isolation. |
| Outstanding | One read and one write per ingress. Independent R and B response buffers hold payload through backpressure. A pending half-write does not block reads. |
| Ordering | Each CPU or DMA adapter issues only one operation at a time. External software must wait for B before a dependent read. Concurrent AR and AW have no cross-channel order guarantee. |
| Arbitration | Ports rotate 0 → 1 → 2, skipping empty slots. An eligible persistent port waits for at most two other target completions. Within a port a waiting direction is held, then priority rotates. An incomplete AW/W pair is ineligible. |
| Completion | `tx_valid` marks a target completion, including errors. The tap reports owner, direction, address, data, strobe, response and extra target wait cycles. Response consumption may follow later. |
| Responses | OKAY = 0. SLVERR = 2 for alignment, access, register or target errors. DECERR = 3 for unmapped space or an absent device. Bad reads return zero. Scratchpad writes with zero strobe change nothing. |
| Reset | Flush all pending channels, responses, arbiter state, counters and DMA. Hold reset through a rising edge, reset the attached manager and device together, then release synchronously. Previous completed writes are not rolled back. |

### 中文接口要点

每路最多挂起一读一写。写地址 AW 和写数据 W 可以分开到达，写应答 B 和读应答 R 各自可等待。已经备齐请求的一路最多让另外两笔访问先完成。这个上界按目标完成次数计算，不能当作两个时钟。外部主机需要先等写应答，再发依赖该结果的读请求。复位清除未完成请求和 DMA 状态。共享内存没有复位清零保证，先写后读。

## Address map / 地址表

All values below are hexadecimal byte addresses. Retain the distinction between the 8-bit CPU operand and the 32-bit address on the bus.

| Address | Access | Function / 用途 |
|---|---|---|
| 00000000–000003BC | CPU direct | 240 private bytes, CPU 00–EF at 4 × operand, low byte only / 工作 RAM |
| 10000000–10000FFF | CPU window, DMA, host | 1,024 × 32-bit shared SRAM. Last word starts at 10000FFC / 共享区 |
| 40000000–40000018 | CPU direct | F0–F6 at 4-byte spacing, KEY, AUTO, SIN, BANK, PREF, EVENT, LAST. Only BANK and PREF writable. |
| 4000001C | CPU direct | F7 DRAW. RAM-backed list selector mirrored to graphics / 选择绘图列表 |
| 40000020 | CPU direct | SHOW writes 1. Successful retirement starts rendering / 启动绘制 |
| 40000024 | CPU direct | F8–FB PTR0–PTR3, low two bits forced to zero / 32 位指针 |
| 40001000–40001010 | CPU window, host | DMA registers below / 搬运控制 |
| 40002000–4000201C | CPU window, host | Read-only monitor / 状态与诊断 |
| 40003000–40003038 | CPU window, host | V6 shader, mesh and performance registers / 着色、模型和性能 |
| 40004000–4000402C | host, B8 only | BFX1 program loading, mode, launch and CPU counters / 8 位核双槽装载与计数 |
| 40005000–4000502C | host, B32 only | BFX2 staging, CRC, launch and counters / 32 位核双槽装载与计数 |
| 50000000–5000FFFF | CPU window, host | External local target when present / 可插入的外设窗口 |

**Bank 6 input.** On the [racing cartridge](ridge.md), KEY bits 0–3 are left, right, boost and brake. Physical raw bits 4–5 feed the two pedals. EVENT remains the previous, next, A and B edge nibble. Other programs still see only the two directions in KEY. DRAW = 6 in bank 6 selects the course. Mesh-control bits 29 and 30 select the depth and order diagnostics. The host OBJ upload capacity is unchanged.

**试驾实验。** [主机 INT8 网络](compute.md) 仅在选中试驾时通过外部主机口借用共享 SRAM 开头的 296 字节。乘加在主机执行，未新增计算指令和设备寄存器。

**Compatibility.** F8–FF previously addressed spare private RAM. They are now reserved. V6.1 added bank 6 and changed the launcher. V6.5 retains all seven classic images. Existing cartridge binaries remain identical. Custom firmware using those eight bytes must move its variables. A reset, bank change or retry clears the pointer. A bank change leaves the shared SRAM, DMA and diagnostics alone. Host access and indirect CPU access to private slots are rejected. A CPU error freezes the offending instruction and raises `cpu_fault` until reset. The host can still read diagnostics.

**8 位 CPU 怎样用 32 位地址。** F8 到 FB 是指针的低字节到高字节。FC 到 FF 即 DATA0 到 DATA3，读写指针选中那个字的四个字节。示例假设刚刚复位，写完后共享内存地址 10000002 的字节为 AB。总线上的地址是 10000000，写掩码为 0100。

~~~asm
LDI $10
STA PTR3
LDI $AB
STA DATA2
LDA DATA2
~~~

四次字节访问各自独立。多方共享同一个字时需先约定所有权，不能把连续四次读取当成原子快照。尤其是读取变化中的 32 位计数器时，可以高位、低位、高位依次读取并在高位变化后重试。自制旧程序若在 F8–FF 存放变量，需要迁移到 00–EF。现有七页固件未用这八个地址。

### DMA / 搬运引擎

| Offset from 40001000 | Register | Behavior |
|---|---|---|
| 00 | SRC | Source byte address / 源地址 |
| 04 | DST | Destination byte address / 目标地址 |
| 08 | COUNT | Number of 32-bit words, 1–1024 / 字数 |
| 0C | CTRL / STATUS | Write bit 0 to start. Read bit 0 for BUSY. Bits 1 DONE and 2 ERROR are sticky, write one to clear. |
| 10 | COPIED | Completed destination writes, read only / 已复制字数 |

Program SRC, DST and COUNT while idle. Write START last. DMA raises `dma_irq` whenever DONE or ERROR is set. Bitfox 8 polls status in firmware. B32 can take a DMA interrupt with CAUSE = 2. The [handler example](../site/copy.b32) acknowledges the device before returning. A new START clears prior completion flags and validates both aligned ranges before issuing traffic. Zero length, overflow, out-of-range endpoints and partial overlap set ERROR without a transfer. Identical source and destination are allowed. A rejected configuration is a DMA error, distinct from a bus response error. Nonempty configuration writes while busy return SLVERR. Each word takes one bus read and one bus write. No caching, bursts or atomic descriptor snapshot across multiple managers. Use a single configuration owner at a time.

[裸机自测程序](../site/dma.asm) 在独立验证时装入第 3 页，写入测试字 42463835，再把它从 10000000 复制到 10000040。程序轮询完成位，写 1 清除，检查四个字节，最后把通过标志写到 RAM 02。测试镜像保存在 generated/dma_test.mem，正式卡带 ROM 共有七页。中断线已引出，当前 CPU 用轮询。

### Monitor / 诊断

Offsets from 40002000 are 00 ID = 42463835, 04 VERSION = 00060500 for Bitfox 8 or 00060600 for B32, 08 FEATURES (bits 0–5 for shared RAM, DMA, host, device present, V6 and the program loader, bit 6 for the B32 shared-memory extension, bit 7 for the G7 compute GPU), 0C completions, 10 bus errors, 14 extra target wait cycles, 18 last failing address, 1C video status. The latter has PPU busy, V5 busy, display live and selected V5 in bits 0–3, V5 FIFO depth in bits 7–4, V6 busy in bit 8 and selected V6 in bit 9. Counters wrap at 32 bits. Each monitor read sees the count before its own completion. In the browser's isolated experiment the video input is tied to zero. Full video status is wired at the system top.

### CPU programs / 程序装载

The [BFX1 interface](isa65.md) is a host-only control window. Staging can overlap execution in the other slot. Commit, mode selection and launch need the launcher idle and ready. In the [upload trace](https://liduo111.github.io/Bitfox8/?bus=program&v=6.6.0), an independent host submits the default 214-word racer and verifies the published header. This takes 222 transactions. The launch command is separate.

新版 CPU 可以用私有指令在一拍内操作 00–EF。内存与场景镜像同时更新。经典读写、外设寄存器和 SHOW 仍有总线记录。指令取出、私有访问、像素传输不经过仲裁。计数器可分别读出已执行指令、执行周期、私有操作数和等待周期。完整回放见[对照表](fox.md)。

### V6 graphics / 图形寄存器

[Shader trace](https://liduo111.github.io/Bitfox8/?bus=shader) · [CPU upload](../site/pixel.asm) · [Hardware registers](../rtl/bf_shader_regs.v) · [ISA and mesh format](gpu6.md)

| Offset from 40003000 | Access | Function / 用途 |
|---|---|---|
| 00–1C | RW | Eight 32-bit shadow slots in 4-byte steps, honoring WSTRB / 八条暂存指令 |
| 20 | RW | Low byte 0–8 publishes all slots and active length atomically. Zero bypasses. Read returns active length / 提交长度 |
| 24, 28 | RO | Last completed V6 clocks and accepted foreground pixel writes / 绘制时钟与前景写入 |
| 2C | RO | 06080408 identifies architecture 6, eight lanes, four physical stages and eight instruction slots |
| 30 | RW | One staged mesh word with byte strobes / 模型数据暂存 |
| 34 | RW | Read word count. Low byte 1 pushes a word, 2 rewinds the buffer / 提交一个字或清空计数 |
| 38 | RW | Camera and mesh mode control / 相机与模式 |

The camera word uses bit 31 for mesh mode, 30 to disable depth tests, 29 to display depth, 27 to bypass lighting, 23–16 for pitch, 15–8 for yaw and 7–0 for scale. Leave other bits zero. To replace geometry, disable mesh mode, wait for video status bit 8 to clear, rewind, then write each word to +30 and push it with +34. Enable mesh mode only after a nonempty multiple of four words. Push and rewind are protected during active rendering and while mesh mode is enabled. The maximum count is 1,020 words. Invalid writes return SLVERR and preserve the previous state.

The CPU's pointer window and host can each program these registers. Use one uploader at a time. The shadow slots are readable before commit. The pixel pipeline captures the last published program, time and camera at a game SHOW. A commit on that same edge applies to the following draw. The browser trace replays the selected program on an independent host instance, defaulting to the four-instruction neon preset for identity.

8 位 CPU 先把指针指向 `40003000`，再用 DATA0–DATA3 从低字节到高字节写机器码。写 `40003020` 的低字节发布整组指令，下一次游戏 SHOW 才锁定它。改写模型前先清除模式位，等待视频状态第 8 位清零。向 `40003034` 写 2 清空计数，每写完一个 32 位数据字再写 1 入队。模型启用时和绘制进行中都禁止改动队列。切换程序页不清空已发布的着色程序，硬件复位恢复原色。

![An AXI upload and readback](../docs/images/bus-shader.png)

### Plugging in an accelerator / 加速器接入

1. Drive `dev_present` high for a connected peripheral. Keep it fixed during execution. Decode the low 16 address bits. The fabric holds direction, address, data, strobe and PROT stable while waiting. Commit side effects only at `dev_valid && dev_ready && !dev_error`. Present read data in that cycle.
2. Accept within 32 target cycles. READY on the last cycle succeeds. Otherwise the fabric responds SLVERR and withdraws the local request. Drop any unaccepted work. This timeout applies only to the local target. AXI responses already offered remain valid until accepted.
3. Use the external AXI manager port for shared data. Keep AXI VALID inputs low and tie unused inputs to zero when no initiator is attached. With no peripheral, tie `dev_present`, `dev_ready`, `dev_error` and `dev_rdata` low. Cross clock domains through a dedicated bridge if needed.
4. For a future tensor accelerator test, agree on input/output buffer ownership, arithmetic and completion rules, compare to a software reference, then measure traffic. Large textures, weights and framebuffers will need a separate bandwidth evaluation.

其他外部加速器可在 50000000 窗口实现启动、参数、状态寄存器，用 B32 的 [P6 或 P7](fabric.md) 读写共享区。外设必须在 32 拍内接收命令，长计算通过状态寄存器汇报。不能等整次计算结束才接收启动写入。V6 图形 GPU 继续使用本地显示列表和独立显存。像素扫描和指令 ROM 有自己的通路。G7 算术数据使用共享 SRAM。B32 支持独立的 AXI4 突发数据端口，尚无缓存一致性协议、DDR 控制器或 NPU。

## Evidence / 验收

- [Directed RTL](../reports/bus.log) checks independent channel arrival, backpressure, all 16 masks, fairness, timeout, reset, CPU faults, DMA bounds and a firmware launch. The 32-word contention case counts 42 CPU, 64 DMA and 64 host completions while busy.
- [Full-system simulation](../reports/native-test.log) and [browser replay](../reports/comparison.log) independently count 2,653 reads and 1,604 writes. The browser records up to 4,096 completions per displayed update. Its graph counts the CPU stage through SHOW or the isolated experiment, excluding pixel rendering and idle raster clocks.
- [WASM regression](../sim/lab.cjs) exercises the host port and the last legal SRAM word. [Chrome](../reports/ui.log) checks trace selection, shader loading, DMA, error injection and CSV export. These are simulation results. Board timing, physical memory inference and protocol certification remain open.
