# Roadmap · 路线图

[V5.5 baseline · 当前基线](https://github.com/liduo111/Bitfox8/releases/tag/v5.5.0) · [What shipped · 已发布](CHANGELOG.md)

These are candidate experiments. Version numbers and hardware purchases are undecided. 以下为候选实验，暂未确定版本号、开发板或工期。

## A · Load a cartridge without changing the hardware
## 让 CPU 运行后来才写好的程序

Start with a writable instruction bank behind the existing UI. Keep the launcher in ROM. Use a testbench as the first loader, then choose a physical transport after validating the interface.

先做可写程序页，保留只读启动菜单。第一次实验用测试台输入机器码，验证后再决定是否接串口或存储卡。

- [ ] Define the word format, length limit, bank selection and reset rules. 定义程序格式、容量上限与复位行为。
- [ ] Run two different short programs on the same hardware build. 同一份硬件运行两段不同程序。
- [ ] Reject an oversized or incomplete load and preserve the previous program. 对非法长度或未完成传输保留旧程序。
- [ ] Boot every existing cartridge and compare the reference frames. 回归现有卡带和参考像素。

## B · Bring a frame to a real display
## 把仿真画面送到真实显示器

Choose a target device and video path before writing board constraints. Preserve the board-independent top level so the same tests continue to run.

先选定器件和视频通路，再编写板级约束。保留现有的板卡无关顶层和回归测试。

- [ ] Record the part number, clock sources, button polarity and display interface. 记录器件、时钟、按键与显示接口。
- [ ] Implement the board adapter, build from a command line and review the timing reports. 用脚本构建板级工程并检查时序。
- [ ] Capture a real boot, game switch and return using physical buttons. 用实物按键完成开机、切换游戏和返回菜单。
- [ ] Publish measured results separately from simulation results. 将实测结果和仿真结果分开记录。

## C · Programmable pixels
## 可编程像素实验

- [ ] Keep the V5 [command processor](guides/gpu.md) and both renderers available. 保留现有双屏基线。
- [ ] Specify shader registers, data widths and arithmetic rules. 定义着色寄存器和定点运算规则。
- [ ] Compare four lanes with a scalar reference on the same inputs. 对照四路并行与标量参考结果。
- [ ] Change one shader without editing RTL and measure the cost. 只改着色程序并记录性能变化。

## D · Compute and bandwidth / 计算与带宽

The [V5.5 interface](guides/bus.md) is the starting point. V5.5 已具备控制面、共享 SRAM 和 DMA。下面各项尚未实现。

- [ ] Connect one small signed INT8 dot-product unit through the device slot. 先定义溢出规则，对照软件结果，检查错误与完成状态。
- [ ] Measure host, DMA and accelerator latency under contention. 记录每帧等待拍数与数据量。
- [ ] Evaluate burst AXI4 for bulk memory and AXI4-Stream for continuous data if throughput demands it. 先测实际带宽，再决定突发或流式接口，保留现有控制地址。
- [ ] Check clock crossings and memory inference on the selected board. 验证跨时钟域、存储映射及显示截止时间。

## Later questions · 长期方向

How small can a compiler for this ISA be? Which operations would justify a dedicated accelerator? Start with a measured workload before changing the ISA.

最小的编译器可以做到什么程度？哪些计算值得加入专用加速器？先测量工作负载，再决定是否改变指令集。
