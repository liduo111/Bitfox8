# Fox 3 · One project, two instruction streams / 一个项目，两条指令流

[V7.4 · FoxBLAS, FoxNN and profiler / 计算库与性能分析](libraries.md) · [矩阵 / GEMM](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=panels) · [推理 / Classifier](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=digits) · [分形 / Julia](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=fractal) · [CPU → GPU](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=dispatch) · [数据 / CSV](../reports/fox3.csv)

打开矩阵例子，点右侧任意一条机器码，左边会自动选中生成它的 Fox 语句。点「64 路写回」切到不同的时钟，再点一个数字，查看该通道的十进制和十六进制值。在「性能分析」里分别比较核心执行、含传输和含装载的时钟数。切到向量例子把 3 改为 4，重新运行会保留实际算出的结果并给出差异数量。网页也可从主机的 G7 → Fox 3 进入。

[![Fox Compute workbench with source, output, linked instructions and clocks](../docs/images/fox3-panels.png)](https://liduo111.github.io/Bitfox8/?lab=compute)

See also the [FP32 extension](fp32.md) for per-lane f32, decimal constants, conversions and fused multiply-add. The [mixed extension](mixed.md) covers storage conversion and FP32 accumulation on tiles.

## Build and run / 构建和运行

~~~sh
node tools/fox3.cjs build site/dispatch.fox3 -o generated/dispatch3
node tools/fox3.cjs run site/dispatch.fox3 --host
node tools/fox3.cjs asm site/vector.fox3
node tools/fox3.cjs run site/vector.fox3 --read 1024,256 --trace generated/issues.csv -o generated/y
node sim/fox3-check.cjs --stress
node sim/fox3-bench.cjs --stress
python scripts/fox3_kit.py
~~~

The last vector example starts with the fresh model's memory. Add `--input path.bin` for little-endian words at XMEM offset 0. The read range takes a **byte offset and word count**. `--args 0,1024` sets two launch slots. Use `--kernel name` with several entry points. Each build emits assembly, a source map, a BFG7 image and a generated Fox 2 driver. A host block adds a bootable BFX2 image. The CLI and browser use the same [parser](../site/fox-parse.js), [compiler](../site/fox3.js), [allocator](../site/fox3-ir.js), [assembler](../site/g7.js) and Verilog-derived model.

[完整例子](../site/dispatch.fox3) 中的 B32 通过 DMA 送入数据，装入 G7 程序，连续用不同地址和内容启动两次。读回后 CPU 校验全部 512 个结果。第二次调用沿用已装载的内核。可在生成的 .fox2 中检查每条装载指令。运行不需要操作系统。

~~~cpp
kernel void affine(buffer x, buffer y) @ 4, 10000 {
    y[global_id()] = 3 * x[global_id()] + 7;
}

host {
    u32 elapsed;
    void main() {
        launch_affine(0, 1024);
        elapsed = compute_wait();
        compute_release();
    }
}
~~~

### Kernel contract / 内核约定

- `@ waves, budget` sets 1–4 resident groups of 64 lanes and a 1–16,777,215 clock watchdog. Defaults are 4 and 16,777,215. Browser exercises bound the watchdog and isolate each submission in a disposable worker. The selected example defines the input layout. The kernel may use eight 32-bit scalar or buffer arguments. One launch covers the resident groups. Larger data sets use a grid-stride loop or the atomic queue in [fractal.fox3](../site/fractal.fox3).
- `i32` is uniform within a wave. `v32` holds a signed 32-bit integer per lane. Initialize all locals. Arithmetic wraps. Right shift is arithmetic. Use `shr(x,n)` for logical shift. Shifts require constant 0–31. Binary multiplication preserves all low 32 bits even when VMUL alone would truncate. `mul16` requests the signed low-half operation. Integer division and remainder are available only for constants.
- Branches, break, continue and loops require uniform tests. Use `any(test)` to branch on a wave-wide reduction. A lane selection `condition ? yes : no` evaluates both operands before selecting, including loads. Use a scalar guard to avoid an invalid memory access. Inline helpers take typed arguments, initialized locals and one final return. There is no kernel recursion or implicit spill to shared memory.
- `wave_id()`, `wave_count()`, `lane_id()`, `global_id()`, `clock()`, `arg(slot)` expose hardware coordinates and counters. `buffer[global_id()]` is a contiguous vector access. Each wave touches all 256 bytes. Buffer parameters are offsets, with 16-byte alignment. Allocate space for every lane. The SDK rounds allocations up, and enforces a full launch footprint for buffer parameters. Low-level offsets remain the kernel author's responsibility.
- `load(addr)`, `store(addr,x)`, `load64(addr)`, `load8(addr)`, `store64(addr,v[,pitch])`, `store_if(addr,v,pitch,test)`, `atomic_add`, `atomic_swap`, `barrier()`, `fence()` and `trap()` follow the [G7 memory and synchronization contract](g7.md). A barrier synchronizes the active waves. Branches must converge at the same logical barrier. Masking a store still requires a legal full tile span.
- `tile_a(addr,rows,group,pitch)` and `tile_b` fill the operand stores. `read_a(group,part)`, `read_b`, `pack_a(v,group,part)` and `pack_b` access 8 × 8 fragments. `mm(a,b,k)`, `mma(sum,a,b,k)` and `dot8(sum,x,y)` use the integer dot pipeline. `shuffle(v,distance)` exchanges XOR neighbors. `min`, `max`, `splat` and `relu8` are vector operations. The last clamps to [0,127].
- `host { ... }` is the final block and uses the [Fox 2 ABI](fox2.md) with fabric imported. Generated `launch_NAME(...)` returns after submission so B32 can compute during G7 execution. `compute_wait()` acknowledges completion and returns hardware clocks. `compute_release()` releases ownership. Wait before changing programs. Use one driver interface per ownership session. The reserved state variables are `fc_running` and `fc_resident`.
- The [Node SDK](../site/fox-compute.js) attaches to one private Wasm instance. It provides alloc/free, upload/download, enqueue/wait and run. Buffer lengths and offsets in those calls are **words**. Jobs snapshot the binary and arguments. The host queue drains in order at wait, retains one complete program and invalidates the cache after faults. It is software scheduling on one hardware issue stream. A raw kernel has access to the full 256 KiB of XMEM. Do not place secrets or other users' buffers in its address space.

### Optimization and evidence / 优化与复验

The backend performs constant folding, shift/add synthesis, block-local common subexpression elimination, loop-invariant motion limited by live register pressure, branch threading and dead definition elimination. Liveness covers both branch edges. Graph coloring and copy coalescing share 15 usable registers in each bank. The physical zero registers are reserved. Excess pressure, nonuniform branches and programs exceeding 256 words produce source diagnostics.

| Work, 4 waves | Hand / Fox words | Hand / Fox core | Hand / Fox cold |
|---|---:|---:|---:|
| Vector, 256 values | 12 / 12 | 124 / 122 | 346 / 343 |
| INT8 GEMM, 128³ | 37 / 85 | 8,802 / 8,799 | 15,253 / 15,538 |
| Classifier, 1 image | 166 / 172 | 463 / 487 | 1,616 / 1,676 |
| Classifier, 2,000 images | 166 / 172 | 37,555 / 36,346 | 52,832 / 51,659 |
| Julia, 128 × 80 | 117 / 118 | 69,010 / 68,398 | 72,346 / 71,740 |

矩阵的 B 面板依次取 2、2、3、4、5 组，首轮加载与计算重叠，后续各行重复使用。该方案针对四组驻留的稳态吞吐。代码从 37 个字增长到 85 个字，冷启动多用 285 拍。单张推理同样要付出准备开销，少量图片时可减少驻留组。所有数据均为同一电路时钟尺度的仿真结果，未取得开发板频率、功耗或实测吞吐。没有 CUDA 二进制兼容层。

The [benchmark](../sim/fox3-bench.cjs) checks every result against independent arithmetic. The stress sweep compares 25 hand/Fox pairs at matching wave counts and checks non-multiple tails. Throughput is hand clocks divided by compiled clocks. Cold totals include program upload, input transfer, dispatch and readback. [Independent Verilator execution](../sim/nativeg7.cpp) validates 16 compiled matrix/classifier rows via public pins. Run `python reproduce.py --g7-only --browser` with the [native prerequisites](verification.md). The 24 original assembly rows remain independent controls.
