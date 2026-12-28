# Bitfox 8 V6 · SIMD8 GPU / 八路并行图形处理器

[3D 实验台](https://liduo111.github.io/Bitfox8/?lab=3d&mesh=fox&spin=1) · [Pixel editor](https://liduo111.github.io/Bitfox8/?game=sky&lab=shader&shader=pulse) · [Bus trace](https://liduo111.github.io/Bitfox8/?bus=shader) · [V5 packets](gpu.md) · [Verification](verification.md)

## One scene, three paths / 同一份场景数据

The CPU updates positions and scores once. For the five original games, SHOW launches the specialized PPU, the scalar V5 GPU and the new V6 engine. Each stores an independent pair of RGB565 pages. The launcher uses one PPU image mirrored into all three pairs. Select any pair in the browser. A physical integration would sample `v6_select` and `gpu_select` at a raster boundary, with V6 taking priority.

每款游戏只有一份汇编程序。前五款游戏中选择「V5 对比 V6」和「原色」可以检查两台 GPU 是否计算出相同结果。选「PPU 对比 V6」可以观察专用场景电路和通用绘图命令如何表现同一场景。PPU 与 GPU 使用的图形算法和部分美术资源不同，两者有差异是正常的。三路各自保留显存，只有三路均已交付完整帧才在下一次帧边界一起换页。

**V6.1 · [Ridgeline](ridge.md).** Bank 6 has an independent 501-triangle scene ROM, projection stage and dashboard, sharing the V6 setup, rasterizer and pixel stages. The scalar engines remain idle, and the output switches to V6 at the joint page boundary. 原有五款游戏仍可三路对照。《云脊竞速》另有手动驾驶、线框重放、声音和[主机网络实验](compute.md)。

~~~mermaid
flowchart LR
    CPU[CPU stores and SHOW] --> L[Display list and FIFO]
    Host[AXI4-Lite] --> S[Shader staging and commit]
    Host --> M[Mesh buffer and camera]
    M --> G[Transform and lighting]
    CPU --> Race[Course camera and scene ROM]
    Race --> Z
    G --> Z[Depth-plane setup]
    L --> R[SIMD8 rasterizer]
    Z --> R
    R --> C[Color and depth banks]
    C --> A[Resolve]
    T[Texture banks] --> A
    A --> F[4 stages x 8 pixels]
    S --> F
    F -->|slots 4 to 7| F
    F --> H[Game HUD or mesh bypass]
    H -->|128 bits| B[Banked double buffer]
~~~

## How to measure it / 性能测量

Count rising edges from a game's SHOW to its last valid output. The reference run below uses the first rendered game frame for each cartridge in [the recorded sequence](../generated/golden.csv). The clocks include setup, stalls, shader drain and the final overlay. They exclude CPU work, program or mesh uploads, waiting for the display boundary and scanning out the image. Speedup is scalar clocks divided by vector clocks at the same hypothetical clock rate.

| Game / 卡带 | PPU | V5 | V6 identity | V5 ÷ V6 | V6 foreground writes |
|---|---:|---:|---:|---:|---:|
| Sunset Run · 暮色飞驰 | 61,441 | 129,904 | 10,249 | 12.675× | 2,453 |
| Lunar Court · 月面双打 | 61,441 | 124,816 | 9,157 | 13.631× | 1,391 |
| Light Garden · 光轨花园 | 126,978 | 124,107 | 9,780 | 12.690× | 1,143 |
| Sky Courier · 天空邮差 | 61,441 | 130,578 | 10,240 | 12.752× | 3,832 |
| Aurora Guard · 极光守卫 | 61,441 | 127,138 | 9,335 | 13.619× | 1,488 |

The [native run](../reports/native-test.log) counts 17 actual game renders within 87 video rasters of the original five-game test. The identity shader produces the same V5 words, including repeated images and blank intervals. The ratio of totals is 2,175,073 ÷ 168,152 = **12.935×**. See [the second simulation path](../reports/comparison.log) for each game's numbers and comparison with the saved frames.

**为什么八路并行可以超过八倍？** 以《天空邮差》为例，V5 先把背景写满 61,440 个位置，再覆盖前景，最后逐像素读出。V6 只清除有效位，每拍清 64 个位置，960 拍完成。绘图时只写前景，最后按掩码从工作区或贴图中选择颜色，8 个像素一起输出。整帧只需 7,680 组。八路并行和省掉一遍全屏背景写入共同带来加速。斜线仍逐点行进，几何计算和高重叠场景也有额外开销。

**这组数字不代表网页帧率。** 对照版整机同时保留三套硬件，实际换页要等最慢的一路。启动频率由固件和视频调度决定。若 100 个大三角形叠在一起，绘制需要 539,948 拍，超过每次刷新可用的 420,000 拍。回归测试确认三路重复旧帧，在下一次边界一起切换。浏览器里 3D 实验台读取独立 GPU 实例的输出流，不受整机显示刷新节奏限制。

## Raster and memory / 光栅与存储

- [bf_list](../rtl/bf_list.v) supplies the same command format to both GPU implementations. Each instance has its own scene copy and eight-entry FIFO. [bf_raster](../rtl/bf_raster.v) remains the scalar reference.
- [bf_raster8](../rtl/bf_raster8.v) uses aligned horizontal groups. A group address is `40 × y + floor(x / 8)`, and a pixel's lane is `x mod 8`. Color, validity and Z writes have independent enables. Rectangles, triangle edges and sprite coverage operate across the group. General Bresenham lines write a single lane per step. Horizontal spans use all eligible lanes.
- A CLEAR or IMAGE command invalidates coverage in eight mask banks. This also invalidates stale depth. During resolve, a valid foreground word wins over the background. Four synchronous 32-bit texture banks feed the group. In course mode each also supplies the next group for sub-group camera shifts. Four additional dual-read ROMs fetch up to two neighboring sprite groups before scaling, mirroring and transparency. Depth is prefetched one group ahead.
- [bf_scan8](../rtl/bf_scan8.v) accepts 128 bits per wide transfer. The lowest 16 bits carry the leftmost pixel. A narrow input supports the launcher. An invalid coordinate or write to a pending page raises a fault. The display scales the 320 × 192 image by two and adds 48 rows of black above and below.

| V6 private store / 存储区 | Logical size / 逻辑容量 | Use |
|---|---:|---|
| Color + Z | 120 + 120 KiB | Eight banks each, 7,680 × 16 bits per bank |
| Validity | 7.5 KiB | One foreground bit per pixel |
| Two scanout pages | 240 KiB | One front and one back |
| Background ROM | 668 KiB | Six half-size textures, three full-size textures and a 128 KiB scrolling panorama |
| Race scene, projection and paint | 8 KiB + 8 KiB + 128 B | Local vertices, materials, lens coefficients and rival colors |
| Sprite ROM | 32 KiB | 32 slots of 32 × 16 RGB565 |
| Mesh RAM | 4 KiB allocated | 255 usable four-word triangles, 4,080 accessible bytes |

The table omits display lists, other parameter tables, HUD and control storage. It also excludes the retained V5 and PPU hardware. The [block report](../reports/xc7-blocks.txt) lists separate native Yosys mappings using `synth_xilinx -family xc7 -noiopad -noclkbuf`. The four-stage shader uses 96 DSP48E1 blocks and 4,213 FDRE cells in that run. Computing fixed inputs once per lane and forwarding them replaced 64 additional DSP blocks at the cost of 1,536 extra registers compared with the earlier [pipeline revision](https://github.com/liduo111/Bitfox8/tree/e3911ab). These numbers depend on mapping options. They cannot establish fit or maximum frequency on a specific board.

选板应先核算图像 ROM 和三套双页显存。分模块综合已将颜色、深度和精灵存储推断为块 RAM。报告没有覆盖完整 SoC、板级时钟、引脚、布局布线或实测时序。上板前可以考虑只保留选定的图形路径、共用贴图或接入外部内存。

## A program per pixel / 像素指令集

[Edit a live program](https://liduo111.github.io/Bitfox8/?game=sky&lab=shader&shader=neon) · [Assembler](../site/shader.js) · [Arithmetic](../rtl/bf_fragment.v) · [Pipeline](../rtl/bf_shader8.v)

The CPU still executes 16-bit instructions and operates on 8-bit data. The display list describes shapes. A third format, a 32-bit fragment instruction, controls the RGB arithmetic applied to every resolved pixel. Each instruction may conditionally write one of the two per-lane RGB888 registers. The final color comes from A. Programs contain 0–8 straight-line instructions. No branches, general memory accesses or floating point are implemented.

CPU 负责游戏规则，显示列表负责画什么，像素程序负责每个像素最后是什么颜色。进入流水线时 A 保存输入颜色，B 为黑色。指令修改寄存器，原始输入 IN 保持不变。程序结束后，A 截取高位变回 RGB565。游戏分数和文字再叠加，避免效果遮住关键信息。空程序保持原色。

~~~asm
; Four instructions, one pass. Start with violet luminance.
MUL A LUMA #6447EB
MAD A GREEN #04C9BA
MAD A RED #E93484
@FG MIX A A IN 176
~~~

Select a pixel in the preview to replay its A and B values through the compiled fragment stage. The preview uses the last displayed scene and does not advance the CPU. **写入 GPU** publishes the program through AXI4-Lite. A paused game advances by one rendered frame. A finished game applies the edit on replay. **导出程序** preserves source and annotates each word in hexadecimal.

| Bits | Field | Meaning / 含义 |
|---|---|---|
| 31–28 | Opcode | One of 16 functions below |
| 27 | Destination | 0 = A, 1 = B |
| 26–23, 22–19 | Left, right | Two 4-bit source selectors |
| 18–16 | Predicate | 0–7 in the order below |
| 15–0 | K | One RGB565 literal or the MIX weight in bits 7–0 |

`MOV A #00FF00` assembles to `118007E0`. The CPU can use four byte stores, E0 07 80 11, followed by a one-byte COMMIT. [pixel.asm](../site/pixel.asm) and the [bus bench](../sim/bus.sv) demonstrate that sequence in a test ROM. The [system test](../sim/native.cpp) uses the host port to place the same word in slot seven. Even when a bypass is committed halfway through, the current frame finishes green and the next frame shows the original mesh.

| Hex | Op | Per-channel result / 逐通道结果 |
|---|---|---|
| 0 | NOP | Keep destination |
| 1 | MOV | L |
| 2, 3 | ADD, SUB | Saturating L + R or L − R |
| 4 | MUL | round(L × R / 255) |
| 5 | MAD | Saturating old destination + MUL |
| 6 | MIX | round((L × (255 − w) + R × w) / 255) |
| 7 | GAIN | min(255, floor(L × R / 128)) |
| 8, 9 | MIN, MAX | Smaller or larger of L, R |
| A | DIF | Absolute difference |
| B, C | XOR, AND | Bitwise operations |
| D, E | INV, SWAP | 255 − L, or exchange red and blue |
| F | STEP | L ≥ R gives 255, otherwise 0 |

- Source IDs 0–15 are `A B IN K X Y T WAVE LUMA LIGHT GRAIN WHITE BLACK RED GREEN BLUE`. Spell K as `#RRGGBB` or `0xHHHH`. Constants are quantized to RGB565 and expanded by bit replication, as is IN. RED, GREEN and BLUE broadcast an original channel to all three components. MIX reserves the immediate field for its weight, so load a literal into a register first.
- Predicate IDs 0–7 are `@ALL @FG @BG @ODD @EVEN @BRIGHT @DARK @CHECK`. The default is ALL. FG tests coverage, ODD tests the row, BRIGHT tests rounded (R + 2G + B) / 4 ≥ 128, and CHECK uses bit 2 of x XOR y. The inverse tests are BG, EVEN and DARK.
- X is floor(205x / 256), Y is floor(171y / 128), T is the 8-bit frame stamp. LIGHT is a diamond-shaped falloff, WAVE a moving triangle wave, and GRAIN deterministic coordinate noise. [The test oracle](../sim/fragment-ref.cjs) specifies the equations independently. It is excluded from the browser renderer.
- One pass sustains eight output pixels per clock after fill. For five to eight instructions the four stages process each group twice, giving four pixels per clock on average under continuous input. Feedback takes priority over new work. [Seven presets and a live upload](../reports/shader-check.log) cover both paths. The second pass costs 7,680 additional clocks at this resolution.

## Mesh mode / 三维模式

[Vertex stage](../rtl/bf_geometry6.v) · [Original models](../sim/meshes.cjs) · [OBJ conversion](../site/obj.js) · [Reference results](../reports/mesh-check.log)

Upload three vertex words and one material per triangle. From low to high byte, each vertex carries signed 8-bit X, Y, Z and one signed component of the face normal. Vertex words 0, 1, 2 carry Nx, Ny, Nz respectively. The low half of word 3 holds RGB565. Angles wrap at 256 units per revolution. The optical center is (160, 96), with the camera on the +Z side.

[The geometry unit](../rtl/bf_geometry6.v) rotates the vertices and normal using a sine table scaled by 256. A reciprocal table approximates `65536 / (256 − rotatedZ)`. Perspective uses the scaled reciprocal, while depth is the reciprocal minus 128, clamped to 0–255 at each vertex. Two parallel dividers compute the screen-space depth derivatives with eight fractional bits. The next face can be prepared as the current one rasterizes. Flat lighting scales each face using a rotated normal. Larger interpolated depth wins, with a later fragment winning equal values. Exact ties can therefore depend on order.

| Initial pose / 初始视角 | Valid / uploaded | Writes | Z rejects | Clocks |
|---|---:|---:|---:|---:|
| Fox / 赤狐 | 106 / 106 | 9,983 | 7,314 | 17,291 |
| Chip / 芯片 | 247 / 248 | 22,313 | 19,272 | 28,206 |
| Intersecting faces / 交叉三角形 | 2 / 2 | 5,911 | 1,559 | 10,756 |

Only projected nondegenerate triangles with all three vertices inside the viewport are accepted. A face crossing a boundary is skipped as a whole. Depth quantization can merge nearby surfaces. There is no polygon clipping against the viewing volume, per-vertex program, 3D texture sampling or general compute ISA. These are explicit limits of V6.

**本地导入。** 点「导入 OBJ」选择最多 1 MiB 的文件。支持 `v x y z`、可选的 0–1 顶点 RGB、正负顶点索引和 `f` 三角形或凸多边形。按扇形拆分后最多 255 个三角形。导入器把模型居中、等比缩放、量化顶点并根据绕序计算法线。退化面跳过，纹理、外部材质库和法线引用忽略。顶点颜色按面平均。可导出十六进制模型字和当前帧 PNG。局部旋转、光照、遮挡、颜色计算都由同一套电路模型完成。

**限制。** 三维模式尚未实现完整视锥裁剪。任一顶点投影越界时会丢弃整个面。深度采用有限精度，等深时后提交的颜色获胜。实验台通过独立芯片模型触发绘制，浏览器完成输入和显示。整机路径由真实 SHOW 和主机端口在 Verilator 中另测。寄存器和装载顺序见[总线手册](bus.md)。

| [Rotating chip](https://liduo111.github.io/Bitfox8/?lab=3d&mesh=chip&spin=1) | Depth view |
|---|---|
| ![Chip front and leads](../docs/images/silicon.png) | ![The same view with reciprocal depth mapped to gray](../docs/images/depth.png) |
