# Ridgeline · 云脊竞速

V6.7 · [Fox 2.0](fox2.md) compiles the full neural racer and a 32 × 32 matrix product for B32. [Seven builds](../reports/fox2-video.log) exercise both workloads. 原始的主机端实验保留作参考，编译版由 B32 完成全部推理。

V6.6 adds a [B32 neural racer](https://liduo111.github.io/Bitfox8/?lab=b32&v=7.0.0) with its own [assembly firmware](../site/ridge.b32). It computes the 8 → 16 → 4 model on the 32-bit CPU and sends the same scene fields to the GPU. The [four-path replay](../reports/b32-video.log) compares two B32 arithmetic paths with two B8 neural implementations. 下面保留默认 8 位游戏和主机端 AI 试驾的说明。新 CPU 的计数范围、按键和得分布局见 [B32 手册](b32.md)。

[Drive / 手动发车](https://liduo111.github.io/Bitfox8/?game=ridge&drive=manual) · [CPU / 自动跑](https://liduo111.github.io/Bitfox8/?game=ridge) · [Wire / 看三角形](https://liduo111.github.io/Bitfox8/?game=ridge&lab=race&slice=wire) · [INT8 / AI 试驾](https://liduo111.github.io/Bitfox8/?game=ridge&drive=int8)

![Ridgeline with live CPU and GPU counters](../docs/images/ridgeline.png)

## 从最后一名起跑

旧卡带《暮色飞驰》在第 0 页，新作《云脊竞速》在第 6 页。第 3 页仍是启动菜单。点击右下角卡带或顶栏的「3D 赛车」即可进入。比赛从第 9 名起步。40 个游戏秒内完成 8 次超车，保住至少 1 点耐久，继续驶过终点旗。

| 操作 | 键盘或屏幕 | 作用 |
|---|---|---|
| 手动发车 | R 或「手动发车」 | 从头开始，在起点冻结，下一次输入发车 |
| 转向 | ← → 或 A / D | 改变横向速度，松开会逐步回正 |
| 增压 | ↑ 或 W | 目标速度升到 300，每次更新消耗一格 |
| 刹车 | ↓ 或 S | 降到 90，低速下消除弯道侧滑。与增压同时按下时优先 |
| 暂停和继续 | 空格、Enter、Z 或屏幕 A | 暂停时按 N 推进一次游戏更新，结算后确认可重试 |
| 返回 | Esc、X 或屏幕 B | 结束本局，回到原卡带 |
| 声音 | 右侧「引擎声」 | 主动开启声音。默认静音，浏览器不读取麦克风 |

第一辆车在中间。先向右错开，快靠近时再用增压。别贴着护栏长按方向键。前七次超车每次回充 24 格，上限 48。冲出路肩或追尾会损失 1 点耐久并减速，随后有短暂保护。用尽 3 点耐久或超时会失败。

这里的 40 秒按 30 次更新折算 1 秒。慢速设置按每秒 15 次更新推进，同一场比赛在现实中会更长。仪表中的车速是游戏刻度。网页右侧的 FPS 反映电脑上的仿真速度。

## A reproducible run

**Ridgeline** is a short original arcade time trial. The first rival occupies the middle lane. Steer right before using boost. Pass eight rivals within 40 game seconds and keep at least one of three hit points. The final pass starts a 36-update run to the flag. Hold a direction to accelerate sideways and release to straighten. A brake request wins over boost. The default firmware pilot will race until you press a direction or a pedal.

**R** starts a fresh manual run and waits at the grid. **← / →** steer, **↑** boosts and **↓** brakes. WASD and touch controls work too. Press **Space** to pause, **N** to advance one update, **Enter** to retry and **Esc** to leave. **引擎声** enables optional audio. The separate [host neural pilot](compute.md) can take the same controller inputs.

### Follow one turn from ROM to a pixel

1. The [Fox cartridge](../site/ridge.fox) compiles to **214 of 4,096 words**. It sets DRAW to 6, samples controls and updates the scene on the Bitfox 8 CPU. Automatic driving is another branch in this program. SHOW commits the state for rendering. The [239-word classic ROM](../site/ridge.asm) is available via [classic mode](https://liduo111.github.io/Bitfox8/?game=ridge&cpu=classic&v=6.5.0).
2. [The model generator](../sim/course.cjs) packs 501 local triangles into an 8 KiB immutable ROM. Each triangle has three 32-bit XYZ words and one material word. [The vertex unit](../rtl/bf_course6.v) uses the live scene to move road sections, lamps, gates and vehicles. A 2,048-entry look-up table supplies focal gain, inverse depth and a quadratic bend coefficient. The table contains no animation frames.
3. The camera follows half the player's lateral displacement. At forward distance D the projection uses a focal length of 184, optical center (160, 54) and camera height 45. A table supplies the rounded value of 184 × 256 / max(40, D). The two screen coordinates use the rounded scaled offsets. The player model shears with steering. The road bends with the sine of traveled distance. Vehicle lights, brake detail and boost plumes use separate geometry.
4. [Geometry setup](../rtl/bf_geometry6.v) emits signed 11-bit screen coordinates. The extra two bits per coordinate travel with the internal packet. Whole faces outside a common screen edge, hidden groups and zero-area faces are discarded. [The rasterizer](../rtl/bf_raster8.v) intersects each candidate bounding box with the display, preserving the original edge equations and reciprocal-depth plane. Eight adjacent pixels are tested together. This supports viewport crossings on this course. There is no arbitrary near-plane polygon clipper. The separate host OBJ path retains its 255-triangle limit and original out-of-bounds policy.
5. The [512 × 128 panorama](../sim/horizon.cjs) contains the water, mountains, sky and distant city. The V6 resolver fetches neighboring groups for an unaligned pan and merges them with the 3D foreground. The sky has no depth. A programmable pixel stage precedes [the dashboard](../rtl/bf_dash6.v). Each completed 320 × 192 RGB565 image becomes 640 × 384 active game pixels in a 640 × 480 raster.
6. [The system](../rtl/bitfox_system.v) selects V6 at the joint page swap. A completed race submits a black page marker for each idle narrow path. This preserves the same page and boundary checks, including during a return to the menu. The other five games keep PPU, V5 and V6 comparisons. The race has no meaningful V5 speedup ratio.

### 这帧图从哪来

固件管行驶、碰撞、对手、计分和胜负。GPU 前端把车、路、灯和路牌的局部三维坐标投影到屏幕上，再交给八路光栅器做覆盖和深度测试。海湾、夕阳与远山共用一张随视角横移的全景图。近处两辆对手车按当前追近进度和下一次超车的目标车道投影。只有最近一辆参与当前碰撞判断。赛道是连续变化的弯道，采用追尾视角和预设材质。它没有自由相机、完整车辆动力学或 8 台独立对手 AI。

在 [Fox 工作台](https://liduo111.github.io/Bitfox8/?lab=fox&v=6.5.0)改第 4 行，增压目标由 10 调到 12，实际时速从 300 提至 360 km/h。自动驾驶用 426 次更新冲线。[源码与调试说明](fox.md)给出完整步骤。与 v6.1.0 归档版对照，仪表原先只给 300 单独处理，270 会溢出为 014。现在先把速度乘 3 变成十进制再补零，超过三位数时显示 999。

`SHOW` 之后，CPU 等待下一次更新。赛车只走 V6，另外两条通路在该画面完成时提交黑页标记，统一到扫描边界才切换。游戏库和原有五款游戏仍然能照常显示和对比。

| RAM 字节 | CPU 的含义 / Scene state |
|---|---|
| 00–01 | 路程，低字节在前 / distance, low byte first |
| 02–05 | 我车位置、追近进度、前车位置、累计超车 / player, gap progress, rival, passes |
| 06–09 | 碰撞保护、速度、转向、弯道 / protection, speed, steering, curvature |
| 0A–0D | 增压余量、喷射、秒内帧、耐久 / charge, jet, tick, HP |
| 0E–0F | 结算标志、秒计数 / result, seconds |
| 10–13 | 目标速度、自动转向目标、冲线倒数、临时值 / target speed, pilot target, finish timer, scratch |

## 从彩色画面拆到三角形

![Recorded screen-space triangle packets and their issue cycle](../docs/images/race-layers.png)

- 「查看 3D 分层」冻结现场。深度图和关闭深度测试的图由同一个 RTL 场景重绘，使用原色程序，保留仪表，不推进游戏。左边展示前台页。黑边、扫描线等显示阶段效果请到「查看视频信号」检查。
- 线框由网页按真实提交顺序连接 GPU 包中的投影顶点。滑块会显示当前面序号、三个坐标和发出命令的时钟。它是调试视图，游戏输出不经过这层画线代码。
- 「图形检查器」列出 IMAGE、ZTRI 和 PRESENT。「固件与电路」能查最近 64 条指令。「总线分析」能查本次 CPU 访问。自定义着色器可能令电脑上的仿真速度下降。
- 可选的 [引擎声电路](../rtl/bf_motor6.v) 在同一换页边界锁存车况。设计时钟每 1,050 拍产生一个有符号 16 位单声道采样，对应 24 kHz。顶层输出独立的 audio_valid 与 audio_pcm。浏览器按音频时钟从相同的电路模型取样，录像按每次游戏更新 800 个采样导出。没有 HDMI 音频打包或实板音频接口。

## Which results can be checked?

| Observation | Measured result | Evidence |
|---|---|---|
| V6.5 CPU | Classic 86,830 clocks. Fox boot and upload 48,829 clocks each. Unoptimized 67,494 | [Replay](../reports/fox-video.log) |
| Code change | BOOST_SPEED 10 → 12. 476 → 426 updates, both P1 with all three HP | [Try it](https://liduo111.github.io/Bitfox8/?game=ridge&cpu=turbo&v=6.5.0) |
| Race dashboard | All 256 speed values tested. 3,136 corrected glyph pixels on 16 historical frames | [Dashboard](../reports/dashboard.log) · [Archive](../reports/hud-diff.log) |
| First frame | 43,851 draw clocks, 398 triangles | [RTL capture](../sim/native.cpp) and [replay](../sim/race-check.cjs) |
| Firmware pilot | 476 updates, passes on 20, 80, 140, 200, 260, 320, 380, 440. P1 and 3 HP at the flag | [CPU](../reports/ridge.log) |
| Full automatic run | 21,096,047 draw clocks, 40,357–56,223 per frame, 179,443 accepted faces, up to 412 per frame | [Cycle counts](../reports/race-regression.log) |
| Specialized vs general model | 486 race frames, 29,859,840 RGB565 positions, packets, RAM, bus and full scan signals | [Regression](../reports/race-regression.log) |
| Independent system | Three entire 640 × 480 race captures and 2,400 signed audio samples compared to the browser model | [Verilator](../reports/native-test.log) |
| Four staged views | 22–30 crossing triangles each, full-frame checksums | [Course](../reports/course.log) · [Analytical viewport test](../reports/depth.log) |
| Optional host INT8 policy | 475 decisions, eight overtakes with firmware AUTO disabled | [Host trace](../reports/inference.log) · [CPU replay](../reports/ridge.log) |
| CPU and host side by side | Identical speed and rank throughout, different lateral positions on 275 updates | [Paired runs](../reports/duel.log) · [Film](https://github.com/liduo111/Bitfox8/releases/download/v6.1.0/Bitfox8-V6.1-duel.mp4) |

The standard browser path uses Yosys constant folding of the same RTL for an unshaded race. The simulator specializes only on observed circuit state. A custom pixel program or the [full scheduler](https://liduo111.github.io/Bitfox8/?game=ridge&scan=full) runs the general GPU. The native test independently applies raw switches and verifies whole scanouts. The film uses the active center of the video stream at the designed update cadence with two seconds on the result page. All measurements are simulation results. Physical FPGA timing and board audio remain untested.

~~~sh
python scripts/check.py
node sim/race-check.cjs --all
node sim/fox-race.cjs --video
node experiments/driver/check.cjs --race
python sim/ridge-record.py --preview
~~~

The last command additionally needs Python imageio-ffmpeg. [Full toolchain and hardware tests](verification.md) · [GPU design](gpu6.md) · [Inference and compute roadmap](compute.md)
