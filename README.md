# In Parallel

**One image, three executions.** Drag across a grayscale photograph to see what histogram equalization changes. Then follow a pixel into a private histogram, watch threads take turns merging their bins, or see how MPI ranks assemble the same lookup table.

A personal portfolio extension by **Renad Ibrahim**, built on a team HPC project. The original contributors and report are credited [below](#credits).

![Image comparison, histogram inspector and OpenMP execution](docs/screenshots/workspace.png)

## Try it

Use Node.js 24 or later and pnpm. The browser build runs independently of the native toolchain. From the repository root in PowerShell, install project dependencies once and start the demo.

```powershell
pnpm.cmd install --frozen-lockfile
npm.cmd run dev
```

Open [the workspace](http://127.0.0.1:5173/) or the loopback address printed by Vite. For a production build, use `npm.cmd run build` followed by `npm.cmd run preview`.

1. Drag the white divider or focus it and use the arrow keys. Home and End expose each side, and Enter centers the divider. Zoom with the wheel, pan by dragging, and click to pin a pixel. Click the zoom percentage for 1:1 scale.
2. Use the folder in the left rail for samples, uploads and the **4 × 4** worked example. The image comparison initially previews the final result. Play, step or seek to reconstruct the computation. Settings can keep the final image visible.
3. Click a thread or rank to inspect its assigned region, private histogram, bin range and prefix offset. Double-click the trace header to expand. Hollow tokens indicate waiting. Draggable dividers and collapsed panels persist in local storage.
4. Open **Compare** and select two or three implementations. Select a pair to inspect exact output differences, independent of the playback position.
5. Under **Benchmarks**, expand a row to see individual trials and a separate stage profile. Switch to **Source.cpp** to follow the corresponding C++ operations.

### Run native experiments

The tested setup uses 64-bit Windows, Visual Studio with Desktop development with C++, CMake tools and Ninja, plus the Microsoft MPI SDK and runtime with `mpiexec` on PATH. The original WinForms project additionally needs C++/CLI. From a normal PowerShell session after installing the JavaScript dependencies, run the following.

```powershell
npm.cmd run native
npm.cmd test
npm.cmd run local
```

Open [the local runtime](http://127.0.0.1:5173/). **Run** executes the selected kernel in Workspace or Source. Compare includes the sequential baseline even when its lane is hidden. **Run sweep** measures a range of worker counts, always including one worker for each implementation. The runner accepts up to 16 workers, 100 repetitions and 20 warm-ups. A fresh run replaces the active experiment. Re-select a sample to restore its bundled recording.

The browser decodes each image once and truncates the mean of its RGB channels. The local runner receives those same grayscale bytes over loopback. The Vite native endpoint accepts same-origin requests on 127.0.0.1. Keep this development server private.

### Optional live C++ demo

After building the native runners, use `npm.cmd run hybrid` and open [the local hybrid preview](http://127.0.0.1:5174/). This starts the frontend and API on separate loopback origins.

The frontend works on its own by default. When a separate API is configured, **Enable live C++** checks availability without uploading an image. **Run on server** sends grayscale pixels, dimensions and worker settings. Choose **Compare** to run Sequential, OpenMP and MPI on the same image. The original checks and histogram kernels also run in this mode.

The public API accepts up to 2,097,152 pixels, 4,096 pixels per side and two threads or ranks. One shared host runs the jobs serially. Cloud results show raw trials and verified outputs. Use the recorded or local experiments for scalability graphs. If the API is unavailable, the browser keeps the image and restores the sample recording or an educational sequential walkthrough.

See [the deployment guide](docs/deployment.md) for the local two-server preview, Linux Docker build, API contract, resource limits and zero-cost hosting conditions. No service URL is bundled by default.

### Static portfolio build

```powershell
npm.cmd run build:pages
npm.cmd run preview:pages
```

Preview [the Pages build](http://127.0.0.1:4173/histogram_parallelism_visualizer/). Vite produces a complete static site under `dist/`. The default Pages base is `/histogram_parallelism_visualizer/`, configurable with `PAGES_BASE`. The commands above only build and preview locally. The [GitHub Actions workflow](.github/workflows/visualizer.yml) verifies the feature branch and publishes from `main` after verification passes.

The [public visualizer](https://renadibrahim23.github.io/histogram_parallelism_visualizer/) includes Camera, Clock and five LOL low-light scenes. The local catalog also includes Moon. Static uploads get a sequential TypeScript walkthrough. Recorded parallel traces and benchmark tables are available only for matching sample inputs. The browser verifies a SHA-256 digest of the decoded pixels before using a recording. Serve the app over HTTPS or localhost for Web Crypto.

### LOL low-light samples

Open **Image explorer → LOL · Low light**. Start with Writing desk (17), then compare Under the sink (105), Still life (450), Backpack (515) and Shoes (643). These scenes come from the `our485` split of [LOL](https://daooshee.github.io/BMVC2018website/) by Chen Wei, Wenjing Wang, Wenhan Yang and Jiaying Liu.

The full dataset is separate from this repository. Each sample reads only the 528 × 352 low-light panel embedded in the corresponding [university report figure](report/figures). All outputs, traces and timings use those pixels. The original 600 × 400 files, the historical equalized panel and the normal-light reference are excluded from these measurements. Both builds use the same five report figures and load the corresponding native recording when you select a scene.

## Comparing executions

![Compare workspace with three execution graphs, a difference heatmap and metrics](docs/screenshots/compare.png)

| Playback | Interpretation |
| --- | --- |
| Stage sync | Shared teaching stages align equivalent work. A sequential histogram can already be ready while threads merge or ranks reduce. |
| Recorded time | Each lane finishes in proportion to its uninstrumented mean kernel time. Within a lane, recorded event times are scaled to that duration. These events came from a separate traced invocation. |
| Independent | Each implementation has its own cursor, speed, step and reset controls. |

The display clock only drives replay. Animation duration never supplies a timing measurement. The heatmap compares final output bytes for the selected pair. Black indicates zero error. Nonzero differences run from red to yellow. For a three-way comparison the global identity indicator checks all three outputs.

## What the kernels do

For input histogram `H`, compute the inclusive cumulative count `C[v] = sum(H[0..v])`. Each input intensity maps to `floor(255 × C[v] / N)`. The team algorithm retains the full cumulative count, with no subtraction of the first occupied bin. A constant image therefore maps to 255. The original 16-pixel teaching fixture uses a maximum level of 20.

| Kernel | Work and coordination |
| --- | --- |
| [Sequential](sequential/src/histeq_common.cpp) | Count bytes, build the LUT with a running sum, then apply it. The walkthrough separates prefix and normalization to explain the fused loop. |
| [OpenMP](omp/kernel.hpp) | Each thread counts into 256 private bins. A critical section serializes merging. After a barrier, static bin blocks accumulate partial prefixes. A second barrier publishes totals. Each thread sums earlier totals, normalizes its block and waits at the implicit loop barrier before parallel remapping. The team joins at region exit. |
| [MPI](mpi/kernel.hpp) | Rank zero distributes uneven byte ranges with Scatterv. Allreduce sums local histograms. Each rank computes a partial prefix for its bin block. Exscan supplies the offset, with rank zero set to zero. Allgatherv reconstructs the LUT. After local remapping, Gatherv returns the output to rank zero. |

![Read-only C++ source with active operation and execution graph](docs/screenshots/source.png)

## Architecture and replay fidelity

- [CMake](CMakeLists.txt) builds the original sequential baseline and tests, the MPI executable and three C++17 runners sharing the existing algorithms. The OpenMP and MPI kernels are shared with the original applications. The WinForms build enables OpenMP explicitly.
- [Native runner](native/runner.cpp) supports normal computation with zero repeats or benchmarking with positive repeats in `ip_run`. [Observation hooks](native/observe.hpp) compile out of this target. `ip_trace` records worker ranges and events. `ip_profile` records event boundaries without per-iteration range capture.
- [Local orchestration](server/engine.ts) serializes configurations, checks actual team sizes, validates partition coverage, lock order and barrier ordering, then checks the normal, traced and profiled output bytes. The recording contains a validated lossless map from each observed input intensity to its output byte. Unused entries are marked -1. An inconsistent mapping falls back to full pixel bytes so individual errors remain visible.
- [Replay](web/replay.ts) reconstructs histogram checkpoints from actual pixel ranges. Stage playback preserves the observed merge order and expands short operations for readability. Pixel progress between checkpoints, fork paths and the implicit LUT wait are explanatory. MPI events are rank-local elapsed times from a synchronized start. Packets illustrate collective semantics, without implying specific routes or a measured network topology.
- [React workspace](web/main.tsx) uses TypeScript, Vite, Tailwind, SVG and Canvas. The read-only source viewer imports repository files directly. Source highlighting follows the selected worker or the current merge owner. The local Vite middleware is enabled only in native mode.

## Measurements

![Benchmark workspace with time, speedup and raw measurements](docs/screenshots/benchmarks.png)

The [sample recordings](web/records) contain 136 configurations across eight images. Each input has one sequential result plus OpenMP and MPI runs at 1, 2, 3, 4, 6, 8, 12 and 16 workers. Each configuration includes five warm-ups and 25 timed trials. The following means are from the recorded Ryzen 7 5700U machine with 16 logical CPUs, Windows x64 and MSVC Release.

| Input | Sequential | OpenMP, 4 threads | MPI, 4 ranks |
| --- | ---: | ---: | ---: |
| Camera | 0.3397 ms | 0.1290 ms | 0.2105 ms |
| Clock | 0.1497 ms | 0.0395 ms | 0.2357 ms |
| Moon | 0.2846 ms | 0.1150 ms | 0.1857 ms |

All three implementations produced identical output for every recorded configuration. On Clock, distributing the image over four local ranks took longer than processing it sequentially. The relative cost of collectives matters when the local work is small.

- The timed interval uses a steady clock around the kernel. It excludes launch, input decoding, external format conversion, initial dimension broadcast, output encoding, trace capture, validation and UI rendering. MPI includes in-kernel collectives and uses the maximum rank duration per trial. The pretrial barrier and timing reduction are outside the interval.
- OpenMP retains the original integer buffers. Sequential and MPI use byte pixels. Results reflect the actual implementations, including these memory-layout differences. Local MPI results describe multiple processes on one machine.
- Compare uses sequential mean divided by the selected mean. Scalability uses the same implementation's one-worker mean divided by its p-worker mean. Efficiency is that ratio divided by p. Throughput is pixels divided by elapsed seconds, expressed in MP/s. The table uses population standard deviation over trials.
- Profile bars summarize mean microseconds per worker in a separate instrumented pass. Explicit waits include lock acquisition and the two explicit barriers. Implicit loop waiting remains in the normalization interval. Collective intervals include any waiting within the MPI calls. These figures cannot isolate network transit or be added to the uninstrumented benchmark.
- CSV exports trial rows and identifying metadata. JSON includes raw timings, the input and binary hashes, compiler flags, runtime, observed outputs, trace lanes and profiles. To regenerate all recordings on a native setup, run `npm.cmd run record`. Use `npm.cmd run record -- --lol` to replace only the five LOL recordings.

## Verification

```powershell
npm.cmd run native
npm.cmd test
npm.cmd run build
```

The native build runs CTest. The Node suite checks fixture bytes, differences, checkpoints, timing ratios, collective order, synchronization and recorded output agreement. Native integration tests run when the runners are present, covering 221 pixels, 256 bins, three workers, constant input and zero-repeat mode. The original scripts remain available via `sequential\build.bat`, `sequential\tests\run_tests.bat` and `omp\build.bat`.

Optional browser checks require Playwright resolvable by Node and Chromium or a Chrome executable specified by `CHROME_PATH`. Run `node tests/browser.cjs` after the normal build, `node tests/browser.cjs --pages` after the Pages build, or `node tests/browser.cjs --local` after building the native targets. With native runners available, `node tests/hybrid.cjs` builds a temporary Pages preview and exercises a cross-origin API, including offline fallback. Screenshots go under the ignored build directory.

## Limits and provenance

The UI is designed for desktop widths. Large teams scroll vertically. Local image selection is capped at 32 MiB, 16,777,216 pixels and 16,384 pixels per side. The live API applies the lower limits above. The browser walkthrough uses TypeScript. Native builds were exercised on Windows. Results on other hardware, toolchains or MPI deployments may differ. A short benchmark is sensitive to background load and scheduling.

The [original sample notes](Data/Input/README.txt) identify scikit-image v0.19.3. [Sample documentation](https://scikit-image.org/docs/stable/api/skimage.data.html) credits Camera to Lav Varshney under CC0 and Clock to Stefan van der Walt in the public domain. The image-specific redistribution terms for Moon remain unconfirmed, so the Pages build excludes both Moon and its recording. See [notices](public/NOTICE.txt) for asset credits and bundled third-party licenses.

## Credits

The original CSE421 (UG2023) [university team project](https://github.com/Link2004tw/histogram_equilization) was developed by **Renad Ibrahim, Nada Serour, Fady Joseph, John George and Peter Maged**. The [university report](report/report.pdf), [original overview](docs/university-README.md), original entry points, test fixtures and historical results are preserved.

**Renad Ibrahim's personal extension** adds the shared native build and verification infrastructure, event capture and profiling, the interactive visualizer and comparison tools, the benchmark explorer and the static portfolio demo.
