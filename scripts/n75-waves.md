# Bitfox 8 V7.6 · N75 logic traces

[浏览器对照 / View the four arrays](https://liduo111.github.io/Bitfox8/?lab=npu&tab=waves&v=7.6.0) · [Hardware guide](https://github.com/liduo111/Bitfox8/blob/v7.6.0/guides/n75.md)

Open `generated/waves/R16.vcd` in a waveform viewer and expand `capture`. Use `generated/waves/windows.csv` for exact time ranges. Each file contains four runs. First comes a 128³ matrix multiplication, followed by the 2,000-image network. Both tasks run once with a fresh model and once with resident weights. R4, R8, R16 and R32 are separate physical elaborations of the same Verilog source. The testbench clock has a **nominal 10 ns period** only to place edges on a common axis. It makes no hardware frequency claim.

| Group | Probes |
|---|---|
| Commands and status | clk, reset, cs, wr, regno, payload, busy, irq, done, fault, resident, reused |
| Array issue | clocks, issue, first_row, group_index, k_index, hidden_layer, second, tile |
| Packed pipeline | tokens, sample0, weight0, weight1, product, sum0, sum1, valid |
| Local activation path | quant, quant_row, quant_group, activation0 |
| Memory | preload, request, grant, store, address, rfire, wfire, write_word0, write_word1 |
| Progress | reads, writes, issues, quantized, credits, waiting, blocked, starvation, throttle, finished |

Signals are sampled **immediately before each rising edge**. Ignore payloads outside their valid windows. Unknown values on idle data pins are intentional. Address is a 64-byte row. Read/write counters increment in 16-byte units. The VCDs cover the NPU pins and internals under ideal memory grants. AXI host timing and G7/B32 comparisons are separate measurements.

从本目录运行 `python scripts/n75_waves.py` 可独立复核全部波形。需要 Python 3.10 或更高。加 `--record` 可用 Icarus 重新生成四档波形。该命令会更新解压目录内的 VCD。使用 `reports/n75-scale.csv` 对照核心周期、发射拍和访存数量。默认 R16 还会与网页使用的 WebAssembly 模型进行逐拍比对，原始事件文件扩展名为 `.events`。在完整源码目录运行 `node sim/n75-events.cjs` 可重新采集这些事件。

`generated/n75-vectors.txt` 是完整测试向量和预期数据，包含有等待的压力用例。录波只启用最后两组无外部阻塞的基准。`capture` 模块只观察，不驱动电路。`SHA256SUMS` 对应解压前的原始数据，重新录波时 Icarus 会改变日期字段。
