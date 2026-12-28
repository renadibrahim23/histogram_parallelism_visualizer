# Live native execution for In Parallel

The React app can run as static files. A separate, optional HTTP service executes the same C++17 kernels used for local experiments. A visitor can use a sample or an image from their own device. The service needs one Linux host, a writable temporary directory and no database, queue, persistent volume, registry account or API secret.

## Hosting decision

The [GitHub Actions workflow](../.github/workflows/visualizer.yml) verifies the frontend and Linux container on the personal repository. Publishing is restricted to the public personal repository's `main` branch. The [Render Blueprint](../render.yaml) prepares one Free web service with automatic redeploys disabled. The app runs independently of Render whenever no API origin is configured.

| Candidate | Fit | Constraint |
| --- | --- | --- |
| [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) | Free static hosting for a public repository on GitHub Free. The frontend only needs HTTPS. | No server processes. Keep the [Pages limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits) in mind. Confirm repository visibility separately before publication. |
| [Back4app Web Deployment Free](https://www.back4app.com/pricing/container-as-a-service) | Docker, 0.25 CPU, 256 MB RAM, 100 GB transfer. | The [free URL lasts 60 minutes](https://www.back4app.com/blog/host-a-static-website-in-a-container). Use a manual, time-limited preview. Decline upgrades, card verification and paid auto-deploys. |
| [Render Free](https://render.com/docs/free) | [Builds Dockerfiles](https://render.com/docs/docker). The [free instance](https://render.com/docs/compute-plans) lists 512 MB RAM and 0.1 CPU. | Spins down after 15 minutes of inactivity. A cold start can take about a minute. A workspace shares 750 free hours per month, bandwidth and build allowances. Free compute can still incur bandwidth or build charges with billing enabled. |
| [Hugging Face Docker Spaces](https://huggingface.co/docs/hub/spaces-overview) | CPU Basic advertises two CPU cores and 16 GB RAM without an hourly hardware charge. | Creating a Docker Space requires a paid plan. Excluded under the zero-cost requirement. |

Only consider a Render workspace with **no payment method, no billable upgrades and no way to charge overages**. Render documents suspension or disabled builds when the included quotas run out without a payment method. A build spend limit alone does not protect bandwidth. If payment details are mandatory or terms change, leave the backend disabled. Avoid keep-alive jobs, paid disks, extra replicas, custom paid domains and paid build minutes. Recheck the provider terms and workspace billing state before any future approval. Rate limits protect the service but cannot guarantee a zero bill.

## What the visitor sees

1. The default **Browser demo** makes no API calls. Camera and Clock use prerecorded native experiments tied to the decoded image hash. A new upload gets a sequential TypeScript walkthrough, without a measured execution time.
2. If the build has a valid API origin, **Enable live C++** probes readiness. The probe sends no pixels. If the server is waking up, unavailable or incompatible, the existing demo stays usable. Visitors can try again manually.
3. **Run on server** sends the selected image as grayscale pixels. Workspace and Source run the selected implementation. Compare runs the selected implementations with a sequential baseline. Benchmarks runs all three at the chosen counts. The 4 × 4 guided lesson stays in the browser.
4. The server returns the result and trace in the same response. The browser checks the input hash, actual worker counts and every output pixel. A failed run restores the static experience. There are no automatic upload retries. **Use browser demo** also restores it manually.
5. The shared-host view shows trial values and their mean. It omits worker sweeps, winner badges, efficiency and scaling graphs. Exported results identify the shared demo. Use controlled local experiments to study scaling.

### How to interpret the numbers

GCC and OpenMP use the original thread kernel. Open MPI launches real ranks on the same host. Multiple processes can time-share a fraction of a CPU. The result demonstrates the algorithm and collective operations. It cannot establish a speedup on dedicated cores or a cluster.

The release runner performs one warm-up and three timed kernel calls. MPI takes the maximum rank duration for each trial. Launch, transfers, image I/O and verification are outside those timers. A second build records worker ranges and event boundaries in a separate invocation. Its output must match the timed run byte for byte. Scheduling can differ between invocations. The UI reconstructs progress between events and illustrates the meaning of collectives. Playback duration is never a timing sample. The hosted service omits the extra local stage-profile run.

## Local preview on Windows

Use Node.js 24 and the [native prerequisites](../README.md#run-native-experiments). With project dependencies and compiled runners in place, run `npm.cmd run hybrid` for a [one-command preview](http://127.0.0.1:5174/). It runs Vite and the API on separate loopback ports in one process. It does not publish anything.

To test the standalone API with its production Node memory setting, use two PowerShell terminals from the repository root. If another Vite process is already using port 5173, change that port in both commands.

In the first terminal, build the runners and start the API on loopback. The second allowed origin is for the optional browser test.

```powershell
npm.cmd run native
$env:ALLOWED_ORIGINS = 'http://127.0.0.1:5173,http://127.0.0.1:4193'
npm.cmd run api
```

In the second terminal, connect the frontend to it.

```powershell
$env:VITE_NATIVE_API_ORIGIN = 'http://127.0.0.1:10000'
npm.cmd run dev -- --port 5173 --strictPort
```

Open [the frontend](http://127.0.0.1:5173/), choose an image, then use **Enable live C++**, **Compare** and **Run on server**. This checks the API with Windows binaries and Microsoft MPI. To return to a static-only build, stop Vite, remove the API variable from the shell with `Remove-Item Env:VITE_NATIVE_API_ORIGIN` and restart Vite. The existing `npm.cmd run local` mode uses private Vite middleware for full local experiments and ignores the remote setting.

## Linux container verification

Use the [Dockerfile](../Dockerfile) instead of the Windows API in the first terminal. The build uses GCC, libgomp and Open MPI, runs CTest, then exercises the API as an unprivileged user in the runtime image. A failure in any native implementation, trace or output check fails the build. The command below approximates a constrained instance on a local Docker engine.

```powershell
docker build -t in-parallel-api .
docker run --rm --memory 256000000 --memory-swap 256000000 --cpus 0.25 --pids-limit 96 --read-only --tmpfs /tmp:rw,nosuid,nodev,size=64m,mode=1777 --cap-drop=ALL --security-opt=no-new-privileges -p 127.0.0.1:10000:10000 -e ALLOWED_ORIGINS=http://127.0.0.1:5173,http://127.0.0.1:4193 in-parallel-api
```

Use the same second terminal as above. With Playwright and Chromium available, run `node tests/hybrid.cjs --external-local` from another terminal to test the API at port 10000 through a temporary Pages site at port 4193. Set `CHROME_PATH` for an existing Chrome installation when needed. Without that switch the test starts a separate API with the host's native runners.

Before hosting, check all three outputs on a nonuniform image, repeat at 2048 × 1024 under the CPU quota, observe memory and process counts with `docker stats`, cancel a run and confirm the next job succeeds. Stop the container and confirm the static experience is still available. A passing build alone cannot predict latency under a provider's CPU scheduler or reverse proxy. Lower the input ceiling if the constrained test misses its deadline.

## Release sequence

1. Push `feature/visualizer` to the personal repository. Wait for **Linux native, Docker and browser checks** to succeed on the exact commit. A skipped job is insufficient. The job runs the Docker API at 0.25 CPU and 256,000,000 bytes with swap disabled. It tests a 2048 x 1024 image and a browser upload, checks all three outputs and traces, then reports the container's peak memory and checks for out-of-memory events.
2. Set the personal repository's Pages source to **GitHub Actions**. Merge the verified commit into `main`. The workflow rechecks the merged tree, publishes only `dist/`, and tests the published URL. With no API variable it verifies a browser walkthrough and a recorded comparison.
3. Confirm there is no payment method, chargeable overage or paid plan. For a Back4app preview, use only this repository's `main` branch, the root Dockerfile, port 10000 and manual deployment on Free. Set `ALLOWED_ORIGINS` to the exact Pages origin. Configure `/v1/health` where supported and verify it at the assigned HTTPS origin. Record the provider's expiry in UTC.
4. Run **Verify and publish In Parallel** on `main` with the assigned HTTPS origin as `preview_origin` and a UTC timestamp a few minutes before expiry as `preview_until` (ISO 8601 ending in Z). The workflow sets `VITE_NATIVE_API_ORIGIN` and `VITE_NATIVE_API_EXPIRES_AT` for this release only. The browser stops accepting live requests at the cutoff. Keep temporary URLs out of repository variables. A later dispatch without inputs restores the static site when no persistent API origin is set.
5. The published smoke test uses the public-domain Clock fixture. It checks the real API response and output equality in Compare, then intercepts the API in the test browser only to verify fallback during outages. For a persistent Render deployment only, use the repository variable `VITE_NATIVE_API_ORIGIN` instead of preview inputs. Remove the variable and run the workflow again to disable it.

## Production configuration

| Setting | Value |
| --- | --- |
| API | Single Linux container built from the repository root. The image uses `HOST=0.0.0.0` and reads `PORT` (default 10000). Use HTTPS at the provider edge. |
| `ALLOWED_ORIGINS` | Exact browser origins separated by commas, without trailing slashes or paths. For the current GitHub account the expected origin is `https://renadibrahim23.github.io`. All project pages on this origin share browser permissions. Remove loopback origins in production. |
| `VITE_NATIVE_API_ORIGIN` | Public HTTPS API origin at frontend build time. No path, credentials or trailing slash. Omit for static-only mode. Never put a secret in a Vite variable. |
| `PAGES_BASE` | Defaults to `/histogram_parallelism_visualizer/`. This is the project path on Pages, separate from the allowed origin. |
| Preview | `npm.cmd run build:pages` creates static files under `dist/`. `npm.cmd run preview:pages` previews the result locally. Neither command publishes. |

After any separately approved rollout, check that the proxy preserves the request origin, custom header and content length. Confirm that a cold server falls back cleanly. To disable integration, rebuild the frontend without the API origin and stop the service.

## HTTP contract

- `GET /v1/health` returns version 1, runner readiness and the configured limits. It checks for compiled binaries without launching a job. The browser gives the probe 4.5 seconds.
- `POST /v1/run` requires an allowed `Origin`, `Content-Type: application/octet-stream`, an exact `Content-Length` and an `X-Experiment` header containing the JSON below. The body contains one unsigned byte per pixel in row-major order. Use a byte array so the browser sets the length itself. Compression, chunked bodies, additional fields and duplicate implementations are rejected.

```json
{"width":384,"height":303,"configs":[{"kind":"seq","workers":1},{"kind":"omp","workers":2},{"kind":"mpi","workers":2}]}
```

The browser truncates the RGB mean to an 8-bit value. The encoded source, filename and EXIF stay on the device. Grayscale pixels still contain the image. Use only images suitable for processing by the hosting service. The server creates a fixed P5 header and never decodes user-supplied compressed formats. It returns a [versioned experiment](../shared/data.ts) with input and executable hashes, compiler information, timing samples in milliseconds, instrumented worker events in microseconds, assigned ranges and the observed output map. For each source byte `v`, read `row.output[v]` to reconstruct the verified output. A value of -1 indicates an intensity absent from the input.

Errors include 400 for invalid fields, 403 for an unapproved origin, 411 for missing length, 413 for oversized images, 415 for unsupported content, 429 for rate limits, 503 for a busy or unavailable runner and 504 for a deadline. No endpoint lists previous jobs or serves files.

## Resource and privacy boundaries

| Control | Enforced behavior |
| --- | --- |
| Image | 1–2,097,152 grayscale bytes. Each side is at most 4,096 pixels. Width × height must equal the body length. Larger images can still use the browser demo within its own limits. |
| Work | One active upload or job per process, no waiting queue. Up to three distinct kernels in sequence. Sequential uses one worker. OpenMP and MPI accept one or two. |
| Time | 10 seconds to upload, 25 seconds for execution, 11 seconds per subprocess, 9 seconds for the Open MPI launcher. Client deadline of 40 seconds. Disconnects and shutdown signal cancellation. |
| Network | Up to 24 connections, 8 KiB request headers, 512 characters of configuration. Per socket address, five run attempts per minute. Across the service, 12 per minute and 60 per hour. |
| Process | Non-root runtime, 128 MiB Node old-space limit, fixed binaries and argument arrays, no shell. Linux workers have a minimal environment, local-only MPI slots and bounded lifetime. The container memory cap also covers native allocations. |
| Storage | A private temporary directory per job, removed in a final cleanup block on success, cancellation and errors. No persistent volume or image logging. A hard process kill can bypass cleanup, so keep temporary storage ephemeral. |

The [API](../server/api.ts) limits attempts in memory for one process. Counters reset on restart. Clients behind one proxy may share a quota because the service ignores untrusted forwarding headers. Origin filtering is a browser control. Other clients can forge an origin, so the global limit and one-job cap apply independently. Hosting infrastructure may keep request metadata. Avoid storing request bodies in proxy logs. Never expose the development server or put private credentials in this public demo.
