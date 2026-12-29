# Bitfox 8 ISA 6.5 · 指令集与程序装载

This contract remains active for the 8-bit build in V6.9. The optional 32-bit build has its own [B32 instruction set and BFX2 format](b32.md). 本页适用于原 8 位核，B32 程序需使用对应的汇编器与装载窗口。

[Fox](fox.md) · [CPU RTL](../rtl/bitfox8.v) · [指令编码 / Assembler](../site/machine.js) · [SoC](../rtl/bf_soc.v) · [AXI](bus.md) · [Loader RTL](../rtl/bf_program.v) · [BFX1 host](../site/program.js)

## 程序、数据与时间 / Execution model

赤狐 8 有两种执行模式。复位进入只读菜单，原有七页机器码完整保留。默认选择赛车时取出厂 Fox 程序。主机也能切回经典赛车，或把另一份程序绑定到某个游戏场景。程序选择发生在进入场景之前。赛车在运行时不会突然跳到写了一半的程序。

| | Classic 经典模式 | ISA 6.5 扩展模式 |
|---|---|---|
| Instruction width | 16 bits | 16 bits |
| Addressing | 8-bit word PC, 256 words per ROM page | 12-bit word PC, 1–4,096 words per image |
| Capacity | 512 B/page | 8 KiB per writable slot, two slots |
| Mnemonics | 29 | 83 total, 54 additional names |
| Data | A and X are bytes, zero and carry flags | Same registers plus a separate stack of 16 return addresses |
| Private data | 240 bytes, mapped through AXI | Same bytes, optional single-cycle operations |
| I/O | `$F0..FF` with bus handshake | Same mapped interface and 4 KiB shared SRAM window |
| Invalid opcodes | No operation, legacy 8-bit PC wrap | Fault with PC held. Falling past `$FFF` also traps |

PC identifies the word to execute. A reset or scene launch clears A, X, C and stack depth, sets Z, clears the scene over 256 clocks and starts at the selected entry. The synchronous program store fetches the **next retiring address** on a commit and holds the current address through stalls. A successful memory transaction retires once. A rejected one does not write private state. The graphics mirrors observe both direct bus writes and private writes at retirement. Only bus operations appear in the AXI trace.

计数器按调度周期统计。没有等待时每个有效时钟完成一条指令。`SHOW` 要等待总线应答，然后提交并暂停 CPU，下一帧从后一条指令继续。`HLT` 保持 PC，不计入已完成指令。`HLT` 或陷阱都不能当作一次成功的画面提交。扩展程序停机后可按 B 返回，故障需要复位。浏览器另有限制每次运行长度的调试预算。

## Encoding / 编码

All numbers in the tables are hexadecimal. The assembler accepts decimal, `$` or `0x` hex, `0b` binary, labels and comments starting with a semicolon. Operands are bytes unless noted. An instruction with no argument is emitted with a zero low byte. Use `assemble(text,{wide:true})` or the Fox CLI for extended code. With the default assembler the classic jump opcodes address the first page.

- `oo kk` uses an 8-bit operation and an 8-bit operand. `k` is an immediate, `m` the byte at the operand and `[k+X]` the indexed byte. Register loads and register transfers set Z from their result and preserve C.
- `6d kk` and `7d kk` encode destination `d` in the low nibble of the first byte. Only addresses `00..0F` are possible. `SET 2,10` assembles to `620A`.
- `8aaa..Faaa` encode a 4-bit operation and a 12-bit **absolute word address**. `CALL $123` is `D123`. The five older short branch encodings still decode in wide mode. A wide assembler emits the long form under the same name.
- Z indicates an 8-bit zero result unless specified. C is the carry out of addition or **no borrow** for subtraction. `ADC` adds the old C, `SBC` subtracts `1 − C`. Compare computes flags without replacing A. The flags column lists every changed flag. A dash preserves both.

### Classic and shared / 兼容指令

| Code | Mnemonic in order | Action | Flags |
|---|---|---|---|
| 00 | NOP | Advance | — |
| 01, 02 | LDI, LDA | A ← k or m | Z |
| 03 | STA | m ← A | — |
| 04, 05 | LDX, STX | Load A from or store A to [k+X], byte address wraps | Z on load |
| 06, 07 | TAX, TXA | X ← A or A ← X | Z |
| 08, 09 | INX, DEX | X ← X ± 1 | Z |
| 10, 11 | ADDI, ADD | A ← A + k or A + m | Z C |
| 12, 13 | SUBI, SUB | A ← A − k or A − m | Z C |
| 14–17 | ANDI, ORI, XORI, XOR | Bitwise A with k, k, k or m | Z |
| 18, 19 | SHL, SHR | Shift A one place, logical, discarded bit to C | Z C |
| 1A, 1B | CMPI, CMP | Compare A with k or m | Z C |
| 20–24 | JMP, JZ, JNZ, JC, JNC | Always, Z, !Z, C, !C. Eight-bit target | — |
| 30, 31 | SHOW, HLT | Submit the current display state or halt | — |

### Register and immediate extensions / 寄存器与立即数

| Code | Mnemonic in order | Action | Flags |
|---|---|---|---|
| 0A, 0B | LIX, XCHG | Load X with k, or swap A and X | Z from new X for LIX, new A for XCHG |
| 0C–0E | ADDX, SUBX, CMPX | Add X, subtract X or compare A with X | Z C |
| 0F, 1E, 4A | MULX, MULI, MULF | Unsigned X:A ← A × X, k or private m | Z if low byte zero, C if high byte nonzero |
| 1C, 1D | ADCI, SBCI | Add with carry or subtract with borrow using k | Z C |
| 1F | NEG | A ← 0 − A | Z C |
| 25–27 | LSL, LSR, ASR | Logical left, logical right, sign-filled right. k = 0..7 | Z C, preserve C if k = 0 |
| 28, 29 | MINI, MAXI | Unsigned minimum or maximum of A and k | Z |
| 2A | NOT | Invert all bits of A | Z |
| 2B, 2C | CLC, SEC | Clear or set carry | C |
| 2D, 2E | ROLC, RORC | Rotate one bit through the old carry | Z C |
| 2F, 58 | BITI, BITF | Test A AND k or private m, preserve A | Z |
| 32, 33 | RET, TRAP | Pop a return PC, or stop with fault 6 | — |
| 59 | CHECK | Trap if unsigned A ≥ k | — |

### Private memory / 私有 RAM

The private path accepts `00..EF`. The full indexed sum is checked before truncation. Invalid addresses cannot reach an I/O slot. Indexed loads and stores use X as a byte offset. Use the original bus forms for device access.

| Code | Mnemonic in order | Action | Flags |
|---|---|---|---|
| 40, 41 | LDF, STF | A ← m or m ← A | Z on load |
| 42–44 | ADDF, SUBF, CMPF | Add, subtract, compare using m | Z C |
| 45–47 | ANDF, ORF, XORF | Bitwise A with m | Z |
| 48, 49 | ADCF, SBCF | Add with carry, subtract with borrow | Z C |
| 4A | MULF | See unsigned multiply above | Z C |
| 4B, 4C | MINF, MAXF | Minimum or maximum of A and m | Z |
| 4D | RSUBF | A ← m − A | Z C |
| 4E, 4F | INC, DEC | A and m ← m ± 1 | Z C |
| 50, 51 | LDFX, STFX | A ← [k+X] or [k+X] ← A | Z on load |
| 52, 53 | ADDTO, SUBFROM | A and m ← m + A or m − A | Z C |
| 54 | STZ | m ← 0 | — |
| 55, 56 | LXF, SXF | X ← m or m ← X | Z on load |
| 57 | ADCTO | A and m ← m + A + C | Z C |
| 58 | BITF | Test A AND m | Z |
| 6d | SET d,k | [d] ← k | — |
| 7d | BUMP d,k | A and [d] ← [d] + k | Z C |

### Long jumps and calls / 跨页控制流

| Top nibble | 8 | 9 | A | B | C | D | E | F |
|---|---|---|---|---|---|---|---|---|
| Instruction | JMP | JZ | JNZ | JC | JNC | CALL | JHI | JLS |
| Condition | always | Z | !Z | C | !C | push PC+1 | C and !Z | !C or Z |

After an unsigned compare, JHI means greater and JLS means less than or equal. Jumps, calls and returns preserve flags. CALL pushes only the return PC. The compiler assigns arguments, locals and spills to static byte addresses. It rejects recursive calls and paths longer than 16 calls, passing the return value in A or X:A. CALL at `$FFF` cannot form a return address. A taken jump, valid RET or HLT can occupy that final word.

### Faults / 故障码

| Code | Reason / 原因 |
|---|---|
| 0 | Normal / 正常 |
| 1 | PC ≥ published length / 取指超出程序长度 |
| 2 | Unknown operation or invalid shift distance / 未定义操作或非法移位 |
| 3 | Illegal private address or indexed overflow / 私有地址越界 |
| 4, 5 | Return stack overflow, empty RET / 返回栈满或空 |
| 6 | Failed CHECK or explicit TRAP, including runtime division by zero / 越界检查或显式陷阱 |
| 7 | Sequential PC or return address would wrap / 程序计数器越界 |
| 8 | Rejected CPU bus operation / CPU 总线访问失败 |

A branch to a missing word traps on the destination fetch. The trace packs source in bits 31–28 (0–6 for classic, 7 for built-in Fox, 8 + scene for an uploaded program), PC in bits 27–16 and the instruction in bits 15–0. The UI keeps the latest 64 retirements.

## BFX1 · 可加载的程序文件

File byte offsets and sizes are decimal below. Every integer in the file is little-endian. Only program metadata and words are carried. The separate JSON map associates symbols and source locations with the corresponding image.

| Byte offset | Size | Meaning |
|---|---:|---|
| 0 | 4 | ASCII `BFX1`, hex `42 46 58 31` |
| 4 | 4 | BEGIN header, bits 31–28 zero, 27–16 entry word, 15–13 scene, 12–0 count N |
| 8 | 2 | CRC-16 over the header and instruction stream |
| 10 | 2N | Unsigned 16-bit instruction words in increasing PC order |

N is 1..4,096. Entry must be below N. Scenes 0, 1, 2, 4, 5 and 6 are valid. Scene 3 is the launcher. File size must equal 10 + 2N. For CRC, start at `FFFF`, feed the high **halfword** of the header, the low halfword, then each instruction, bit 15 first. Polynomial `1021`, no reflection, no final XOR. The magic and stored CRC do not participate. This is a transfer check. It provides no authentication. The default [race image](../generated/ridge65.bfx) starts with `42 46 58 31 D6 C0 00 00 12 BD 80 62`.

## AXI4-Lite · 主机接口

[Inspect an upload](https://liduo111.github.io/Bitfox8/?bus=program&v=6.5.0) · [Firmware API](../site/program.js) · [Protocol tests](../sim/program65.sv)

Offsets below are hex bytes from `0x40004000`. Only HOST (owner 2) can access the window. Writes require a full word strobe. Wait for the write response before a dependent read. Invalid accesses return SLVERR.

| Offset | Read | Write |
|---|---|---|
| 00 | `BF65` in high half. Bits 7 halt, 6 wide, 5 launch request, 4 safe, 3 loading, 2 valid, 1–0 mode | — |
| 04 | Staging header | BEGIN with valid metadata, replace any incomplete stream |
| 08 | Accepted words | DATA, index in bits 31–16, word in bits 15–0, starting at zero |
| 0C | Current staging CRC | COMMIT, `B165` in upper half and expected CRC in lower half |
| 10 | Published header | Select 0 classic, 1 built-in Fox, 2 last committed upload |
| 14 | Successful commit count | 1 abort staging, 2 request launch at next fire |
| 18 | Fault 31–28, scene 22–20, return depth 16–12, PC 11–0 | — |
| 1C | Return levels 16 in upper half, capacity 4,096 in lower half | — |
| 20, 24 | Retired instructions and active execution clocks | — |
| 28, 2C | Private operations and bus wait clocks | — |

Two 4,096-word slots share one synchronous memory. BEGIN and DATA touch only the inactive slot. Publication requires an idle launcher, no dispatch on that edge, no pending launch, the exact count and a matching CRC. Only that successful edge switches the active slot, updates the selected mode and increments generation. A bad word or commit preserves the current executable. Cancel staging or issue another BEGIN to restart. Selection and launch also require the safe bit. Reset invalidates both upload metadata and restores the default mode. No flash persistence or physical transport is assumed.

**写入示例。** 先回菜单等待安全位，给 `+04` 写 `0000C0D6`。从 `+08` 依序送 214 个字，第一个是 `00006280`。读回字数和 CRC，向 `+0C` 写 `B165BD12`。再读代数、发布头和状态确认结果。此时程序已经可用。另向 `+14` 写 2 请求发车。这最后一次启动写入单独计算。工作台的 666 拍包含 216 写和 6 读，最大 4,096 字镜像在同样条件下需要 12,312 拍。

![AXI program trace / 程序传输记录](../docs/images/fox-transfer.png)

[ISA vectors](../reports/isa.log) · [Cross-page and load failures](../reports/program65.log) · [CPU counters](../reports/fox-video.log) · [Standalone XC7 estimates](../reports/xc7-blocks.txt)

独立模块的 Yosys XC7 映射估算中，CPU 使用 552 个逻辑单元、1 个 DSP48E1 和 2 个 RAM32M，双槽装载模块使用 253 个逻辑单元和 4 个 RAMB36E1。这些数字未包含整机布线与板级约束。时钟频率、功耗及真实接口传输速度仍需实物验证。
