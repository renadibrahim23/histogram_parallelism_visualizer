import { clamp, mean, type Lane, type Span, type Row, type Kind } from '../shared/data.ts'
export const stops = [0, 0.1, 0.32, 0.5, 0.64, 0.74, 1]
export type Mode = 'Stage sync' | 'Recorded time' | 'Independent'
export const stage = (p: number) => stops.reduce((s, x, i) => (p >= x ? i : s), 0)
export const progress = (p: number, a: number, b: number) =>
  b === a ? Number(p >= a) : clamp((p - a) / (b - a))
export function timeFor(row: Row, rows: Row[], p: number) {
  const scale = Math.max(...rows.map((r) => mean(r.samples))) / mean(row.samples)
  return clamp(p * scale)
}
export const spanSize = (spans: Span[]) => spans.reduce((a, [x, y]) => a + y - x, 0)
export function subranges(spans: Span[], p: number): Span[] {
  let n = Math.floor(spanSize(spans) * clamp(p) + 1e-7)
  return spans.map(([a, b]) => {
    const len = clamp(n, 0, b - a)
    n -= len
    return [a, a + len]
  })
}
export const labels: Record<string, string> = {
  ready: 'Histogram ready',
  lutWait: 'LUT barrier',
  init: 'Initialize',
  fork: 'Fork',
  count: 'Count pixels',
  wait: 'Wait for lock',
  merge: 'Critical merge',
  unlock: 'Exit critical',
  barrier: 'Barrier',
  prefix: 'Prefix sum',
  totals: 'Wait for totals',
  offset: 'Apply offset',
  normalize: 'Normalize LUT',
  remap: 'Remap pixels',
  join: 'Join',
  done: 'Complete',
  scatter: 'Scatterv',
  reduce: 'Allreduce',
  exscan: 'Exscan',
  allgather: 'Allgatherv',
  gather: 'Gatherv',
}
export function describeStage(kind: Kind, state: string) {
  const operations: Record<string, string> = {
    init:
      kind === 'mpi'
        ? 'Rank zero owns the input. Ranks agree on image dimensions.'
        : 'Prepare the histogram and output buffers.',
    fork: 'The primary thread enters the parallel region and creates the thread team.',
    count:
      kind === 'seq'
        ? 'Read each pixel and increment the bin indexed by its intensity.'
        : 'Each worker increments private bins for its assigned pixel range.',
    ready: 'The sequential histogram is ready. No cross-worker merge is needed.',
    wait: 'The local histogram is complete. Wait to enter the critical section.',
    merge: 'The lock owner adds its private counts into the 256 shared bins.',
    unlock: 'Release the critical section so another worker can enter.',
    barrier: 'The shared histogram is usable after every thread has merged.',
    prefix:
      kind === 'seq'
        ? 'Accumulate the inclusive counts. The C++ loop also writes each LUT entry.'
        : 'Compute the inclusive prefix within each assigned block of bins.',
    totals: 'Wait for all threads to publish their block totals.',
    offset: 'Sum the totals of all preceding thread blocks.',
    normalize: 'Scale cumulative counts by the maximum intensity and divide by the pixel count.',
    lutWait: 'The implicit loop barrier makes the whole lookup table available before remapping.',
    remap: 'Replace each assigned pixel with its lookup-table value.',
    join: 'The team synchronizes at the end of the parallel region.',
    scatter: 'Rank zero distributes variable-size contiguous pixel blocks.',
    reduce: 'All ranks receive the sum of the private histograms.',
    exscan: 'Each rank obtains the sum of earlier block totals. Rank zero uses zero.',
    allgather: 'Collect the normalized blocks into a complete lookup table on every rank.',
    gather: 'Return remapped blocks to their original positions on rank zero.',
    done: 'The equalized output is complete.',
  }
  return operations[state]
}
export type Motion = ReturnType<typeof schedule>[number]
export function schedule(kind: Kind, lanes: Lane[], raw = false) {
  const end = Math.max(1e-9, ...lanes.map((l) => l.us.done))
  const order = lanes.map((l, i) => ({ i, t: l.us.merge })).sort((a, b) => a.t - b.t)
  // Stretch short operations in the walkthrough. Retain the observed lock order,
  // and never move barrier release ahead of any required participant.
  return lanes.map((lane, i) => {
    let t: Record<string, number>
    if (raw) t = Object.fromEntries(Object.entries(lane.us).map(([key, v]) => [key, v / end]))
    else if (kind === 'omp') {
      const k = order.findIndex((o) => o.i === i)
      const slot = 0.155 / lanes.length
      const lock = 0.32 + slot * k
      const latest = Math.max(1e-9, ...lanes.map((l) => l.us.wait))
      const arrival = Math.min(lock, 0.235 + (0.115 * lane.us.wait) / latest)
      const pending = order.slice(0, k).filter((o) => lanes[o.i].us.unlock <= lane.us.wait).length
      t = {
        fork: 0.04,
        count: 0.1,
        wait: Math.min(lock, Math.max(arrival, pending ? 0.32 + slot * (pending - 0.1) : 0)),
        merge: lock,
        barrier: lock + slot * 0.9,
        prefix: 0.5,
        totals: 0.55 + (0.045 * lane.us.totals) / Math.max(1e-9, ...lanes.map((l) => l.us.totals)),
        offset: 0.61,
        normalize: 0.65,
        lutWait: 0.7 + (0.03 * lane.us.remap) / Math.max(1e-9, ...lanes.map((l) => l.us.remap)),
        remap: 0.74,
        join: 0.9 + (0.045 * lane.us.done) / end,
        done: 1,
      }
    } else if (kind === 'mpi')
      t = {
        scatter: 0.015,
        count: 0.1,
        reduce: 0.32,
        prefix: 0.5,
        exscan: 0.58,
        normalize: 0.64,
        allgather: 0.69,
        remap: 0.74,
        gather: 0.91,
        done: 1,
      }
    else t = { count: 0.1, ready: 0.32, prefix: 0.5, normalize: 0.64, remap: 0.74, done: 1 }
    return { lane, t, i, kind }
  })
}
export function snapshot(m: Motion, p: number) {
  const { lane, t, i, kind } = m
  const keys = Object.keys(t)
  const idx = keys.reduce((a, k, j) => (p >= t[k] ? j : a), -1)
  const state = keys[idx] ?? 'init'
  const fraction = progress(p, t[state] ?? 0, t[keys[idx + 1]] ?? 1)
  const count = progress(p, t.count, t.wait ?? t.reduce ?? t.ready ?? t.prefix)
  const mapped = progress(p, t.remap, t.join ?? t.gather ?? t.done)
  return { lane, i, state, fraction, count, mapped, t }
}
export type Snapshot = ReturnType<typeof snapshot>
export function serialLane(n: number): Lane {
  return {
    offset: 0,
    pixels: [[0, n]],
    mapped: [[0, n]],
    bins: [[0, 256]],
    us: { count: 0, prefix: 0, remap: 0, done: 0 },
  }
}
// Checkpoints bound the cost of arbitrary seeks without saving a frame per pixel.
export function checkpoints(a: Uint8Array, spans: Span[]) {
  const size = spanSize(spans),
    stride = Math.max(1, Math.ceil(size / 96))
  const bins = new Uint32Array(256),
    saved: Uint32Array[] = [bins.slice()]
  let n = 0
  for (const [l, r] of spans)
    for (let j = l; j < r; j++) {
      bins[a[j]]++
      if (++n % stride === 0) saved.push(bins.slice())
    }
  return (p: number) => {
    const stop = Math.floor(clamp(p) * size + 1e-7),
      k = Math.floor(stop / stride)
    const result = saved[k].slice()
    let start = k * stride,
      remaining = stop - start
    for (const [l, r] of spans) {
      if (!remaining) break
      if (start >= r - l) {
        start -= r - l
        continue
      }
      const len = Math.min(remaining, r - l - start)
      for (let j = l + start; j < l + start + len; j++) result[a[j]]++
      remaining -= len
      start = 0
    }
    return result
  }
}
export function nextFrame(p: number, dir: number, guide = false) {
  const points = guide
    ? [
        0,
        ...Array.from({ length: 17 }, (_, i) => 0.1 + (0.22 * i) / 16),
        ...Array.from({ length: 9 }, (_, i) => 0.5 + (0.14 * i) / 8),
        ...Array.from({ length: 9 }, (_, i) => 0.64 + (0.1 * i) / 8),
        ...Array.from({ length: 17 }, (_, i) => 0.74 + (0.26 * i) / 16),
      ]
    : Array.from({ length: 101 }, (_, i) => i / 100)
  return dir > 0
    ? (points.find((t) => t > p + 1e-6) ?? 1)
    : (points.reverse().find((t) => t < p - 1e-6) ?? 0)
}
