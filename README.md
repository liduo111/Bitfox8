<div align="center">

# BITFOX 8  ·  赤狐 8

**Give a chip four frames. Can it tell which way a ring is moving and whether it’s growing?**

Bitfox 8 is an experimental computer built from Verilog, its own instruction sets, compilers and a small operating system kernel. Run video inference across four CPUs, a programmable GPU and a neural processor in your browser. Inspect the instructions at any clock, or take the original 8-bit console for a 3D race.

[**Open the heterogeneous lab**](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&lang=en&task=motion) · [**简体中文**](README.zh-CN.md) · [80-second tour](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-tour.mp4) · [Offline lab](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-system.html) · [FoxOS SDK](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-system.zip) · [Full console](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1.html) · [All downloads](https://github.com/liduo111/Bitfox8/releases/tag/v8.1.0)

[![Verify](https://github.com/liduo111/Bitfox8/actions/workflows/verify.yml/badge.svg)](https://github.com/liduo111/Bitfox8/actions/workflows/verify.yml)
[![V8.1](https://img.shields.io/badge/V8.1-RTL_simulation-17735b)](https://github.com/liduo111/Bitfox8/releases/tag/v8.1.0)

[Jump to cycle 4,166](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&lang=en&task=motion&tab=trace&tick=4166) · [16 tasks](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&lang=en&task=tasks) · [Retry a timeout](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&lang=en&task=relay&recover=1) · [Compare schedules](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&lang=en&tab=bench) · [Four-core matrix](https://liduo111.github.io/Bitfox8/q8.html?task=matrix&lang=en&v=8.1.0) · [Play the console](https://liduo111.github.io/Bitfox8/?v=8.1.0)

</div>

## V8.1 · How do four frames travel through six processors?

[Run Motion-4](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&lang=en&task=motion). The first clip shows a ring moving up and to the right as it grows. Click through its four frames, then select **All six issue** and **Inspect**. On a single clock edge each CPU issues a dot product while the GPU and NPU both issue multiply-accumulates. Step one clock at a time to check program counters, task switches, interrupts and which bytes of shared memory are safe to read.

[![Motion-4 predictions for clip one above a seven-row CPU, GPU, NPU and DMA timeline for the full 144-clip run](docs/images/os81-motion-en.png)](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&lang=en&task=motion)

### From one digit to four frames

The original digit recognizer sees a single picture. The new network predicts **shape, horizontal motion, vertical motion and change in scale**. Repeat the first frame four times and the number of fully correct street clips falls from 1,152 to 59. Select **Rain errors** to examine a real misclassification and all 16 raw scores.

- [Training](experiments/motion/train.py) used 41,472 synthetic clips and a five-stage INT8 network. The held-out set renders 1,152 trajectories in four scenes. In normal playback **4,589 of 4,608 clips** have all four answers correct. [Reversal and freeze controls](reports/motion-accuracy.csv) test dependence on frame order. Accuracy on natural video is unknown.
- An [independent NumPy check](reports/os81-numpy.log) covers 6,912,000 intermediate and output values across 13,824 inferences. Even on the 19 mistakes, the circuit should reproduce the model’s scores exactly. Labels stay on the host.
- Choose **Options → Save pixels** for a raw example. Edit the bytes and use **Open pixels** to run it locally. Each clip has four 16 × 16 grayscale frames with byte values 0–127. A local file has no labels, so the lab reports arithmetic agreement only.

### Spending less time waiting

[N75](site/motion.fox4) extracts features from each frame. [G7](site/temporal.g7) interleaves the four embeddings and runs two temporal layers. Four Q8 workers claim ready clips and compute the four output heads. The GPU can fetch weights early. A [hardware progress register](rtl/bf_rt81.v) holds dependent reads until the NPU has finished the relevant rows. G7 then notifies the CPUs as results arrive. A full batch takes one NPU launch and one GPU launch.

[One 4,124-word BFX2 image](site/motion.fox4) processes 144 street clips on the same circuit, with 10,985,472 useful MACs. **All 2,304 signed scores match** across schedules. Counts are simulated clocks. Cold totals include program and input transfers, launch, execution, drain and readback.

| [Schedule](reports/os81-bench.csv) | Clips per tile / GPU waves | Execution | Cold total |
| --- | ---: | ---: | ---: |
| One active CPU | — | 810,727 | 815,974 |
| Four CPUs | — | 205,757 | 211,004 |
| Serial | 16 / 2 | 39,629 | 44,876 |
| Software pipeline | 16 / 2 | 19,295 | 24,542 |
| Serial, tuned | 144 / 3 | 24,128 | 29,375 |
| Software pipeline, tuned | 40 / 3 | 16,707 | 21,954 |
| **Hardware stream** | **16 / 2** | **12,101** | **17,348** |

The [216-point search](reports/os81-search.csv) selects schedules on development inputs and replays the winners on held-out clips. On this workload the stream is **17.00×** as fast as four CPUs during execution and **12.16×** including cold transfers. It is **1.38×** as fast as the tuned software pipeline during execution. G7 and N75 are both busy for 9,159 clocks, issue MACs together on 3,072, and share 21 arithmetic issue clocks with all four CPUs. [Inspect one of those clocks](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&lang=en&tab=trace&tick=4166).

### Scheduling with FoxOS and FoxRT

[FoxOS](site/foxos.b32) links trusted applications and the kernel into one image. Each core supports four tasks, for 16 in total. In the [preemption experiment](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&lang=en&task=tasks), change the time slice and watch the kernel save integer state, change stacks, manage deadlines, wake other cores and return from interrupts. Slot 0 owns its core’s vector state. Sibling tasks execute scalar code. The system uses a shared address space and has no process isolation, filesystem or Linux compatibility layer.

[FoxRT](site/lib/hetero.fox4) gives applications asynchronous submission and completion tickets. Clients share [three device queues](site/lib/queues.fox4). In [Relay](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&lang=en&task=relay), 12 clients issue 60 requests. With H0 dedicated to dispatch, raising the in-flight limit from one to three cuts execution from **63,928 to 34,417 clocks**. Select a request to see queue and device times, or [force an NPU timeout and retry](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&lang=en&task=relay&recover=1). [Pulse](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&lang=en&task=pulse) overlaps sensor computation with a 48 KiB DMA backup.

[![Relay shows the lifetime of requests across three devices and four cores](docs/images/os81-relay-en.png)](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&lang=en&task=relay)

Use Node.js 22 or 24 in the repository or extracted SDK. Choose a fresh directory for the first command.

~~~sh
node tools/foxos.cjs demo motion --dir run01
node tools/foxos.cjs replay run01
node tools/foxos.cjs demo relay --placement split --width 3 --rounds 5 --retry
python scripts/os81.py
~~~

[Write a task](guides/foxos.md) · [Edit code](https://liduo111.github.io/Bitfox8/os81.html?v=8.1.0&lang=en&task=tasks&tab=code) · [Native replay](reports/os81-native.log) · [Formal checks](reports/os81-proof.log) · [Mapping estimates](reports/os81-area.csv) · [Offline Q8](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-quad.html) · [Fox 4 SDK](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-quad.zip)

Paired XC7 mappings estimate 3.26% more logic cells for the four-core cluster and 0.30% more for the complete compute SoC with the asynchronous memory bridge. DSP and block RAM counts are unchanged. The browser uses on-chip shared memory. Board frequency, power and external DRAM performance remain unmeasured.

### Can the same machine handle a second job?

[Duet](https://liduo111.github.io/Bitfox8/os81.html?task=duet&lang=en&v=8.1.0) combines the video batch with an independent 320-point sensor filter. Launch one [4,375-word program](site/duet.fox4) with four different placements. At a 2,048-clock quantum, splitting the filter over the second slots on H1–H3 moves video completion from clock 12,076 to 12,096. The full workload finishes **7,093 clocks sooner**, at 12,191 instead of 19,284. Follow a sample to its CPU in the waveform. Click a completion time to see its instructions.

[![Three sensor tasks share cores with Motion-4. The input and filtered signal sit above their completion intervals.](docs/images/os81-duet-en.png)](https://liduo111.github.io/Bitfox8/os81.html?task=duet&lang=en&v=8.1.0)

[Try a 64-clock slice](https://liduo111.github.io/Bitfox8/os81.html?task=duet&duetSlice=64&lang=en&v=8.1.0). The ranking flips. Reserving H3 now takes 12,927 clocks, against 17,673 for the split filter. [All 68 runs](reports/os81-duet.csv) check the video results and every filter output.

## V8.0 · How do four CPUs execute one program?

[Open the matrix lab](https://liduo111.github.io/Bitfox8/q8.html?lang=en&task=matrix&v=8.1.0), switch from **1** to **4** active cores and press **Replay**. Both runs use one binary to multiply two 128 × 128 matrices. A single core fills the whole grid. Four cores each own a 64 × 64 quadrant. Color follows the writer observed at the memory port. Select any cell to inspect the value, processor ID and store cycle.

[![Four colors show where each CPU wrote its share of the 16,384 matrix results](docs/images/q8-matrix-en.png)](https://liduo111.github.io/Bitfox8/q8.html?lang=en&task=matrix&mode=owners&v=8.1.0)

**Can the cores do different things at once?** Open the [signal trace](https://liduo111.github.io/Bitfox8/q8.html?lang=en&task=signal&view=trace&v=8.1.0) and find a cycle with different PCs. One vertical line crosses four instruction streams running a smoothing filter, slope estimator, envelope follower and trigger. [Fox 4 parallel sections](site/signal.fox4) distribute four functions across four independently sequenced B32 processors. Each has registers, 16 KiB of private data RAM, a stack, timer, interrupts and vector execution. M76 provides 256 KiB of shared memory.

[![The same input feeds four independent programs within one Fox 4 image. At clock 66 all four PCs differ.](docs/images/q8-signal.png)](https://liduo111.github.io/Bitfox8/q8.html?lang=en&task=signal&view=trace&v=8.1.0)

### Single-core performance and scaling

First, keep the **123-word binary** for the original 32³ matrix kernel. Moving it from B32 to one Q8 P core cuts execution from 40,161 to 29,666 cycles, a **1.35×** gain. Recompile [the same source](site/matrix.fox2) with Fox 4 and its automatic vectorization and blocking produce a 361-word program that spends 4,403 cycles in the kernel. The [single-core comparison](reports/q8-compiler.csv) also lists full program time.

Now use the large matrix and neural network from the G7 and N75 experiments, plus two scalar workloads. Each row fixes the input and binary. Separate circuits with one to four physical P cores match the corresponding worker counts on a four-core circuit. Inspect the [full counters](reports/q8-bench.csv) and [physical scaling](reports/q8-scale.csv).

| Task | 1 core | 2 cores | 3 cores | 4 cores | Execution gain | Including transfers |
|---|---:|---:|---:|---:|---:|---:|
| [128³ INT8 matrix](site/panels.fox4) | 156,883 | 78,451 | 55,329 | **39,235** | **3.999×** | 3.444× |
| [2,000 synthetic digits](https://liduo111.github.io/Bitfox8/q8.html?lang=en&task=digits&v=8.1.0) | 389,448 | 194,968 | 130,238 | **97,797** | **3.982×** | 3.571× |
| [Q12 Mandelbrot](https://liduo111.github.io/Bitfox8/q8.html?lang=en&task=fractal&mode=owners&v=8.1.0) | 2,022,383 | 1,011,567 | 674,479 | **505,736** | 3.999× | 3.977× |
| [Four signal functions](site/signal.fox4) | 68,669 | 35,151 | 35,617 | **20,768** | 3.306× | 3.065× |

The matrix sustains **53.45 useful multiply-accumulates per cycle**, 83.5% of the 64-lane peak. Three cores take longer than two on the four uneven signal functions. The fractal renderer avoids long tails by using an atomic counter to distribute work in 16-pixel chunks.

**What if there is only one image?** [Splitting by image](https://liduo111.github.io/Bitfox8/q8.html?lang=en&task=digits&count=1&v=8.1.0) leaves three cores idle. Both runs take 561 clocks. [Splitting each layer by neuron](https://liduo111.github.io/Bitfox8/q8.html?lang=en&task=latency&mode=owners&v=8.1.0) takes 301 clocks on four cores. Replay the writes to 24 hidden units and ten output scores. Across the full batch, all 48,000 hidden activations, 20,000 scores and 2,000 decisions agree with NumPy. The model itself recognizes 1,984 digits correctly. Click **Next miss** to inspect the other 16.

### Symmetric or mixed cores?

[Set a DSP limit](https://liduo111.github.io/Bitfox8/q8.html?lang=en&view=results&v=8.1.0). We ran the same 28 candidates on eight circuits for [224 measured trials](reports/q8-design.csv). Each P core uses 16 INT8 multipliers. An E core reuses four multipliers over four steps for the same instruction. These are the fastest measured matrix configurations under three cluster budgets.

| CPU DSP limit | Fastest measured mix | Tuned execution | Estimated LC | BRAM36 |
|---:|---|---:|---:|---:|
| 40 | 2P | 77,947 | 6,546 | 32 |
| 56 | 2P + 2E | 62,288 | 12,080 | 64 |
| 80 | **4P** | **38,983** | 12,894 | 64 |

The default 4P wins all three workloads in this search. The default matrix binary keeps 1,726 words and finishes in 48,136 clocks including transfers. The fastest execution saves 252 clocks but needs 9,902 words. Loading it raises the total to 56,060. [XC7 estimates](reports/q8-area.csv) separate the cluster from the shared memory and accelerators. Adding M76, G7, N75 and DMA brings the compute system to 177,427 estimated logic cells, 168 BRAM36 and 952 DSPs. Device timing and power await physical implementation.

### Write a Fox 4 program

[Edit and run in the lab](https://liduo111.github.io/Bitfox8/q8.html?lang=en&task=custom&view=code&v=8.1.0) or unzip the [SDK](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-quad.zip) and use Node.js 22 or 24. Fox 4 provides partitioned loops, dynamic work queues, parallel sections, barriers, interprocessor notification and atomic addition. A fixed bare-metal team shares one loadable BFX2 image with independent control flow. Q8 has no OS, virtual memory or process isolation. The B8 console and legacy single-core B32 labs retain their own boot paths.

```sh
node tools/fox4.cjs demo matrix --cores 1
node tools/fox4.cjs demo matrix --cores 4 --profile
node tools/fox4.cjs demo matrix --max-dsp 56
node tools/fox4.cjs demo digits --count 1
node tools/fox4.cjs run site/team.fox4 --fixture team --trace trace.json
```

[Design and reproduction guide](guides/q8.md) · [Processor cluster](rtl/bf_q8_cluster.v) · [Fox 4 compiler](site/fox4.js) · [Formal checks](reports/q8-proof.log) · [SoC replay](reports/q8-native.log) · [Q8 in the console](https://liduo111.github.io/Bitfox8/?lab=quad&lang=en&v=8.1.0)

## V7.6 · How fast can the chips exchange data?

[Start with one picture](https://liduo111.github.io/Bitfox8/?lab=memory&tab=boot&program=fields&v=8.1.0). The input stores all even scanlines first, then the odd ones. [Fox 2 firmware](site/fields.fox2) boots on B32 and programs five DMA descriptors. Each RGB row spans 477 bytes, so a single stray write could damage the padding. Click any row to follow it from input to output. The page displays the bytes read back from simulated external memory. All **15,264 pixels** match in **3,044 clocks** at the default settings.

[![The two input fields, the interleaved image and the selected row in both memory layouts](docs/images/m76-fields.png)](https://liduo111.github.io/Bitfox8/?lab=memory&tab=boot&program=fields&v=8.1.0)

[Run the whole machine](https://liduo111.github.io/Bitfox8/?lab=memory&tab=joint&v=8.1.0). B32, G7, N75 and five DMA engines are busy together for **607 of 9,306 clocks**. M76 divides 256 KiB into eight banks with independent read and write arbitration. In the [trace](docs/images/m76-joint.png), select **看峰值** to inspect all sixteen grants on one clock. The test checks the final contents of every bank.

| Experiment | Control | M76 | Throughput gain |
|---|---:|---:|---:|
| [128 KiB copy](reports/m76-transfer.csv), engine clocks | 8,194 | **1,027** | 7.98× |
| [Two descriptors, 64-byte stride](reports/m76-stride.csv), legacy fabric vs paired M76 | 519 | **138** | 3.76× |
| [128³ INT8 matrix](reports/m76-workloads.csv), R16 sequential vs overlapped external I/O | 3,774 | **2,364** | 1.60× |
| [2,000 digit images](reports/m76-workloads.csv), same R16 comparison | 7,464 | **3,972** | 1.88× |

The last two rows include input, execution and full output after setup, with one shared 64 B/clock memory model and 24 clocks of latency. The [duplex test](https://liduo111.github.io/Bitfox8/?lab=memory&tab=copy&path=tile&v=8.1.0) moves 128 KiB **each way** in 1,025 clocks, or **255.75 B/clock** combined on chip. The mixed workload averages 44.50 B/clock in bank grants. [Check the original G7 kernel and its tuned replacements](https://liduo111.github.io/Bitfox8/?lab=memory&tab=gpu&v=8.1.0) for an example where a wider memory system alone costs 14 clocks.

[Select a latency and stall rate](https://liduo111.github.io/Bitfox8/m76.html?lang=en&v=8.1.0#heat). Overlapping transfers wins all 224 measured NPU pairs, with speedups from 1.26× to 2.45×. Each cell links to a fresh circuit run. The [670 configurations](reports/m76-sweep.csv) include the full set of interactive experiments.

**Should you double the NPU?** [Vary the memory clock](https://liduo111.github.io/Bitfox8/?lab=memory&tab=bench&v=8.1.0). In the eight-job firmware test, R32 wins at the fastest shared interface. At the slowest, R16 finishes **153 clocks earlier**. [XC7 synthesis](reports/m76-area.csv) estimates 167,869 logic cells for the R16 subsystem, up 22.1% from the compatibility build, with the same 140 RAMB36 and 880 DSP48 blocks. The V7.6 memory lab retains its single B32 control. [Three additional scalar ports](https://liduo111.github.io/Bitfox8/?lab=memory&tab=cache&v=8.1.0) exercise cache invalidation and atomics with generated requests. Board timing, external DRAM and power remain unmeasured.

[Memory architecture and reproduction](guides/m76.md) · [Verilog](rtl/bf_m76_grid.v) · [Download the memory kit](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-memory.zip) · [Independent replay](reports/m76-native.log) · [NumPy checker](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-numpy.zip) · [Formal checks](reports/m76-proof.log)

```sh
node tools/m76.cjs boot --program fields
node tools/m76.cjs flow --task 2000 --rows 32 --duplex true
```

The N75 lab below retains the V7.5 memory path so you can reproduce the earlier processor comparison.

## V7.5 · Which processor should run this network?

[Draw a digit](https://liduo111.github.io/Bitfox8/?lab=npu&task=draw&v=8.1.0) or [explore 2,000 test images](https://liduo111.github.io/Bitfox8/?lab=npu&v=8.1.0). Inspect the 24 hidden activations and ten scores, then jump to any of the 16 mistakes. The three processors agree on every prediction. In the large tests the page runs G7 and N75 on demand and shows the verified B32 recording. Press **重测 B32** to replay the long CPU program. Small tests run all three.

[![The N75 lab compares the CPU, GPU and NPU on identical digit images and exposes the hardware issue trace](docs/images/n75-digits.png)](https://liduo111.github.io/Bitfox8/?lab=npu&v=8.1.0)

| INT8 work, first run | B32 CPU | G7 GPU | N75 R16 | N75 vs G7 | N75 vs B32 |
|---|---:|---:|---:|---:|---:|
| [128 × 128 × 128 matrix](https://liduo111.github.io/Bitfox8/?lab=npu&task=matrix&v=8.1.0), core clocks | 2,431,761 | 8,799 | **2,141** | **4.11×** | 1,135.81× |
| Matrix with I/O | 2,438,005 | 15,016 | **8,356** | **1.80×** | 291.77× |
| 2,000 images, 64 → 24 → 10, core clocks | 9,444,390 | 30,142 | **3,836** | **7.86×** | 2,462.04× |
| Images with I/O | 9,460,655 | 44,411 | **18,104** | **2.45×** | 522.57× |

All timings are simulated clock counts. Core time includes internal transfers and first weight load. I/O adds AXI input, launch, completion and output. [The full table](reports/n75.csv) also counts cold setup and resident weights separately. G7 uses the fastest measured wave count for each workload. All 16,384 matrix words, 48,000 hidden bytes, 20,000 scores and 2,000 labels match. The model gets **1,984 / 2,000** synthetic images right.

[Choose a batch under a latency budget](https://liduo111.github.io/Bitfox8/n75-batch.html?lang=en&v=8.1.0). Across [150 measured sizes](reports/n75-batch.csv), a 1,000-clock budget admits **97 images** on a first submission or **118** with resident weights. The result includes transfers. At 22–25 images, streaming costs three extra clocks. From 29 onward it helps at every measured point.

[Watch the host read while the NPU computes](https://liduo111.github.io/Bitfox8/?lab=npu&tab=io&v=8.1.0). A separate N75-only scheduling experiment drains completed rows early. Competition slows the core, yet the last result arrives sooner. Matrix time including transfers falls from 8,356 to **6,706** clocks and batch inference from 18,104 to **14,859**. The main table keeps sequential downloads on all three processors.

| XC7 mapping, isolated module | DSP48 | RAMB36 | Estimated logic cells | Useful MAC / clock / DSP, batch |
|---|---:|---:|---:|---:|
| B32 | 8 | 0 | 1,634 | 0.047 |
| G7 including floating point | 356 | 32 | 95,960 | 0.331 |
| N75 R8 | 256 | 8 | 22,491 | 1.834 |
| **N75 R16** | **512** | **8** | **32,707** | **1.809** |
| N75 R32 | 1,024 | 8 | 56,063 | 0.969 |

[Explore four builds](https://liduo111.github.io/Bitfox8/?lab=npu&tab=area&v=8.1.0). R16 leads in useful MACs per thousand estimated logic cells on both tests. It issues up to **1,024 signed INT8 MACs per clock** and sustains 95.66% of peak on the matrix, 90.43% on the batch and 1.93% on a single image. R32 reaches the matrix memory traffic floor of 1,536 cycles. The full B32 subsystem with R16, G7, DMA and memory maps to 880 DSPs and 140 RAMB36 blocks. These are synthesis estimates. Board timing, power and placement remain open.

[Compare four Icarus traces on one clock axis](https://liduo111.github.io/Bitfox8/?lab=npu&tab=waves&v=8.1.0) or [download the VCDs](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-waves.zip). R32 spends 3,531 of 3,578 batch clocks transferring data. Doubling DSPs from R16 raises throughput by only 7.2% on this batch.

[Program a custom layer](https://liduo111.github.io/Bitfox8/?lab=npu&tab=custom&v=8.1.0) · [N75 guide](guides/n75.md) · [NPU SDK](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-npu.zip) · [B32 driver](site/n75.fox2) · [Convolution](examples/n75-conv.json) · [Area and efficiency](reports/n75-devices.csv) · [Scale sweep](reports/n75-scale.csv) · [Raw XC7 results](reports/xc7-npu.txt)

### A frame from our own racing game

[Open the race vision experiment](https://liduo111.github.io/Bitfox8/?lab=npu&tab=vision&v=8.1.0). Pick a car or a lane marker, inspect nine RGB contributions behind one pixel, then edit a 3 × 3 filter. B8 drives the game, V6 renders the scene and the host resizes and arranges the pixels. N75 computes eight feature maps. Packing six overlapping windows into one row cuts the 80 × 60 run from **40,099 to 13,389** device clocks including setup and transfers. All 38,400 outputs match the single-window layout and an independent reference. [Read the measurements](reports/n75-vision.log).

[![B8 and V6 render the scene, while N75 computes signed edge responses across eight channels](docs/images/n75-vision.png)](https://liduo111.github.io/Bitfox8/?lab=npu&tab=vision&v=8.1.0)

## V7.4 · Where did the 384,000 bytes go?

[Inspect a misclassified digit](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=classify&tab=profile&v=8.1.0) and compare all ten scores. FoxNN feeds 24 hidden activations per image directly to the next matrix operation. Across 2,000 synthetic images this removes one 192,000-byte write and one read. The exact same 20,000 logits produce the same 1,984 correct predictions.

[![A misclassified digit, ten scores, execution timeline and Fox source hotspots](docs/images/foxnn-profile.png)](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=classify&tab=profile&v=8.1.0)

| Four-wave classifier | G7 clocks | With transfers | Cold start | Shared-memory traffic |
|---|---:|---:|---:|---:|
| V7.4 write and reload control | 45,541 | 59,810 | 60,782 | 610,544 B |
| V7.4 fused, aligned | **30,142** | **44,411** | **45,299** | **226,544 B** |

Using the same input bytes and the same readback layout, the B32 DOT8 program takes 9,460,655 clocks with transfers. The [six-way comparison](reports/classifier.csv) gives a **213.03×** simulated clock ratio for B32 versus aligned FoxNN on this batch. To rerun both processors locally, use `node sim/g7-bench.cjs --stress`.

The fused path takes **17.1% fewer core clocks** than the [already fused V7.1 program](reports/fox3.csv) at 36,346 clocks. The separate control above isolates the effect of intermediate storage inside one launch. The profiler counts every clock and connects hot instructions to editable source.

[Try a different matrix shape](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=dense&tab=profile&v=8.1.0) and time each FoxBLAS schedule, or [have B32 dispatch a BF16 network twice](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=mlp&tab=profile&v=8.1.0). Three waves win the FP16 dense example. Four win the BF16 network. Download the Fox, G7 and B32 programs and replay them offline.

[API and examples](guides/libraries.md) · [All kernels](reports/libraries.csv) · [12 tuning trials](reports/library-tuning.csv) · [B32 dispatch](reports/library-host.csv) · [XC7 estimate](reports/xc7-libraries.txt) · [Offline SDK](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-fox-compute.zip)

## V7.3 · One matrix, two storage formats

Run the same input through [FP16](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=mixed&tab=profile&v=8.1.0) and [BF16](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=bfloat&tab=profile&v=8.1.0). Click any cell to compare GPU readback with an original-input double-precision reference, then switch to the signed error map. Both programs keep the accumulator in FP32 through 2,097,152 fused multiply-adds. Three waves reach **98.81%** matrix pipeline utilization in 132,653 core clocks or 140,929 clocks including transfers.

[![Mixed matrix and signed error map](docs/images/mixed-error.png)](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=mixed&tab=profile&v=8.1.0)

[Mixed precision guide](guides/mixed.md) · [Measurements](reports/mixed.csv) · [Fox source](site/mixed.fox3) · [Resource estimates](reports/xc7-mixed.txt)

## V7.2 · Two answers to one expression

Select the first output in the [FP32 experiment](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=float&tab=profile&v=8.1.0). Separate multiplication and addition return zero. A single rounding preserves 2⁻⁴⁶. Both programs execute on G7. In the [degree-five polynomial](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=polynomial&tab=profile&v=8.1.0), fusion reduces core time from 336 clocks to 256 for 256 inputs.

[![FP32 output bits and measured hardware clocks](docs/images/fp32-fma.png)](https://liduo111.github.io/Bitfox8/?lab=compute&kernel=float&tab=profile&v=8.1.0)

[FP32 contract and tests](guides/fp32.md) · [Measurements](reports/fp32.csv) · [Four-stage pipeline](rtl/bf_g7_fp_lane.v) · [Area estimates](reports/xc7-fp32.txt)

## V7.1 · Write GPU kernels in Fox

Edit a kernel in [Fox Compute](https://liduo111.github.io/Bitfox8/?lab=compute&v=8.1.0), click a machine instruction to find its source, inspect any captured 64-lane writeback or watch B32 submit a second job to a resident kernel. The workbench runs compiled and handwritten images on the same Verilog-derived model.

[![Fox 3 source, matrix and linked G7 instructions](docs/images/fox3-panels.png)](https://liduo111.github.io/Bitfox8/?lab=compute&v=8.1.0)

With four waves, 2,000 synthetic digits take 36,346 core clocks in Fox versus 37,555 in assembly. The 128³ product saves three core clocks but adds 285 clocks when program loading counts. Inspect [25 pairwise comparisons](reports/fox3-bench.log) and [16 independent Verilator runs](reports/fox3-native.csv).

[Programming guide](guides/fox3.md) · [B32 dispatch](site/dispatch.fox3) · [Download SDK](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1-fox-compute.zip) · [Cycle breakdown](reports/fox3.csv)

## V7.0 · Follow a dot product from instruction to writeback

[Open the G7 lab](https://liduo111.github.io/Bitfox8/?lab=g7&mode=matrix&v=8.1.0) and click a square in the result. The timeline jumps to the clock when **64 signed results** appeared together. Try one resident wave, then four. The multipliers stay the same. More work can issue while another wave waits for data.

[![Interactive G7 timeline, 128 by 128 output and a 64-lane register write](docs/images/g7-matrix.png)](https://liduo111.github.io/Bitfox8/?lab=g7&mode=matrix&v=8.1.0)

| Same input and result format | B32 execution | G7 execution | B32 with I/O | G7 with I/O | Speedup with I/O |
|---|---:|---:|---:|---:|---:|
| [128 × 128 INT8 matrix product](https://liduo111.github.io/Bitfox8/?lab=g7&mode=matrix&v=8.1.0) | 2,431,761 | 8,802 | 2,438,005 | 15,019 | **162.33×** |
| [One digit](https://liduo111.github.io/Bitfox8/?lab=g7&mode=digits&batch=1&v=8.1.0) | 5,112 | 397 | 5,254 | 542 | **9.69×** |
| [Ten digits](https://liduo111.github.io/Bitfox8/?lab=g7&mode=digits&v=8.1.0) | 47,610 | 593 | 47,824 | 800 | **59.78×** |
| [2,000 synthetic test images](https://liduo111.github.io/Bitfox8/?lab=g7&mode=digits&batch=2000&v=8.1.0) | 9,444,390 | 37,555 | 9,460,655 | 51,824 | **182.55×** |

These are **simulated clock counts** at equal frequency. I/O covers input, submission through completion and readback. Program loading is separate. Choose **含装载** to include it. The CPU controls are the existing Fox 2 programs using packed DOT8. The GPU runs [hand-written kernels](site/panels.g7). The initial CPU numbers come from the checked replay. **重跑 B32** runs the CPU locally and compares its output with the GPU's. [All 24 configurations](reports/g7-timings.csv) matched an [independent Verilator run](reports/nativeg7-test.log).

**What if B32 submits the work?** The table uses direct host submission. In a [separate driver test](guides/g7.md#offload), B32 uploads one G7 kernel and runs three jobs. With both programs loaded from scratch, one digit gets a **1.08×** speedup over B32 alone. Reusing the programs delivers **8.92×** for one digit, **161.82×** for the matrix and **182.38×** for 2,000 images, including input and readback. [See every stage](reports/g7-offload.csv).

**Why does the gap grow with the batch?** One wave can process eight images. A single image still pays for loading the weights and leaves most rows unused. On 2,000 images, four waves reuse the weights and keep the next work ready. All 48,000 hidden activations and 20,000 scores agree with B32. The model gets 1,984 labels right. Select **看错例** to inspect the other sixteen.

| [Neural inference](https://liduo111.github.io/Bitfox8/?lab=g7&mode=digits&v=8.1.0) | [Integer fractals](https://liduo111.github.io/Bitfox8/?lab=g7&mode=fractal&width=256&v=8.1.0) |
|---|---|
| ![One prediction and the hidden layer](docs/images/g7-digits.png) | ![Julia pixels returned by G7](docs/images/g7-julia.png) |
| Read individual activations, inspect all ten scores and export the batch. | Four waves claim work with atomic adds. G7 computes iterations and RGB with ordinary integer instructions. |

### What the hardware does

The [B32 build](rtl/bf_b32_soc.v) has one CPU, a [64-lane compute GPU](rtl/bf_g7.v) and the original [V6 graphics engine](guides/gpu6.md). Four resident waves share the same execution lanes. A packed dot beat performs up to **256 signed byte products**. The best 128³ schedule uses the multiply pipeline on 8,192 of 8,802 clocks. With two DMA copies and 8,192 competing atomic requests, the same schedule takes [21,200 clocks](reports/g7-stress.log). The B8 console remains available as the default build.

A [full-system test](reports/native32-g7.log) runs the neural racer, G7, DMA and two native clients together. The captures with G7 active and idle agree on [921,600 pixels and 2,400 audio samples](reports/b32-g7.log). These V7.0 measurements use the original integer pipeline. See the [FP32 measurements](guides/fp32.md) for the floating extension. There is no CUDA binary compatibility or measured FPGA clock. The [area report](reports/xc7-blocks.txt) maps G7 alone to an estimated 64,581 logic cells, 324 DSP48E1 and 32 RAMB36E1.

[Edit a kernel](https://liduo111.github.io/Bitfox8/?lab=g7&mode=code&v=8.1.0) · [Launch from Fox](https://liduo111.github.io/Bitfox8/?lab=fox2&example=dispatch&v=8.1.0) · [ISA and measurements](guides/g7.md) · [CLI](tools/g7.cjs) · [Experiment kit and Python verifier](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-compute.zip)

## V6.9 · One address change puts four memory banks to work

[Copy 4 KiB with two DMA channels](https://liduo111.github.io/Bitfox8/?lab=soc&mode=banks&pitch=64&v=8.1.0). Start at a **64 B** row pitch. Four requesters compete for bank 0 while three banks sit idle. Select **80 B** and each new row starts one bank further along. The same 512 reads and writes now split evenly across all four banks. Time from submission through the last completion poll drops from **519 to 138 clocks**. Scrub the trace to inspect each address, grant and retry.

[![Four simultaneous bank transfers in the cycle inspector](docs/images/soc-banks.png)](https://liduo111.github.io/Bitfox8/?lab=soc&mode=banks&v=8.1.0)

**How does a single B32 process six times its local memory capacity?** Two 128 × 128 INT8 inputs and an INT32 output occupy 96 KiB. The 256 KiB shared region holds the complete tensors. B32 claims a stripe of rows and queues the next input while it computes the current tile. Each completed 16 × 32 block goes back to its place in shared RAM, lighting up the corresponding part of the heatmap.

| Experiment | What you can verify |
|---|---|
| [Compare copies](https://liduo111.github.io/Bitfox8/?lab=soc&mode=copy&v=8.1.0) | A 1 KiB copy takes 93 clocks including configuration and polling, down from 1,551. Including upload, acknowledgement and readback, 3,093 becomes 247. |
| [Claim tickets](https://liduo111.github.io/Bitfox8/?lab=soc&mode=tickets&v=8.1.0) | Two test clients obtain 64 distinct tickets from one counter. Two independent counters finish faster and each starts at zero. |
| [Step the tiles](https://liduo111.github.io/Bitfox8/?lab=soc&mode=matrix&v=8.1.0) · [Edit the source](https://liduo111.github.io/Bitfox8/?lab=fox2&example=tiles&v=8.1.0) | 524,288 DOT8 instructions and 2,431,761 CPU clocks. An [independent Verilator run](reports/nativemem-test.log) checked all 16,384 INT32 outputs. |
| [Classify a batch](https://liduo111.github.io/Bitfox8/?lab=soc&mode=digits&v=8.1.0) | Upload weights and ten inputs once, execute and read back in 47,824 clocks. A separate run checked 48,000 activations and 20,000 scores on 2,000 synthetic examples. |

Computing a full 128-term reduction removes the work of merging four partial sums. This accounts for most of the matrix gain. Prefetch saves another 5,328 clocks in this layout. With 32 × 32 × 32 tiles it **costs** 96 clocks. See [all four runs](generated/fabric.json).

In a [second Verilator test](sim/nativemem.cpp) the same B32 program shares the matrix with two [software clients](sim/peers.hpp). They claim 4 + 2 + 2 stripes from one atomic counter, with no gaps or duplicates. All 16,384 outputs match again. This pass checks the protocol. Only the single-CPU pass contributes to the timing above.

The [top level](rtl/bitfox_system.v) selects a single-core B8 or B32. The SoC lab uses B32 with four banks, two queued 2D DMA engines, a 128-bit AXI4 burst port and two native sockets. G7 shares P6 and P7 with external clients. The control bus and dedicated V6 graphics memory remain.

[Interfaces and Fox examples](guides/fabric.md) · [Data kit with Python verifier](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-fabric.zip) · [DMA stress](reports/xmem-stress.log) · [Graphics under traffic](reports/native32-test.log) · [Resource estimates](reports/xc7-blocks.txt)

## V6.8 · Draw a digit for the processor

[Open the sketchpad](https://liduo111.github.io/Bitfox8/?lab=fox2&example=digits&sample=3&v=8.1.0), draw a 7 over the sample and press **识别**. The browser streams 64 grayscale values through six input bits. [Fox code](site/digits.fox2) compiled to BFX2 runs a 64 → 24 → 10 INT8 network on the [B32 CPU](rtl/bitfox32.v). Inspect the 24 hidden activations, ten signed scores and register writes.

[![The B32 sketchpad with ten scores and 24 hidden activations](docs/images/runtime-preview.png)](https://github.com/liduo111/Bitfox8/releases/download/v6.8.0/Bitfox8-V6.8-demo.mp4)

The [training script](experiments/digits/train.py) generates 10,000 synthetic examples from original strokes. The quantized model classified 1,984 out of 2,000 separately generated test examples correctly. All 2,000 ran through the B32 input port, with every hidden value and score matching an independent scalar reference. **The 99.2% result applies only to this synthetic set.** Real handwriting can differ. On the sample 7, auto-vectorization cuts inference from 11,600 to **3,608** simulated CPU clocks with 444 DOT8 instructions.

| Open an experiment | What to look for |
|---|---|
| [Dynamic matrix](https://liduo111.github.io/Bitfox8/?lab=fox2&example=buffers&phase=4&v=8.1.0) | Inspect 1,024 outputs, then free the inputs. The same CSV is still available. The kernel takes 43,219 clocks, the full program 61,032. |
| [Heap fragmentation](https://liduo111.github.io/Bitfox8/?lab=fox2&example=heap&phase=5&v=8.1.0) | 384 bytes are free. The largest hole has 256. Go one step forward to see adjacent spaces merge. |
| [Three tasks](https://liduo111.github.io/Bitfox8/?lab=fox2&example=signal&phase=110&v=8.1.0) | One CPU samples, filters and displays a signal at three intervals using a shared 64-byte ring buffer. |
| [Library breakpoint](https://liduo111.github.io/Bitfox8/?lab=fox2&example=buffers&break=dot&v=8.1.0) | Step the first executed DOT8 inside `tensor.fox2` with F10. Its four signed products leave 20,863 in r8. |

The [runtime](site/lib) is written in Fox. Import `memory`, `math`, `tensor` and `tasks` to use dynamic buffers, fixed point, vector and matrix operations and cooperative scheduling. Programs share the existing 16 KiB SRAM, ISA and loader. Tasks run on one core and explicitly return control to the scheduler.

[Runtime guide](guides/runtime.md) · [26 programs and sources](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-cartridges.zip) · [Digit replay](reports/runtime-digits.log) · [214 full SRAM comparisons](reports/runtime-cross.log) · [32-second racing and matrix replay](https://github.com/liduo111/Bitfox8/releases/download/v6.7.0/Bitfox8-V6.7-demo.mp4)

[**Decision 30**](https://liduo111.github.io/Bitfox8/?lab=fox2&decision=30&v=8.1.0) · [Inspect a DOT8](https://liduo111.github.io/Bitfox8/?lab=fox2&break=dot&v=8.1.0) · [Matrix explorer](https://liduo111.github.io/Bitfox8/?lab=fox2&example=matrix&v=8.1.0) · [Compare seven builds](https://liduo111.github.io/Bitfox8/?lab=fox2&tab=compare&v=8.1.0) · [Play the 8-bit console](https://liduo111.github.io/Bitfox8/?v=8.1.0)

## V6.7 · Can Fox get close to hand-tuned assembly?

[![Three B32 implementations make the same driving decision](docs/images/fox2-preview.png)](https://github.com/liduo111/Bitfox8/releases/download/v6.7.0/Bitfox8-V6.7-demo.mp4)

The [neural racer](site/ridge.fox2) and [matrix product](site/matrix.fox2) use ordinary loops. Fox 2.0 checks their bounds, assigns registers, groups aligned signed bytes into four-lane DOT8 instructions and reuses loads across neighboring outputs. The [compiler](site/fox2.js) emits a BFX2 cartridge for the same [B32 RTL](rtl/bitfox32.v) used by the hand-written programs.

| Simulated CPU clocks, lower is better | V6.6 assembly | Tuned assembly | Fox 2 fast | Fox vs tuned |
|---|---:|---:|---:|---:|
| Mean per decision, 475 samples | 550.73 | 377.73 | **380.73** | +0.79% |
| Full race through the last SHOW | 332,907 | 250,732 | **268,718** | +7.17% |
| 32 × 32 signed matrix product | 87,171 | 40,035 | **40,161** | +0.31% |
| Matrix program including both input fills | 103,567 | 56,431 | **56,563** | +0.23% |

The strongest controls use [unrolled layers](experiments/fox2/network.inc) and [four-column blocking](experiments/fox2/matrix-tiled.b32). Fox spends three extra clocks per decision. Most of the full-race gap is in initialization, driving logic and scene updates. Fast builds use 2,708 and 492 code bytes, versus 2,508 and 432 for the tuned controls. All seven paths agree on all 475 actions, 29,245,440 pixels, 380,800 audio samples and 1,024 matrix results. These are simulation results for two workloads. The timers exclude upload and rendering.

[![Three heatmaps at the same kernel clock, reconstructed from B32 stores](docs/images/fox2-stores.png)](https://liduo111.github.io/Bitfox8/?lab=fox2&example=matrix&tab=compare&v=8.1.0)

Try **性能对比 → 本机复测** to rerun the three DOT8 builds of the racer. The matrix comparison also runs a fourth build using dynamic buffers. Open the matrix, select an output cell and click a bar to expand four signed products. Change `N` from 32 to 31 and press **Ctrl + Enter** to see the fallback when alignment can no longer be proved.

```sh
node tools/fox.cjs compile site/matrix.fox2 -o generated/product.bfx2 --asm generated/product.b32 --map generated/product.json
node tools/fox.cjs run site/ridge.fox2 --frames 476 --profile
node sim/fox2-bench.cjs --video
```

The [race log](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-updates.csv) shows a three-clock gap for every one of the 475 decisions. That accounts for 1,425 clocks of the difference, leaving 16,561 in startup and the rest of the update loop. The [matrix log](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-stores.csv) gives the exact time each implementation writes each result, including the dynamic buffer version.

**Why does a smaller matrix take longer?** A 31-byte stride prevents aligned word loads on some rows. The dense 31 × 31 program takes 206,729 clocks. [Padding the same inputs](experiments/fox2/pad31.fox2) costs 378 more bytes of array space and enables four-lane arithmetic, bringing the total down to 59,998 clocks including initialization. Try both sources in the kit’s `layout` directory or [reproduce the 16-seed test](guides/fox2.md).

[Language, ABI and measurements](guides/fox2.md) · [14-program benchmark kit](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-benchmarks.zip) · [Raw counts](generated/fox2-stats.json) · [CPU replay](reports/fox2-video.log) · [Verilog checks](reports/fox2-cross.log)

## V6.6 · A 32-bit CPU behind the wheel

On decision 30 the neural driver scores boost at **−32,812**. Truncating to signed 16 bits would turn it into **+32,724** and ask the car to accelerate. Open [the paused workbench](https://liduo111.github.io/Bitfox8/?lab=b32&decision=30&v=8.1.0) to see the full score, then click **继续**. Hold the arrow keys or the touch controls to take the wheel. Release to hand it back. The engine toggle plays audio from the RTL motor.

The [2,176-byte cartridge](generated/ridge32.bfx2) contains an [assembly game](site/ridge.b32), a trained **8 → 16 → 4** network and its weights. On every driving decision the CPU reads the car state, constructs eight inputs, performs 192 signed multiply-accumulates, chooses a controller action and advances the game. It sends scene bytes to the existing GPU and issues SHOW. The [assembly replay](docs/images/b32-race.png) shows the resulting RGB565 stream and activations.

| Same 475 decisions | Mean CPU clocks per decision | Code bytes |
|---|---:|---:|
| 8-bit, shared weights | 6,907.51 | 2,458 |
| 8-bit, fixed weights | 1,897.87 | 4,524 |
| B32, scalar MAC | 1,490.73 | 2,164 |
| **B32, four signed lanes per DOT8** | **550.73** | **2,164** |

All four programs match on the hidden layer, scores, actions and game state. The car takes first place on update 440 and finishes on 476 with 3 HP. On the same B32 core, the scalar routine takes **2.71×** the decision clocks of the packed path. The 8-bit implementations also change how weights are stored. The comparison excludes startup, the rest of the game and graphics. It measures simulated CPU work. Both B32 builds still use 21,084,512 GPU clocks for the race.

### What changed inside the processor?

| | Bitfox 8 · default console | B32 · optional system target |
|---|---|---|
| Execution | 8-bit accumulator and index | Two in-order stages, 16 × 32-bit registers, byte PC |
| Program | Classic ROM or 4,096 × 16-bit words per slot | Two 64 KiB slots, 16,384 × 32-bit words each |
| Data | 240 private bytes | 16 KiB private SRAM, stack in memory |
| Computation | 8 × 8 multiply, carry chains | 67 opcodes, full multiply halves, divide, remainder, MAC, DOT8 |
| Control | Return stack and polling | Register calls, timer and DMA interrupts, precise fault stops |
| Software | Fox 1.0, assembly, BFX1 | Assembly, disassembly, source maps, BFX2 |

The [system top](rtl/bitfox_system.v) selects a core at build time. Both use the shared 4 KiB scratchpad, DMA and AXI4-Lite fabric. The lab pauses the default console and opens a separate RTL simulation. The old menu and six games still run on Bitfox 8. Fox 1.0 continues to target that CPU. B32 runs bare-metal programs.

1. [Stop before DOT8](https://liduo111.github.io/Bitfox8/?lab=b32&break=dot&v=8.1.0). Press **单周期** to see the wait state and **单指令** to see r3 change from −100 to 16,150 in signed mode.
2. Try [a recursive call](https://liduo111.github.io/Bitfox8/?lab=b32&example=stack&v=8.1.0), [a timer expiring during division](https://liduo111.github.io/Bitfox8/?lab=b32&example=interrupt&v=8.1.0) or [an interrupt-driven DMA copy](https://liduo111.github.io/Bitfox8/?lab=b32&example=copy&v=8.1.0). Click a line number for a breakpoint. F10 steps, Ctrl + Enter rebuilds.
3. Download [the cartridge pack](https://github.com/liduo111/Bitfox8/releases/download/v7.0.0/Bitfox8-V7.0-cartridges.zip). Open `.b32` or `.bfx2` in B32 and `.fox` or `.bfx` in Fox. Open `.fox2` in Fox 2.0. The offline HTML includes all three tools.

[B32 architecture, timing and opcode table](guides/b32.md) · [Source of both byte kernels](experiments/b32/byte-kernels.cjs) · [Icarus cross-check](reports/b32-cross.log) · [Four-way replay](reports/b32-video.log) · [Resource estimates](reports/xc7-blocks.txt)

## V6.5 · Write the game, compile it and race it

Open [the Fox workbench](https://liduo111.github.io/Bitfox8/?lab=fox&v=8.1.0). Change `BOOST_SPEED` on line 4 from 10 to 12, press **Ctrl + Enter**, then click **装载并运行**. Watch the speedometer climb to 360 km/h. The two programs finish first on updates 476 and 426 respectively. At 30 game updates per second, the new rule cuts race time from **15.87 to 14.20 seconds**.

[![Ridgeline source beside a running CPU and GPU preview](docs/images/fox-editor.png)](https://liduo111.github.io/Bitfox8/?lab=fox&v=8.1.0)

[300 km/h](https://liduo111.github.io/Bitfox8/?game=ridge&cpu=load&v=8.1.0) · [360 km/h](https://liduo111.github.io/Bitfox8/?game=ridge&cpu=turbo&v=8.1.0) · [Original assembly](https://liduo111.github.io/Bitfox8/?game=ridge&cpu=classic&v=8.1.0) · [Compare CPU clocks](https://liduo111.github.io/Bitfox8/?lab=fox&tab=compare&v=8.1.0) · [Debug a dot product](https://liduo111.github.io/Bitfox8/?lab=fox&example=dot&v=8.1.0)

The [Fox source](site/ridge.fox) goes through a parser, type checker and optimizer to produce [assembly](generated/ridge65.asm), a [438-byte executable](generated/ridge65.bfx) and a [source map](generated/ridge65.map.json). The host writes the new words into an inactive slot over AXI4-Lite. The circuit checks length and CRC before activating the program. No resynthesis is needed to change a game rule. Open **指令调试** to follow a statement through machine instructions, registers and private RAM.

| Same 476-update race | Program words | Retired instructions | CPU clocks | Of which bus waits |
|---|---:|---:|---:|---:|
| Original assembly | 239 | 46,802 | 86,830 | 40,028 |
| Fox without optimization | 318 | 63,686 | 67,494 | 3,808 |
| Fox default | **214** | **45,021** | **48,829** | **3,808** |

The CPU retains an 8-bit data path and 16-bit instructions. Executable capacity grows from 256 words per classic page to 4,096 words per upload. The new ISA adds long jumps, 16 return levels, 8×8 multiplication, arithmetic with carry and single-cycle private memory operations. **43.8% fewer CPU clocks** than the original mostly reflects fewer bus waits. Optimization alone saves **27.7%** on the same ISA. These measurements keep the original speed setting and exclude upload and GPU work. The quicker finish above comes from changing the game rule.

On V6.5 the classic, built-in Fox and uploaded Fox races match for every one of 146,227,200 pixels and 380,800 audio samples per run. Against the v6.1.0 archive, a [dashboard fix](reports/hud-diff.log) changes 014 to 270 on 16 frames. All other pixels and audio match.

[Language and tutorial](guides/fox.md) · [ISA and loader](guides/isa65.md) · [Trace 222 host transfers](https://liduo111.github.io/Bitfox8/?bus=program&v=8.1.0) · [Replay evidence](reports/fox-video.log)

## V6.1 · Ridgeline

Start ninth on a coastal road at sunset. The first opponent is in the middle. Steer right, wait for a gap, then hold boost. You have 40 game seconds, three hit points and eight cars to pass. **← →** steer, **↑** boosts, **↓** brakes, **R** restarts at the manual grid. Press **Space** to pause, **N** to advance one update and **Esc** to return. Touch controls and WASD work too. Enable **引擎声** for the 24 kHz hardware engine and impact sounds.

The default [Fox version](site/ridge.fox) and the [original 239-word program](site/ridge.asm) both implement steering, collisions, boost, overtakes, finish logic and the default automatic pilot. The V6 GPU projects a 501-triangle local scene, clips coverage to the viewport and uses a depth buffer to order surfaces. The vehicles, road and gates are 3D geometry. A panning panorama supplies the bay and skyline. **Ridgeline drives only the V6 path.** The original five games keep their PPU, V5 and V6 comparisons.

[![The cockpit, live frame counters and controls](docs/images/ridgeline.png)](https://liduo111.github.io/Bitfox8/?game=ridge)

| [Freeze a frame](https://liduo111.github.io/Bitfox8/?game=ridge&lab=race&slice=wire) | [Give a network the controls](https://liduo111.github.io/Bitfox8/?game=ridge&drive=int8) |
|---|---|
| ![GPU output beside submitted triangles](docs/images/race-layers.png) | ![Eight inputs, sixteen activations, four output scores](docs/images/race-ai.png) |
| Select **查看 3D 分层** to replay projected vertices or render the same scene with depth visible or disabled. | Select **查看 AI** to see the last decision. A **host-side** INT8 model uses 272 bytes of parameters and controls the game through button inputs. |

The CPU pilot finishes in **476 updates**. Across the run the GPU accepts 179,443 triangles and uses 40,357–56,223 rendering clocks per frame. The optional neural experiment reaches first place with firmware AUTO disabled. Its multiply-accumulates run on the host. The simulated AXI port and SRAM carry the inputs and results. [Watch both runs together](https://github.com/liduo111/Bitfox8/releases/download/v6.1.0/Bitfox8-V6.1-duel.mp4). The cars take different lines on 275 of 476 updates. The largest gap appears at 6.8 seconds. [Game and renderer](guides/ridge.md) · [Network, numeric tests and compiler roadmap](guides/compute.md) · [Race verification](reports/race-regression.log)

## V6 · From triangles to programmable pixels

[![The 106-triangle Bitfox model in the V6 hardware renderer](docs/images/mesh.png)](https://liduo111.github.io/Bitfox8/?lab=3d&mesh=fox&spin=1)

[Spin the fox](https://liduo111.github.io/Bitfox8/?lab=3d&mesh=fox&spin=1) and drag it back toward the light. The model contains 106 triangles. The browser supplies vertex packets and a camera setting over AXI4-Lite. The Verilog design rotates the vertices, projects them onto the screen, shades each face and decides which surface is closest at every pixel. Try the [chip](https://liduo111.github.io/Bitfox8/?lab=3d&mesh=chip), switch to **深度** for the depth image, or load a small local OBJ with **导入 OBJ**.

[Reverse two intersecting triangles](https://liduo111.github.io/Bitfox8/?lab=3d&mesh=cross) using **反转三角形提交顺序**. With depth testing enabled, their default pose has **zero** changed pixels. Disable **深度测试** and flip the order again. This time **3,277** pixels change. The same experiment runs in the [automated geometry test](sim/mesh-check.cjs).

| [Change the program](https://liduo111.github.io/Bitfox8/?game=sky&shader=pulse&lab=shader) | [Compare a game frame](https://liduo111.github.io/Bitfox8/?game=road&shader=neon) |
|---|---|
| ![A and B after each shader instruction](docs/images/shader-lab.png) | ![Sunset Run through V5 and a V6 pixel program](docs/images/programmed.png) |
| Click a pixel to trace both registers. Edit up to eight instructions, press Ctrl + Enter to preview and select **写入 GPU** to commit. | Pick any two of the dedicated PPU, scalar V5 and SIMD8 V6. Pause with Space, step with N and open **图形检查器** for the actual packets. |

### What got faster?

The [same 17 game frames](reports/native-test.log) took **2,175,073 V5 clocks and 168,152 V6 clocks** from SHOW to last output, a **12.94×** improvement at equal frequency. With the identity program, V6 matched V5 across 36,540,000 raster positions including blanking. The baseline includes 87 rasters after adding the sixth game. All five older game ROMs and their 20 sampled in-game images on both earlier paths match V6.0. The menu images and settings navigation changed.

The eight lanes work on adjacent pixels. A background command clears a coverage mask in 960 clocks, then the resolver combines colors with the texture as it streams 7,680 groups. Each group traverses four RGB stages. In Sky Courier, the first frame costs 61,441 PPU clocks, 130,578 V5 clocks and 10,240 V6 clocks. A four-instruction program keeps that V6 cost. Eight instructions take a second pass and raise it to 17,920.

**These are render clocks.** Three display paths run side by side and present together. The browser simulates them all. Neither game cadence nor measured board frequency follows from this ratio. See [GPU architecture, ISA and benchmarks](guides/gpu6.md), [individual FPGA block estimates](reports/xc7-blocks.txt) and [the earlier V5 interface](guides/gpu.md).

![Clock counts, packet issue times and the three selectable page pairs](docs/images/inspector.png)

## Observe an AXI4-Lite transaction

[Follow a shader upload](https://liduo111.github.io/Bitfox8/?bus=shader). The external host writes four words to addresses `40003000–4000300C` and commits the length at `40003020`. In a [game trace](https://liduo111.github.io/Bitfox8/?game=road&bus=game), the CPU selects a display list at `4000001C` and launches a frame at `40000020`. The next SHOW snapshots the program. A later edit cannot recolor a partially drawn frame.

Try [DMA with concurrent polling](https://liduo111.github.io/Bitfox8/?bus=dma) or [fault injection and recovery](https://liduo111.github.io/Bitfox8/?bus=fault). Each experiment runs in an isolated SoC instance. Inspect each response, export a CSV or read the [register map](guides/bus.md) and [bare-metal example](site/dma.asm). The three initiators share a 4 KiB scratchpad and a peripheral window. Instruction fetch and pixel transport retain dedicated paths.

## What does it take to put one pixel on a screen?

Press **Enter** and a red car appears under a striped sun. A small CPU has just left an 83-instruction launcher, selected a different program bank, reset its working state and started a game. It describes the scene in bytes. A graphics processor turns those bytes into 61,440 colors, and a second circuit scans the finished picture at a steady rate.

Bitfox 8 lets you follow that journey in both directions. Start with a line of assembly and see its effect on the road. Start with a pixel and read the video signals that carry it. The project brings together a custom ISA, the Fox compiler, a two-pass assembler, a dual-slot program store, Verilog RTL, six games, a simulation compiler and a test bench that compares two independent execution paths.

**V8.1 is a playable digital prototype.** The CPU, graphics, input and video pipeline have passed simulation. Physical FPGA timing, board wiring and monitor compatibility remain unverified.

## Explore the machine

| What to try | What to look for |
|---|---|
| [N75 · Neural processor](https://liduo111.github.io/Bitfox8/?lab=npu&v=8.1.0) | Run the same tensors on B32, G7 and N75, inspect memory traffic and download B32 code. |
| [G7 · Compute GPU](https://liduo111.github.io/Bitfox8/?lab=g7&mode=matrix&v=8.1.0) | Compare the processors, inspect writeback and edit a kernel. |
| [SoC · Shared RAM](https://liduo111.github.io/Bitfox8/?lab=soc&v=8.1.0) | Scrub the four banks, compare copies, multiply tiles and run a batch of images. |
| [Fox 2.0 · Compiler](https://liduo111.github.io/Bitfox8/?lab=fox2&v=8.1.0) | Follow a loop to DOT8, inspect matrix outputs and compare assembly. |
| [B32 · Processor lab](https://liduo111.github.io/Bitfox8/?lab=b32&v=8.1.0) | Watch neural inference, step through assembly and inspect interrupt returns. |
| [V7.0 · Play the console](https://liduo111.github.io/Bitfox8/) | Select Ridgeline or compare renderers on the other five cartridges. |
| [V3 · Compare renderers](https://liduo111.github.io/Bitfox8/compare/) | Pause and drag the divider across the tail lights. Canvas and the RGB565 circuit draw the same game state in different ways. |
| [V1 · Program the CPU](https://liduo111.github.io/Bitfox8/cpu/) | Step through a program, inspect the registers or edit assembly. The original browser peripherals make experiments quick. |

The instrument panels are in Chinese. **Arrow keys** navigate and take manual control. **Enter / Z** selects or pauses. **Esc / X** returns to the library and ends the current run. Click **系统设置** for automatic play, scanlines and game speed. Settings survive a cartridge change and reset on power-up.

Open **固件与电路** for the last 64 instructions. Open **查看视频信号** to freeze the display and move the probe over a pixel, a black border or a sync interval.

## Six ways to play

The console starts in autoplay. Press a direction to take over, or switch off **自动操控** in settings before starting. When a round ends, press **Enter** to retry or **Esc** to return to the same tile.

| Cartridge | Controls | Win condition |
|---|---|---|
| **Ridgeline** | ← → steer, ↑ boost, ↓ brake | Pass eight rivals in 40 game seconds with at least one hit point. |
| **Sky Courier** | ↑ ↓ fly through mail gates | Reach 12 points. Center shots count twice. Miss three gates and the flight ends. |
| **Aurora Guard** | ← → track the drone | Align for eight updates to fire. Stop 12 drones before three get through. |
| Sunset Run | ← → steer | Collect blue gems and dodge red crosses. Every third consecutive pickup adds a bonus. Reach 12 before losing three lives. |
| Lunar Court | ↑ ↓ move the left paddle | First to three points wins. Hit near a paddle tip to redirect the ball as rallies speed up. |
| Light Garden | Tap ← → to change frequency | Match the target ratio for 24 updates before time runs out. Complete five locks. |

| Sky Courier | Aurora Guard |
|---|---|
| ![Mail plane approaching a gate](docs/images/sky.png) | ![Tracking a drone over the city](docs/images/guard.png) |

## One instruction, three timescales

The CPU's data path is eight bits wide. Each instruction occupies 16 bits. Classic instructions pair an opcode byte with an operand. ISA 6.5 also packs an address and immediate into one store or a 12-bit target into a branch.

~~~asm
; Excerpt from the left turn in site/road.asm
LDA $02       ; read the car position
SUBI 4        ; move four units left
STA $02       ; RAM and the graphics unit both see the write
; ... the game updates the remaining objects ...
LDI 0         ; select the racing display list
STA DRAW      ; write the list number to $F7
SHOW          ; all three paths render this frame
~~~

1. **Instruction time.** The [CPU](rtl/bitfox8.v) commits a store. The [system bus](rtl/bf_fabric.v) updates data RAM and exposes the write to all three graphics paths. One byte can move a car without the CPU painting its body pixel by pixel.
2. **Rendering time.** In the five comparison games, [SHOW](rtl/bf_ppu.v) holds CPU execution while the PPU, [V5](rtl/bf_gpu.v) and [V6](rtl/bf_gpu6.v) each generate a 320 × 192 RGB565 frame. Their durations depend on the scene. A change in the light-trail frequency requires an extra clear pass.
3. **Display time.** The [scanout unit](rtl/bf_scan.v) reads one 120 KiB page while the other receives new pixels. It swaps pages only on a frame boundary. If the last write lands on that very edge, the current image stays up for another refresh.

~~~mermaid
flowchart LR
    Keys[Buttons] --> Pad[Sync and debounce]
    Pad --> Bus[AXI4-Lite control]
    DMA <--> Bus
    Host <--> Bus
    Bus <--> SRAM[4 KiB shared]
    Bus <--> Device[Device window]
    ROM[Seven classic banks and Fox firmware] --> CPU[Bitfox 8 CPU]
    CPU <--> Bus
    Bus <--> Loader[Dual program store]
    Loader --> CPU
    CPU <--> RAM[240 B private RAM]
    Bus <--> RAM
    RAM -->|Scene writes| PPU[Graphics processor]
    Bus -->|SHOW| PPU
    Bus -->|SHOW| GPU[V5 GPU]
    Bus -->|F7| FIFO[Display list + FIFO]
    FIFO --> GPU
    Art --> GPU
    FIFO --> Wide[V6 SIMD8]
    RAM --> Ride[Race projection]
    Ride --> Wide
    RAM --> Audio[24 kHz PCM]
    Bus -->|Mesh and program| Wide
    Art --> Wide
    Wide -->|128 bit| Triple[V6 A/B]
    Triple --> Hold[Joint page flip and selection]
    GPU -->|RGB565| GFB[GPU A/B]
    GFB --> GS[GPU scanout]
    GS --> Hold
    Art[Texture and lookup ROMs] --> PPU
    PPU -->|RGB565| FB[Two frame buffers]
    FB --> Scan[640 x 480 scanout]
    Scan --> Hold
    Hold --> TX[Three TMDS encoders]
~~~

The video design targets a 25.2 MHz pixel clock. Each raster contains 800 × 525 clock positions, including blanking. A 2× scale produces a 640 × 384 image centered in a 640 × 480 active area. The resulting **60 Hz** refresh is independent of the game's **30 or 15 updates per second**. The browser runs at the host machine's speed.

![Inspecting an individual position on a scanline, including the sync and TMDS words](docs/images/signal.png)

## Seven programs on the default 8-bit console

| Bank | Firmware | Words used | Hardware technique |
|---|---|---:|---|
| 0 | [Sunset Run](site/road.asm) | 143 / 256 | Fixed-point road perspective, scrolling skyline and layered sprites |
| 1 | [Lunar Court](site/orbit.asm) | 170 / 256 | Ball, paddles, impact effects and score compositing |
| 2 | [Light Garden](site/bloom.asm) | 115 / 256 | 64 vertices, integer interpolation and a persistent hue / lifetime buffer |
| 3 | [Launcher](site/menu.asm) | 83 / 256 | Cartridge selection, settings and a bank switch through address F3 |
| 4 | [Sky Courier](site/sky.asm) | 117 / 256 | Moving mail gates, wind streaks and sprite compositing |
| 5 | [Aurora Guard](site/guard.asm) | 134 / 256 | A moving drone, a lock meter and a timed laser beam |
| 6 | [Ridgeline · default](site/ridge.fox) | 214 / 4,096 | Fox firmware, private stores, wide arithmetic and calls |
| 6 · ASM | [Ridgeline](site/ridge.asm) | 239 / 256 | Overtakes, steering, S-bends, collision and finish rules |

The launcher runs on the same CPU as the games. On reset the system selects bank 3. A store to F3 selects another program, clears working RAM and restarts execution at the image entry, normally word zero. The active display and preferences remain available across that change. The hardware can keep generating video while the CPU switches programs.

<details>
<summary><strong>See the V3 renderer comparison</strong></summary>

![Reference Canvas images on the left and simulated hardware output on the right](docs/images/comparison.png)

The left column uses the original JavaScript renderer. The right column uses an RTL-derived graphics model. Glow, color depth and decay differ by design. The numerical verification below compares two executions of the **same RTL**.

</details>

## How the browser earns its pixels

[The netlist compiler](sim/emit.py) translates a supported subset of flattened Yosys netlists into a two-state clock model. Zig compiles that model to WebAssembly. The [bridge](sim/bridge.c) clocks the CPU, three renderers and their scanout units, skips idle periods and evaluates TMDS codes on demand. Interactive mode also reuses a tested scanout map. Add `?scan=full` for the cycle-by-cycle display path. Browser input enters after debounce. A separate [Verilator harness](sim/native.cpp) drives the complete top level through raw button inputs, reset and clock.

| V7.0 reference run | Result | Evidence |
|---|---|---|
| N75 | All signed byte triples twice, four array sizes, 19 Verilator jobs and concurrent transfers | [Arithmetic](reports/nativen75-test.log) · [Pins](reports/n75-native.log) · [System](reports/n75-check.log) · [Browser](reports/n75-ui.log) |
| G7 V7.0 compute | 66 opcodes, 9 faults, 24 timing rows, 84 layouts and concurrent graphics | [Stress](reports/g7-stress.log) · [RTL pins](reports/nativeg7-test.log) · [Video](reports/b32-g7.log) · [UI](reports/g7-ui.log) |
| Shared memory | 16,384 complete lines, 2,048 randomized descriptors, independent RTL matrix | [Banks](reports/banks.log) · [Bursts](reports/fabric.log) · [Workloads](reports/xmem-workloads.log) · [UI](reports/soc-ui.log) |
| Fox runtime | 2,048 allocator transitions, 2,000 synthetic test images, 214 full SRAM checks | [Allocator and arithmetic](reports/runtime-stress.log) · [Inference](reports/runtime-digits.log) · [RTL](reports/runtime-cross.log) · [Sketchpad and debug](reports/runtime-ui.log) |
| Fox 2.0 | 55,296 arithmetic checks, seven implementations, independent Verilog checks for four compiled programs | [Compiler](reports/fox2-check.log) · [Arithmetic](reports/fox2-stress.log) · [RTL](reports/fox2-cross.log) · [Browser](reports/fox2-ui.log) |
| B32 core and tools | 48,000 register results, 67 opcodes, 8 faults, full 64 KiB image | [Stress](reports/b32-stress.log) · [CLI](reports/b32-cli.log) · [Chrome](reports/b32-ui.log) |
| B32 system | Four-state cycle checks and 476 race checkpoints. Independent Verilator top captures 921,600 pixels and 2,400 samples | [Icarus](reports/b32-cross.log) · [System](reports/b32-capture.log) |
| B32 race | 29,245,440 pre-scanout pixels and 380,800 motor samples checked per path | [Race](reports/b32-video.log) |
| 8-bit CPU and loader | 65,536 byte pairs, 16 call levels, 4,096-word upload and failed replacement | [ISA](reports/isa.log) · [Loader](reports/program65.log) |
| Fox | 11,490 arithmetic and condition checks, cross-page execution, breakpoints and file round trips | [Compiler](reports/fox-check.log) · [CLI](reports/cli-check.log) · [Browser](reports/fox-ui.log) |
| Ridgeline | 486 race frames checked. Three independent complete captures and 2,400 signed PCM samples | [Race](reports/race-regression.log) · [Controls](reports/ridge-ui.log) |
| Host INT8 | 475 manual decisions replayed on the CPU, 16 numeric test vectors | [Network](reports/inference.log) · [CPU](reports/ridge.log) |
| SIMD8 rasterizer | Differential scalar images under stalls, flips and scaling | [Wide test](reports/wide.log) |
| Pixel programs | 103 RTL programs plus 491,520 pixel checks | [Pipeline](reports/shader.log) · [Scalar oracle](reports/shader-check.log) |
| Geometry | 19 cases including per-pixel Z, order reversal and OBJ input | [Meshes](reports/mesh-check.log) · [Depth](reports/depth.log) |
| AXI4-Lite and DMA | 2,653 reads and 1,604 writes in the game trace. Separate three-way contention and firmware tests | [Bus log](reports/bus.log) |
| Full-system raster simulation | 87 rasters, 36,540,000 clocks, 109,620,000 TMDS symbols | [Native log](reports/native-test.log) |
| Browser versus RTL | 41 pairs, 25,190,400 RGB565 pixels in total, **zero mismatches against each corresponding reference** | [Comparison log](reports/comparison.log) |
| GPU rasterizer | 61,440 analytical pixel checks, including clipping and flips | [Shape tests](reports/raster.log) |
| Original firmware playthroughs | Five wins, five losses, pause, retry, return and cursor restoration | [Game log](reports/gameplay.log) |
| Display protocol and input | Late writes, incomplete frames, repeated scanout, bounce and held buttons | [Edge cases](reports/edges.log) |
| Standalone serializer | 1,028 words per lane including all four control symbols | [Serial test](reports/serial.log) |

These measurements describe the tested scenarios. They do not establish timing closure or electrical compliance. The [serializer](rtl/bf_serial.v) is a separately tested reference. The [system top](rtl/bitfox_system.v) exposes parallel symbols for a future board adapter.

## Run and rebuild

Download the [single HTML file](https://github.com/liduo111/Bitfox8/releases/download/v8.1.0/Bitfox8-V8.1.html) and open it locally, or clone the repository. Replaying the saved test vectors takes Python and Node.js. No FPGA tools or npm packages are needed for this check.

~~~sh
git clone https://github.com/liduo111/Bitfox8.git
cd Bitfox8
node tools/n75.cjs matrix --stream -o generated/matrix
node tools/n75.cjs digits 2000 --stream -o generated/digits
node tools/b32.cjs run site/packed.b32 --trace
node tools/g7.cjs run site/digits.g7 --input generated/g7-examples.bin --range 131072,480 -o scores.bin
node tools/b32.cjs run site/ridge.b32 --frames 31 --peek 552
node tools/fox.cjs run site/dot.fox
node tools/fox.cjs run site/ridge.fox --frames 500
python scripts/check.py
~~~

For a full rebuild, install the [toolchain and prerequisites](guides/verification.md), then run the following commands.

~~~sh
npm ci --ignore-scripts
python reproduce.py --rebuild --rtl --browser
~~~

## Where the project goes next

The [roadmap](ROADMAP.md) explores compact results, on-device preprocessing, isolated workloads and physical implementation. Board transport, pin assignments and physical timing remain open.

[Architecture and register map](guides/architecture.md) · [Verification](guides/verification.md) · [Release history](CHANGELOG.md) · [Working on Bitfox](CONTRIBUTING.md)

Bitfox 8 is a personal, AI-assisted hardware and software project. The source, captures and commands are included so the engineering claims can be checked directly.
