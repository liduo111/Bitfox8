# 赤狐 8 的 Vivado 命令行预检

## Q8 四核 CPU 与整机

`q8.tcl` 的参数依次为设计范围、大核数、器件名、系统周期、外存接口周期、操作和可选的物理核数。周期单位为纳秒。`core` 默认 1 核，其他范围默认 4 核。大核从 H0 开始连续排列。示例中的时钟周期只是约束输入。执行 Vivado 前应将 `YOUR_PART` 替换为实际器件名。

```sh
tclsh sim/q8-probe.tcl
tclsh tools/vivado-check/q8.tcl memory 2 example-part 10 5 check 2
vivado -mode batch -source tools/vivado-check/q8.tcl -tclargs cluster 2 YOUR_PART 10 5 synth 4
vivado -mode batch -source tools/vivado-check/q8.tcl -tclargs memory 4 YOUR_PART 10 5 route
vivado -mode batch -source tools/vivado-check/q8.tcl -tclargs soc 4 YOUR_PART 10 5 synth
vivado -mode batch -source tools/vivado-check/q8.tcl -tclargs system 4 YOUR_PART 10 5 synth
```

| 范围 | 综合边界 |
| --- | --- |
| `core` | 单颗大核或小核，参数 1 或 0 |
| `cluster` | 核、程序和私有 RAM、向量单元、屏障、加载器 |
| `memory` | 集群、M76 缓存和 256 KiB 共享区 |
| `soc` / `soc-r32` | 加入 G7、N75 R16 或 R32、DMA 和独立外存时钟域 |
| `system` | 在 R16 系统上启用 [FoxOS 与 FoxRT](../../guides/foxos.md)，保留异步外存桥，参见[同版资源对照](../../reports/os81-area.csv) |

`check` 在 Tcl 下检查清单与参数，探针另外用 Icarus 做展开验证。`synth` 与 `route` 需要 Vivado，结果放在 `tools/vivado-check/runs/`。整机使用 M76 跨时钟约束，并导出 CDC、总线偏斜、约束覆盖、资源和时序报告。这里是模块级预检。上板还需封装时钟、复位、管脚、外存控制器与主机传输接口。[公开资源数据](../../reports/q8-area.csv)来自 Yosys。

## M76 存储与互连

在仓库根目录用 Tcl 检查源文件、参数和跨时钟约束脚本。安装 Vivado 后，把 `YOUR_PART` 替换为实际器件名。最后两个数字是系统和外存用户接口的目标周期，单位为纳秒。

```sh
tclsh sim/m76-probe.tcl
tclsh tools/vivado-check/m76.tcl dma example-part 10 5 check
vivado -mode batch -source tools/vivado-check/m76.tcl -tclargs dma YOUR_PART 10 5 synth
vivado -mode batch -source tools/vivado-check/m76.tcl -tclargs grid YOUR_PART 10 5 route
```

这是模块级实验。已通过 Tcl 文件与模拟端点匹配检查，Vivado 综合和布线仍待执行。实际工程还要检查 [跨时钟约束](m76_cdc.tcl) 及报告中的端点、时序例外、复位和板级外存控制器。详见 [M76 设计说明](../../guides/m76.md)。

## 经典 CPU

这份预检只验证电脑上的 Vivado 能否针对指定器件综合赤狐 8 CPU。它不会连接开发板、下载比特流、修改 Flash 或申请许可。两种目标只需挑选一项。完整仓库中默认读取 [当前 CPU](../../rtl/bitfox8.v)，包含 V6.5 双模式指令译码、12 位 PC 和返回栈。单独提取此工具目录时默认使用附带的历史内核。请核对日志中的 `BITFOX_INPUT` 和源码路径。

| 目标 | 器件 |
|---|---|
| kv260（默认） | xck26-sfvc784-2LV-c |
| pynq-z2 | xc7z020clg400-1 |

在已配置 Vivado 的 PowerShell 环境中进入解压目录，调用下列命令之一。也可以用 `-Vivado` 传入本机 `vivado.bat` 的完整路径。

```powershell
.\probe.ps1 -Board kv260
.\probe.ps1 -Board pynq-z2 -Core current
.\probe.ps1 -Board kv260 -Core b32
```

`-Core current` 强制使用仓库里的 `rtl/bitfox8.v`，找不到该文件时直接报错。`-Core legacy` 显式选择预检工具内的旧内核，仅用于历史对比。默认 `-Core auto` 根据工程目录选择。

`-Core b32` 选择 V6.6 的 [32 位处理器](../../rtl/bitfox32.v)，同时检查 `b32_math.v` 和 `b32_isa.vh`。这项测试只覆盖 CPU 内核与算术单元，不含片上存储和总线。

脚本每次在 `runs` 下建立新目录。成功时会留下 Vivado 日志、资源报告 `utilization.rpt` 和综合检查点 `bitfox8_ooc.dcp` 或 `bitfox32_ooc.dcp`。没有找到 Vivado 时返回 4，不会生成成功报告。请优先使用较短的英文解压路径。

也可从独立的空工作目录直接调用 Vivado 运行 Tcl。输出写入当前工作目录。

```powershell
vivado.bat -mode batch -source C:\bf8\tools\vivado-check\check.tcl -tclargs kv260 current
```

## 结果能说明什么

通过代表本机可以用批处理模式运行 Vivado、读取该器件、综合 CPU 内核并产生报告。脚本针对独立模块综合，省略芯片引脚和板级约束。资源报告仅涵盖 CPU，无法证明整机、显示控制器或神经网络加速器满足时序或资源要求。仿真、整机实现、板上 JTAG 与 ILA 验证属于独立步骤。

在项目根目录运行 `tclsh sim/probe-check.tcl` 可核对默认选源、显式切换、缺少源码和缺少 Vivado 时的处理。它使用普通 Tcl 解释器，不会启动 Vivado。当前只在本地及脚本测试中检查了选源和失败路径。`reports/xc7-blocks.txt` 内的资源估算来自 Yosys，未在 Vivado 中验证。
