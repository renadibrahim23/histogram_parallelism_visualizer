# In Parallel

[![Live Demo](https://img.shields.io/badge/Live_Demo-Try_it_now-8B5CF6?style=for-the-badge&logo=githubpages&logoColor=white)](https://renadibrahim23.github.io/histogram_parallelism_visualizer/)

**One image. Three implementations. Explore the difference.**

An interactive visualization of histogram equalization using Sequential C++, OpenMP and MPI. Explore how parallel algorithms distribute work, synchronize execution and affect performance.

A personal portfolio extension by **Renad Ibrahim**, built on a university HPC team project. The original contributors and report are credited [below](#credits).

[![Interactive histogram equalization workspace](docs/screenshots/workspace.png)](https://renadibrahim23.github.io/histogram_parallelism_visualizer/)

## Try it online

### [Launch the interactive visualizer →](https://renadibrahim23.github.io/histogram_parallelism_visualizer/)

No installation, account or configuration required. Open the application directly in your browser.

### What you can explore

- **Workspace** — Compare original and equalized images using an interactive slider and inspect their histograms.
- **Algorithm visualization** — Follow histogram construction, CDF calculation and pixel remapping step by step.
- **Parallel execution** — Explore thread assignments, synchronization barriers, MPI ranks and communication patterns.
- **Compare** — Replay all three implementations side by side and verify output correctness pixel by pixel.
- **Benchmarks** — Investigate execution times, speedup, efficiency, throughput and scalability.
- **Source.cpp** — Follow the corresponding C++ code as the visualization progresses.

### Where to start

1. Open the [live demo](https://renadibrahim23.github.io/histogram_parallelism_visualizer/).
2. Click the folder icon in the left sidebar.
3. Select **Writing desk** from the LOL low-light dataset.
4. Drag the comparison slider to explore the effect of histogram equalization.
5. Open **Compare** and press Play to explore all three implementations simultaneously.
6. Switch to **Benchmarks** to investigate their performance differences.

> [!NOTE]
> The public demo uses prerecorded execution traces and real performance measurements collected from the native C++ implementations. Uploaded images support browser-based sequential visualization and remain on your device. Live native execution with custom images is available through the local setup below.

## Run locally

For development or live native experiments, install Node.js 24 or later and pnpm.

Clone the repository and install the frontend dependencies.

```powershell
git clone https://github.com/renadibrahim23/histogram_parallelism_visualizer.git
cd histogram_parallelism_visualizer
pnpm.cmd install --frozen-lockfile
npm.cmd run dev
```

Open [the local workspace](http://127.0.0.1:5173/) or the address printed by Vite.

The browser visualization runs independently of the native C++ toolchain.
