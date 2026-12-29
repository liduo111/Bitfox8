# Fox 1.0 · 从源码到一场赛车 / From source to the finish line

Fox 1.0 targets the 8-bit CPU. For 32-bit programs use [Fox 2.0](fox2.md) or the [B32 assembler](b32.md). B32 新源码请使用 `.fox2`。 Fox 的 BFX1 文件仍由原 8 位核运行。

[在线编译 · Open Fox](https://liduo111.github.io/Bitfox8/?lab=fox&v=7.0.0) · [程序文件 · BFX1](isa65.md) · [赛车 · Ridgeline](ridge.md) · [核对结果 · Evidence](../reports/fox-video.log)

## 改一行，跑两场

打开 [Fox 工作台](https://liduo111.github.io/Bitfox8/?lab=fox&v=7.0.0)。左侧是 [ridge.fox](../site/ridge.fox) 的全部驾驶逻辑，右侧是独立芯片模型的实时输出。浏览器在本地编译，离线版也可以运行。

1. 原版第 4 行是 `const u8 BOOST_SPEED = 10;`。向前追车时会用增压，时速表最高显示 300 km/h。
2. 点「改到 360 km/h」。编辑器把 `10` 改成 `12`。此时旧预览会暂停。按 **Ctrl + Enter** 或点「编译」，新程序经过 AXI 写入预览芯片。两个版本的程序大小相同，校验值由 `BD12` 变为 `A935`。
3. 点「装载并运行」把新程序交给主机。按 ← → 转向、↑ 增压、↓ 刹车。看自动驾驶时不要按方向键。两次自动比赛都能以 3 点耐久获得第一名，分别需要 476 和 426 次更新。按游戏每秒更新 30 次折算，成绩是 15.87 秒和 14.20 秒。
4. 两个下载按钮分别保存可编辑的 `.fox` 和可直接装载的 `.bfx`，还可下载 `.asm` 检查编译结果。「打开文件」接受 Fox 源码和程序镜像。载入镜像时看到的是反汇编。刷新网页会清除草稿，复位主机会恢复出厂程序。

![两份独立 CPU 和 GPU 在同一更新序号上的画面 / Separate chips, same update](../docs/images/fox-tunes.png)

**Try it in English.** Open [the editor](https://liduo111.github.io/Bitfox8/?lab=fox&v=7.0.0), change `BOOST_SPEED` on line 4 from 10 to 12 and press **Ctrl + Enter**. The preview starts a new run. Click **装载并运行** to upload into the main console. Leave the arrow keys alone to watch the CPU win. Steer with left/right, boost with up and brake with down. **打开文件** opens a local source or image. Save the source before reloading the page. **复位** on the console restores the built-in program.

The editor, debugger and main console use distinct instances of the same compiled circuit. When the editor is open, the main game is suspended. Changing an expression does not patch the running RAM. Both the preview and main console load instructions through the host interface. The [side-by-side film](https://github.com/liduo111/Bitfox8/releases/download/v6.5.0/Bitfox8-V6.5-demo.mp4) pairs the two ROM variants by game update. The labels belong to the recording layout. The scanouts and engine samples come from the models.

## 一行代码经过了什么 / Follow one statement

赛车里有一件 8 位 CPU 很常做的事。速度只占 1 字节，里程占 2 字节。假设当前里程为 254，本次加 6，新值是 260。RAM 地址 0 存低字节 4，地址 1 存高字节 1。编译器要正确处理从低字节传来的进位。

~~~c
u16 distance @ 0;
u8 speed @ 7 = 6;

void main() {
    distance = 254;
    distance += speed;
    halt();
}
~~~

把这个小程序粘进「新建」即可验证，观察 `distance` 的值。要看完整赛车中同一句话，打开[指令调试](https://liduo111.github.io/Bitfox8/?lab=fox&tab=debug&v=7.0.0)，点击第 81 行 `distance += speed;`。出厂优化版的[地址表](../generated/ridge65.map.json)会把这行关联到下列四条指令。小程序的绝对地址会不同。

| PC | Word | Assembly | What runs on the CPU / 电路动作 |
|---|---|---|---|
| `04B` | `4007` | `LDF $07` | Read speed into A / 取速度 |
| `04C` | `5200` | `ADDTO $00` | Add to the low byte and write it back / 加低字节，产生进位 C |
| `04D` | `C04F` | `JNC $04F` | Skip the next operation when C is clear / 无进位时跳过下一条 |
| `04E` | `4E01` | `INC $01` | Increment the high byte / 有进位时更新高字节 |

Click a machine instruction to set a breakpoint **before** it executes. **运行至 SHOW** stops at the next breakpoint, frame boundary or halt. **单步** retires one instruction, including any bus wait. **复位** inside the debugger restarts just that instance. Follow A, X, Z, C, the return depth SP and named RAM bytes. Source lines can have several instructions, or none after optimization. Stepping follows the actual PC.

[Tokenizer and parser](../site/fox-parse.js) → [names, types, call graph and RAM allocation](../site/fox-check.js) → [instruction selection and branch layout](../site/fox.js) → [assembler](../site/machine.js) → [BFX1](../site/program.js) → [AXI loader](../rtl/bf_program.v) → [Bitfox 8](../rtl/bitfox8.v). Node and the workbench share these JavaScript modules. Fox source is never evaluated as JavaScript. The compiled 16-bit words run on the Verilog CPU model. The [scene contract](ridge.md) supplies fixed RAM addresses for the GPU and engine sound.

## 写自己的程序 / Language reference

| Feature | Fox 1.0 |
|---|---|
| Entry / 入口 | One `void main()`. Global initialization runs first. Returning from main halts. No operating system required. |
| Integers / 整数 | Unsigned `u8` and `u16`. Decimal, `0x` and `0b` literals use the smallest width that fits. `true` = 1, `false` = 0. `u16` stores the low byte first. |
| Arithmetic / 运算 | `+ - * / %` wrap to the wider operand width. Unsigned division truncates. A constant zero divisor is an error. Dynamic zero traps. Use `mul16(a,b)` for the full product of two bytes. |
| Logic / 逻辑 | `&`, `\|`, `^`, `~`, `<<` and `>>`. Shift counts are constant and smaller than the left operand width. Comparisons and `!` produce 0 or 1. `&&`, `\|\|` and `?:` evaluate only the required arms. |
| Conversion / 位宽 | Widening zero-extends. Use `u8(value)` for intentional truncation. `u16(a) + b` widens before addition. `u16(a + b)` preserves an earlier byte wrap when both inputs are bytes. |
| Storage / 存储 | Global or block-scoped variables, `const` scalars, one-dimensional fixed arrays, optional initializer lists. Global initializers must be constant. Unspecified values start at zero. Index checks run before memory access. |
| Addresses / 绑定 | `u8 car @ 2 = 128;` binds a global to byte 2. Automatic allocation starts at `$20`. Variables, parameters and temporary slots share the 240 private bytes. Adjacent `u16` values use two bytes each. |
| Flow / 控制流 | Blocks, `if/else`, `while`, `for`, `break`, `continue`, `return`, assignments and compound assignments. Postfix `++` and `--` are statements or loop steps. |
| Procedures / 函数 | Typed arguments passed by value into static slots. Byte results in A, word results in X:A. At most 16 nested calls. Recursive call cycles are diagnosed. No heap, pointers, structures or floating point. |
| Intrinsics / 内置函数 | `min(a,b)`, `max(a,b)`, `mul16(a,b)`, `asr8(a,k)`, `sin8(phase)`, `show()` and `halt()`. Arithmetic right shift sign-fills a byte. Sine reads the hardware table. |
| I/O / 外设 | `KEY AUTO BANK PREF EVENT LAST DRAW PTR0..3 DATA0..3` use the [mapped bus](bus.md). Use `sin8` to set the index before a sine read. `show()` submits the current state and yields. The next dispatch resumes at the following instruction. |
| Syntax / 书写 | Case-sensitive ASCII names, `//` and `/* */` comments. Source limit 131,072 characters and 32,000 tokens. See [parser](../site/fox-parse.js) for nesting limits. |

**两个容易踩的坑。** 例如 `u8 a = 250;`，`u16 x = a + 10;` 得到 4。想得到 260 就写 `u16 x = u16(a) + 10;`。其次，`@` 会让变量直接驱动现有场景。`$0E` 是游戏结算字节，非零时主机会停留在结算画面。一般运算程序让编译器自己分配地址就好。游戏每轮要执行 `show()`，纯运算程序可用 `halt()` 停下查看 RAM。

The scene number chooses existing peripherals and a renderer. Changing the race rules is a software change. A new drawing primitive or sound channel may require a different GPU program or changes to RTL. The current race uses a 4-bit engine-speed input. Keep its speed constants between 3 and 15 to stay in the tested gameplay range.

## 命令行 / Command line

Use Node.js 20+ in the repository root. No npm install is needed for the CLI. `compile` emits a portable image. `run` uses the bundled WebAssembly circuit, stopping at HLT, the requested SHOW count or the game result. Use the browser for live input, video and sound.

~~~sh
node tools/fox.cjs compile site/ridge.fox -o generated/demo.bfx --asm generated/demo.asm --map generated/demo.json
node tools/fox.cjs inspect generated/demo.bfx
node tools/fox.cjs run generated/demo.bfx --frames 500
node tools/fox.cjs run site/ridge.fox --frames 500 --no-opt
node tools/fox.cjs run site/dot.fox --json
node tools/fox.cjs compile generated/demo.asm -o generated/reassembled.bfx --entry 0 --target 6
~~~

`--held` supplies a six-bit controller mask. `--budget` caps instructions per dispatch, default 65,536. `--target` selects an existing scene. Scene 3 belongs to the launcher. `--entry` is a word address for assembly. Fox starts at 0. `--json` includes RAM and counters when running, as well as variable values when compiling from source. A standalone image has no source names.

[向量点积](https://liduo111.github.io/Bitfox8/?lab=fox&example=dot&v=7.0.0)的 [dot.fox](../site/dot.fox) 把两组各 8 个无符号字节逐对相乘，累加到 `u16 result`。结果是 1,756。点击 `MULF` 设置断点，可以观察高位写进 X、低位写进 A。优化后执行 166 条指令，关闭优化时为 273 条。带符号 INT8 网络已在 [Fox 2 与 B32](fox2.md) 上运行。独立加速器仍处于[实验规划](compute.md)阶段。

![Fox debugger at a multiplication / 乘法断点](../docs/images/fox-dot.png)

## 性能要拆开看 / Separate hardware and compiler effects

[Measured counters](../generated/fox-stats.json) · [replay code](../sim/fox-race.cjs) · [full evidence](../reports/fox-video.log) · [historical display change](../reports/hud-diff.log)

| Same 476 updates | Words | Retired | CPU clocks | AXI wait clocks | CPU bus transfers | Peak clocks/update |
|---|---:|---:|---:|---:|---:|---:|
| Classic `ridge.asm` | 239 | 46,802 | 86,830 | 40,028 | 20,014 | 233 |
| Fox `--no-opt` | 318 | 63,686 | 67,494 | 3,808 | 1,904 | 177 |
| Fox default | 214 | 45,021 | 48,829 | 3,808 | 1,904 | 123 |

计数窗口从每次 CPU 开始执行到提交 SHOW，含总线等待，排除清零、装载、空闲扫描和 GPU 绘制。内置版和下载版的执行计数相同。下载版另花 666 个主机时钟，包含 216 次写、6 次读。优化版占用 24 字节私有 RAM。关闭优化也能跑完整比赛，实际执行到了 `$13D`，越过了旧的 256 字边界。

The optimized build uses **43.8% fewer CPU clocks than the classic program**. Of 38,001 clocks saved, 36,220 are fewer wait clocks. Private memory operations avoid a bus round trip. The comparison with the classic cartridge changes both hardware instructions and software. On the same extended ISA, optimizations alone reduce clocks by **27.7%** versus `--no-opt`. Both builds still parse, type-check, fold constants and use the private path. Default optimization adds short stores, carry reuse, index reuse, selected inlining, branch simplification and dead code removal. No frequency or browser frame-rate increase follows from this count.

V6.5 中原汇编、内置 Fox 和 AXI 下载 Fox 逐帧比较，每路 146,227,200 个 RGB565 像素及 380,800 个音频样本全部一致。与 v6.1.0 归档版另做对照时，旧仪表曾将 270 显示为 014。修正后的 16 帧共改变 3,136 个像素，全部位于速度数字，游戏状态与音频一致。

Reproduce the CPU run with `node sim/fox-race.cjs`. Add `--video` for full scanout and audio comparison on the three shipping variants. The unoptimized image is compared at the CPU and game-state level. The complete run also checks collisions, manual takeover, retry and return. See [verification](verification.md) for the independent RTL run.
