# 赤狐 8 的 Vivado 命令行预检

这份预检只验证电脑上的 Vivado 能否针对指定器件综合赤狐 8 CPU。它不会连接开发板、下载比特流、修改 Flash 或申请许可。两种目标只需挑选一项。

| 目标 | 器件 |
|---|---|
| kv260（默认） | xck26-sfvc784-2LV-c |
| pynq-z2 | xc7z020clg400-1 |

在已配置 Vivado 的 PowerShell 环境中进入解压目录，调用下列命令之一。也可以用 `-Vivado` 传入本机 `vivado.bat` 的完整路径。

```powershell
.\probe.ps1 -Board kv260
.\probe.ps1 -Board pynq-z2
```

脚本每次在 `runs` 下建立新目录。成功时会留下 Vivado 日志、资源报告 `utilization.rpt` 和综合检查点 `bitfox8_ooc.dcp`。没有找到 Vivado 时返回 4，不会生成成功报告。请优先使用较短的英文解压路径。

也可从独立的空工作目录直接调用 Vivado 运行 Tcl。输出写入当前工作目录。

```powershell
vivado.bat -mode batch -source C:\bf8\check.tcl -tclargs kv260
```

## 结果能说明什么

通过代表本机可以用批处理模式运行 Vivado、读取该器件、综合 CPU 内核并产生报告。脚本针对独立模块综合，省略芯片引脚和板级约束。资源报告仅涵盖 CPU，无法证明整机、显示控制器或神经网络加速器满足时序或资源要求。仿真、整机实现、板上 JTAG 与 ILA 验证属于独立步骤。

随包提供当前版 CPU 源码 `bitfox8.v`。制作时电脑未找到 Vivado，预检仅验证了 PowerShell、Tcl 解析和缺少工具时的退出流程，尚未在 Vivado 中验证。
