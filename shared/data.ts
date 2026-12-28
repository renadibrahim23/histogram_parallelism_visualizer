export const kinds = ['seq', 'omp', 'mpi'] as const
export type Kind = (typeof kinds)[number]
export const names = { seq: 'Sequential', omp: 'OpenMP', mpi: 'MPI' }
export type Span = [number, number]
export interface Lane {
  pixels: Span[]
  bins: Span[]
  mapped: Span[]
  offset: number
  us: Record<string, number>
}
export interface Row {
  kind: Kind
  workers: number
  actual: number
  samples: number[]
  lanes: Lane[]
  profile: Record<string, number>
  output: number[]
  outputBytes?: string
  compiler: string
  build: string
  flags: string
  width: number
  height: number
  runtime: string
  mismatches: number
}
export interface Experiment {
  execution?: 'cloud' | 'local'
  notice?: string
  name: string
  hash: string
  date: string
  cpu: string
  logical: number | null
  platform: string
  repeats: number
  warmup: number
  rows: Row[]
  version: number
  binaries: Record<string, string>
}
export const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length
export const stdev = (a: number[]) => {
  const m = mean(a)
  return Math.sqrt(mean(a.map((x) => (x - m) ** 2)))
}
export const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n))
export const histogram = (a: Uint8Array) => {
  const bins = new Array<number>(256).fill(0)
  for (let i = 0; i < a.length; i++) bins[a[i]]++
  return bins
}
export function analyze(pixels: Uint8Array, level = 255) {
  const hist = histogram(pixels)
  let n = 0
  const cumulative = hist.map((c) => (n += c))
  const lut = cumulative.map((v) => Math.floor((v * level) / pixels.length))
  const out = pixels.map((x) => lut[x])
  return { hist, cumulative, lut, out, after: histogram(out) }
}
// A faulty kernel can produce different bytes for pixels with the same intensity.
// Preserve that evidence using a full output instead of imposing a transfer map.
export function observedOutput(pixels: Uint8Array, row: Pick<Row, 'output' | 'outputBytes'>) {
  if (row.outputBytes !== undefined) {
    const raw = atob(row.outputBytes)
    if (raw.length !== pixels.length) throw Error('Invalid output length')
    return Uint8Array.from(raw, (c) => c.charCodeAt(0))
  }
  return pixels.map((v) => {
    const y = row.output[v]
    if (!Number.isInteger(y) || y < 0 || y > 255) throw Error('Incomplete recorded output')
    return y
  })
}
export function difference(a: Uint8Array, b: Uint8Array) {
  if (a.length !== b.length) throw Error('Different output dimensions')
  let mismatches = 0,
    max = 0
  const diff = new Uint8Array(a.length)
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i] - b[i])
    if (d) mismatches++
    if (d > max) max = d
    diff[i] = d
  }
  return { mismatches, max, diff }
}
export const guide = new Uint8Array([3, 2, 4, 5, 7, 7, 8, 2, 3, 1, 2, 3, 5, 4, 6, 7])
export const choices = [1, 2, 3, 4, 6, 8, 12, 16]
export const colors = [
  '#e58ead',
  '#bb9bf3',
  '#8daaf0',
  '#ebcb83',
  '#8ecbb7',
  '#ef9f79',
  '#77c2e8',
  '#d99ed8',
  '#8bc6a0',
  '#f0beaf',
  '#c7cf82',
  '#f68587',
  '#c8bce4',
  '#a4bcff',
  '#8bd2ce',
  '#ebae76',
]
export const stages = [
  'Initialize',
  'Histogram',
  'Merge',
  'Prefix sum',
  'Lookup table',
  'Remap',
  'Complete',
]
export function cover(spans: Span[], n: number) {
  let p = 0
  for (const [a, b] of [...spans].sort((a, b) => a[0] - b[0])) {
    if (a !== p || b < a) return false
    p = b
  }
  return p === n
}
